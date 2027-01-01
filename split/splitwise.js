// 读 Splitwise 导出的表格（Export as spreadsheet）。只做换算，不碰页面和网络。
// 每行：日期、内容、类别、金额、币种，后面每人一列净额（付的 − 该付的）；最后一行是各人的总余额。
import {
  cur, CURRENCIES, guessCategory, splitExpense, apportion, toBase, newId, hash, txNet, findEvens, settledBy,
} from './core.js?v=10';

const KNOWN = new Set(CURRENCIES.map((c) => c.code));
const CATS = {
  food: ['dining out', 'liquor', 'food and drink'], grocery: ['groceries'], rent: ['rent', 'mortgage'],
  utility: ['electricity', 'heat/gas', 'water', 'tv/phone/internet', 'trash', 'utilities'],
  transit: ['taxi', 'bus/train', 'car', 'gas/fuel', 'parking', 'bicycle', 'transportation'],
  flight: ['plane'], hotel: ['hotel'], fun: ['movies', 'music', 'games', 'sports', 'entertainment'],
  shop: ['clothing', 'electronics'], home: ['furniture', 'household supplies', 'maintenance', 'cleaning', 'home', 'services', 'pets'],
  health: ['medical expenses'], gift: ['gifts'],
};
const CAT_OF = new Map(Object.entries(CATS).flatMap(([id, names]) => names.map((n) => [n, id])));
const PAYMENT = /^(payment|zahlung|pago|paiement|pagamento|betaling|betalning|支付|付款|还款|還款|支払い|お支払い|결제|оплата|płatność)$/i;

function parseCSV(text) {
  const src = text.replace(/^\ufeff/, '');
  const first = src.slice(0, src.search(/\r|\n|$/));
  const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch; else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows;
}

/** 2026-12-29，也认旧导出里的 12/29/26（月在前；第一段大于 12 时当成日在前）。 */
function parseDate(s) {
  let y; let m; let d;
  let hit = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (hit) [, y, m, d] = hit.map(Number);
  else {
    hit = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
    if (!hit) return null;
    [, m, d, y] = hit.map(Number);
    if (m > 12) [m, d] = [d, m];
    if (y < 100) y += 2000;
  }
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : null;
}

/** "-1,234.50" 或 "-1.234,50" → 最小单位的整数。 */
function parseNum(s, code) {
  let t = String(s ?? '').replace(/[\s\u00a0]/g, '').replace('−', '-');
  if (/^-?\d{1,3}(\.\d{3})*,\d{1,2}$/.test(t) || /^-?\d+,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  t = t.replace(/,/g, '');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Math.round(Number(t) * 10 ** cur(code).dec) : null;
}

const nameFromFile = (file) => file.replace(/\.[^.]*$/, '').replace(/\s*\(\d+\)$/, '').replace(/[_\s-]*\d{4}-\d\d-\d\d/g, '')
  .replace(/[_\s-]*export$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 60);

/** 返回 { name, people, rows, zero, bad, matched, currencies }；不是 Splitwise 的导出就返回 null。 */
export function readSplitwise(text, file = '') {
  const table = parseCSV(text);
  const isRow = (r) => r.length >= 7 && parseDate(r[0]) && /^[A-Z]{3}$/.test(r[4]) && parseNum(r[3], r[4]) !== null;
  const start = table.findIndex(isRow);
  if (start < 1) return null;
  const head = table.slice(0, start).reverse().find((r) => r.filter(Boolean).length >= 7);
  if (!head) return null;
  const cols = head.map((n, i) => [n, i]).filter(([n, i]) => i > 4 && n);
  const people = [];
  for (const [n] of cols) {
    let name = n.slice(0, 40);
    for (let k = 2; people.includes(name); k++) name = `${n.slice(0, 36)} ${k}`;
    people.push(name);
  }
  const rows = [];
  const unknown = new Set();
  let zero = 0;
  let bad = 0;
  const sums = {};
  const totals = {};
  for (const r of table.slice(start)) {
    if (!r.some(Boolean)) continue;
    const code = r[4];
    if (!/^[A-Z]{3}$/.test(code || '')) { bad++; continue; }
    if (!KNOWN.has(code)) { unknown.add(code); bad++; continue; }
    const net = cols.map(([, i]) => parseNum(r[i] || '0', code));
    if (net.includes(null)) { bad++; continue; }
    if (!r[3]) { totals[code] = net; continue; } // 只有各人的数、没有金额：总余额那一行
    const d = parseDate(r[0]);
    const cost = parseNum(r[3], code);
    if (!d || cost === null) { bad++; continue; }
    sums[code] ||= people.map(() => 0);
    net.forEach((v, i) => { sums[code][i] += v; });
    if (!net.some(Boolean)) { zero++; continue; } // 自己付自己的，不影响任何人的余额
    const diff = net.reduce((a, b) => a + b, 0);
    if (Math.abs(diff) > people.length) { bad++; continue; }
    if (diff) { // 四舍五入差的一两分，归到金额最大的人头上
      const top = net.reduce((b, v, i) => (Math.abs(v) > Math.abs(net[b]) ? i : b), 0);
      net[top] -= diff;
    }
    const catName = (r[2] || '').toLowerCase();
    rows.push({ d, t: r[1].slice(0, 80) || r[2] || 'Expense', cat: CAT_OF.get(catName) || guessCategory(r[1]), pay: PAYMENT.test(r[2]), cur: code, cost: Math.abs(cost), net });
  }
  if (!rows.length) return null;
  const count = {};
  for (const r of rows) count[r.cur] = (count[r.cur] || 0) + 1;
  const codes = Object.keys(totals);
  // 和文件最后一行的总余额对一遍；每人每种货币允许差两分
  const matched = codes.length ? codes.every((c) => totals[c].every((v, i) => Math.abs(v - (sums[c]?.[i] || 0)) <= 2)) && !bad : null;
  return { name: nameFromFile(file), people, rows, zero, bad, unknown: [...unknown], matched, currencies: Object.keys(count).sort((a, b) => count[b] - count[a]) };
}

/** 一笔账的指纹：日期、名字、金额、每人的净额。同一行再导一次，指纹不变。 */
function keyOf(t, members) {
  if (t.x) return t.x;
  const net = t.k === 's' ? Object.fromEntries(t.p.flatMap((p) => [[p.f, p.a], [p.t, -p.a]])) : txNet({ ...t, r: 1 }, t.cur);
  const who = Object.entries(net).filter(([, v]) => v).map(([id, v]) => `${members[id]?.x || members[id]?.name}:${v}`).sort();
  const text = [t.d, t.k === 'p' ? '' : t.t || '', t.cur, t.a, ...who].join('|');
  return hash(text).toString(36) + hash(`~${text}`).toString(36);
}

/** 每行变成一笔账。ids 与 people 一一对应。 */
function toTx(data, ids, members, base, rates) {
  const out = [];
  data.rows.forEach((row, k) => {
    const r = row.cur === base ? 1 : rates[row.cur];
    const plus = ids.filter((_, i) => row.net[i] > 0);
    const netOf = Object.fromEntries(ids.map((id, i) => [id, row.net[i]]));
    const lent = plus.reduce((s, id) => s + netOf[id], 0);
    const a = Math.max(row.cost, lent);
    if (toBase(a, row.cur, base, r) <= 0) return;
    const at = Date.parse(row.d) + 12 * 3600e3 + k * 1000; // 同一天的按文件里的先后排
    const common = { a, cur: row.cur, r, d: row.d, c: at, u: at };
    const keep = (t) => { t.x = keyOf(t, members); out.push(t); };
    const minus = ids.filter((id) => netOf[id] < 0);
    if (row.pay && plus.length === 1 && minus.length === 1 && lent === a) {
      keep({ ...common, id: newId('t'), k: 'p', from: plus[0], to: minus[0] });
      return;
    }
    // 文件里没写谁付了多少，只有净额：净额为正的当作付款人，总额里没人欠的部分就是他们自己的份
    const own = apportion(a - lent, Object.fromEntries(plus.map((id) => [id, 1])), String(k));
    const owed = {};
    for (const id of ids) { const v = netOf[id] > 0 ? own[id] || 0 : -netOf[id]; if (v) owed[id] = v; }
    const pay = Object.fromEntries(plus.map((id) => [id, netOf[id] + (own[id] || 0)]));
    const parts = Object.values(owed);
    let id = newId('t');
    let m = 'ex';
    let s = owed;
    if (Math.max(...parts) - Math.min(...parts) <= 1) {
      // 看着是平分的就记成平分；零头给谁由编号决定，换几个编号试到和 Splitwise 一致
      const even = Object.fromEntries(Object.keys(owed).map((p) => [p, 1]));
      for (let n = 0; n < 60; n++) {
        const got = splitExpense({ id, a, m: 'eq', s: even }).owed;
        if (Object.keys(owed).every((p) => got[p] === owed[p])) { m = 'eq'; s = even; break; }
        id = newId('t');
      }
    }
    keep({ ...common, id, k: 'e', t: row.t, cat: row.cat, m, s, pay });
  });
  return out;
}

/** 变成一个新群组。rates：{ 外币: 折合多少 base }。返回 { group, ids }，ids 与 people 一一对应。 */
export function buildGroup(data, { name, base, rates = {}, now = Date.now() }) {
  const ids = data.people.map(() => newId('m', 8));
  const members = Object.fromEntries(data.people.map((n, i) => [ids[i], { id: ids[i], name: n, x: n, c: now + i, u: now }]));
  const has = (...c) => data.rows.filter((r) => c.includes(r.cat)).length;
  const type = has('rent', 'utility') ? 'home' : has('flight', 'hotel') ? 'trip' : 'other';
  const tx = Object.fromEntries(toTx(data, ids, members, base, rates).map((t) => [t.id, t]));
  const group = { id: newId('g', 24), meta: { name, cur: base, type, c: now, u: now }, members, tx };
  for (const e of findEvens(group)) tx[e.id] = e;
  return { group, ids };
}

/**
 * 和已有的群组比对：文件里有、群组里没有的放进 fresh；群组里从 Splitwise 导来、文件里已经没有的放进 gone。
 * 自己在这里记的账（有 cb）不参与比对。
 */
export function planUpdate(g, data, rates = {}, now = Date.now()) {
  const all = Object.values(g.members).sort((a, b) => (a.del || 0) - (b.del || 0));
  const extra = [];
  const ids = data.people.map((n, i) => {
    const m = all.find((x) => (x.x || x.name) === n);
    if (m) return m.id;
    extra.push({ id: newId('m', 8), name: n, x: n, c: now + i });
    return extra.at(-1).id;
  });
  const members = { ...g.members, ...Object.fromEntries(extra.map((m) => [m.id, m])) };
  const have = new Map();
  for (const t of Object.values(g.tx).filter((x) => !x.cb).sort((a, b) => (a.del || 0) - (b.del || 0))) {
    const k = keyOf(t, members);
    have.set(k, [...(have.get(k) || []), t]);
  }
  const list = toTx(data, ids, members, g.meta.cur, new Proxy(rates, { get: (o, c) => o[c] || 1 }));
  const fresh = list.filter((t) => !have.get(t.x)?.shift());
  const done = settledBy(g);
  const gone = [...have.values()].flat().filter((t) => !t.del && !t.ub && t.k !== 's' && !done.has(t.id));
  return { g, extra, fresh, gone, same: list.length - fresh.length, known: ids.length - extra.length };
}

/** 这个文件以前导进过哪个群组；没有就返回 null。 */
export function findSource(data, groups) {
  return groups.map((g) => planUpdate(g, data))
    .filter((p) => p.known > 1 && p.same && p.same * 2 >= Math.min(data.rows.length, Object.keys(p.g.tx).length))
    .sort((a, b) => b.same - a.same)[0] || null;
}

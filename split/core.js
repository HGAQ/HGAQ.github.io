// 分账核心：金额、拆分、余额、最少转账、合并。不碰 DOM，也不碰网络。
// 所有金额都是「最小货币单位」的整数（美元是美分，日元是円），不用浮点数累加。

export const CURRENCIES = [
  ['USD', '美元', '$', 2], ['CNY', '人民币', '¥', 2], ['EUR', '欧元', '€', 2],
  ['GBP', '英镑', '£', 2], ['JPY', '日元', 'JP¥', 0], ['HKD', '港币', 'HK$', 2],
  ['TWD', '新台币', 'NT$', 2], ['KRW', '韩元', 'KRW ', 0], ['SGD', '新加坡元', 'S$', 2],
  ['CAD', '加元', 'CA$', 2], ['AUD', '澳元', 'A$', 2], ['NZD', '新西兰元', 'NZ$', 2],
  ['CHF', '瑞士法郎', 'CHF ', 2], ['THB', '泰铢', 'THB ', 2], ['MYR', '林吉特', 'RM ', 2],
  ['VND', '越南盾', 'VND ', 0], ['IDR', '印尼盾', 'IDR ', 0], ['INR', '印度卢比', 'INR ', 2],
  ['MXN', '墨西哥比索', 'MX$', 2], ['SEK', '瑞典克朗', 'SEK ', 2], ['DKK', '丹麦克朗', 'DKK ', 2],
  ['NOK', '挪威克朗', 'NOK ', 2], ['ISK', '冰岛克朗', 'ISK ', 0], ['TRY', '土耳其里拉', 'TRY ', 2],
].map(([code, name, sym, dec]) => ({ code, name, sym, dec }));

const CUR = new Map(CURRENCIES.map((c) => [c.code, c]));
export const cur = (code) => CUR.get(code) || CUR.get('USD');

export const CATEGORIES = [
  ['food', '餐', '吃饭'], ['grocery', '菜', '买菜超市'], ['rent', '房', '房租'],
  ['utility', '电', '水电网'], ['transit', '车', '交通'], ['flight', '机', '机票'],
  ['hotel', '宿', '住宿'], ['fun', '玩', '娱乐门票'], ['shop', '购', '购物'],
  ['home', '家', '家居日用'], ['health', '医', '医疗'], ['gift', '礼', '礼物'],
  ['other', '杂', '其他'],
].map(([id, glyph, name]) => ({ id, glyph, name }));
const CAT = new Map(CATEGORIES.map((c) => [c.id, c]));
export const cat = (id) => CAT.get(id) || CAT.get('other');

const GUESS = [
  ['flight', /机票|航班|flight|airline|airfare/i],
  ['hotel', /酒店|民宿|住宿|旅馆|hotel|airbnb|hostel/i],
  ['rent', /房租|租金|押金|\brent\b/i],
  ['utility', /水电|电费|水费|网费|燃气|煤气|暖气|话费|wi-?fi|internet|electric|utilit/i],
  ['transit', /打车|出租|地铁|公交|油费|加油|停车|火车|高铁|租车|过路|uber|lyft|taxi|metro|train|\bgas\b|parking|\bbus\b/i],
  ['grocery', /买菜|超市|水果|蔬菜|大华|h ?mart|costco|trader|whole ?foods|walmart|grocer|市场/i],
  ['health', /药|医院|看病|诊所|doctor|pharmacy|cvs/i],
  ['gift', /礼物|生日|红包|gift/i],
  ['home', /家具|日用|清洁|纸巾|宜家|洗衣|ikea|furniture|laundry/i],
  ['fun', /电影|门票|演唱会|ktv|滑雪|游戏|展|乐园|博物馆|ticket|movie|museum|concert|ski/i],
  ['food', /饭|餐|火锅|烧烤|奶茶|咖啡|外卖|面|寿司|拉面|披萨|酒|吃|cafe|coffee|lunch|dinner|brunch|breakfast|pizza|\bbar\b|restaurant/i],
  ['shop', /买|衣|鞋|购物|amazon|target|shop/i],
];
export const guessCategory = (title) => (GUESS.find(([, re]) => re.test(title)) || ['other'])[0];

// ---------- 金额 ----------

/** "1,234.5" → 123450。无法识别、为负或位数过多时返回 null。 */
export function parseAmount(text, code) {
  const { dec } = cur(code);
  const s = String(text ?? '').replace(/[,，\s]/g, '').replace(/[。．]/g, '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const [int, frac = ''] = s.split('.');
  if (frac.length > dec && /[1-9]/.test(frac.slice(dec))) return null;
  const v = Number((int || '0') + frac.slice(0, dec).padEnd(dec, '0'));
  return Number.isSafeInteger(v) && v <= 1e13 ? v : null;
}

/** 123450 → "1,234.50" */
export function formatPlain(minor, code, group = true) {
  const { dec } = cur(code);
  const n = Math.abs(minor);
  const s = String(n).padStart(dec + 1, '0');
  let int = dec ? s.slice(0, -dec) : s;
  if (group) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (minor < 0 ? '−' : '') + int + (dec ? '.' + s.slice(-dec) : '');
}

export const formatMoney = (minor, code) =>
  (minor < 0 ? '−' : '') + cur(code).sym + formatPlain(Math.abs(minor), code);

/** 编辑框里用的写法：不带千分位，去掉多余的 .00 */
export const formatInput = (minor, code) => formatPlain(minor, code, false).replace(/\.0+$/, '');

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export { hash };

/**
 * 把 total 按权重分给各人，结果一定是整数且总和严格等于 total。
 * 除不尽的零头先给小数部分最大的人；并列时起点由 seed 决定，避免总是同一个人多付一分。
 */
export function apportion(total, weights, seed = '') {
  const ids = Object.keys(weights).filter((id) => weights[id] > 0).sort();
  const out = {};
  if (!ids.length) return out;
  const w = ids.map((id) => BigInt(Math.round(weights[id])));
  const sum = w.reduce((a, b) => a + b, 0n);
  if (sum <= 0n) return out;
  const T = BigInt(total);
  const rem = [];
  let left = T;
  const start = hash(seed) % ids.length;
  ids.forEach((id, i) => {
    const q = (T * w[i]) / sum;
    out[id] = Number(q);
    left -= q;
    rem.push({ id, r: (T * w[i]) % sum, o: (i - start + ids.length) % ids.length });
  });
  rem.sort((a, b) => (a.r === b.r ? a.o - b.o : a.r > b.r ? -1 : 1));
  for (let i = 0; i < Number(left); i++) out[rem[i].id] += 1;
  return out;
}

// ---------- 一笔账怎么拆 ----------

const sumOf = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);

/**
 * 拆分方式 m：
 *   eq  平分      s = {人: 1}
 *   ex  按金额    s = {人: 最小单位金额}
 *   pct 按百分比  s = {人: 百分比 × 100}，总和 10000
 *   sh  按份数    s = {人: 份数 × 100}
 *   adj 平分加减  s = {人: 额外金额，可为负}，其余平分
 * 返回 { owed, error, left }，owed 用这笔账自己的币种。
 */
export function splitExpense(tx) {
  const { a, m, s = {}, id = '' } = tx;
  const ids = Object.keys(s);
  if (!ids.length) return { owed: {}, error: '至少选一个人分摊' };
  if (m === 'ex') {
    const left = a - sumOf(s);
    return { owed: { ...s }, left, error: left ? 'sum' : null };
  }
  if (m === 'pct') {
    const left = 10000 - sumOf(s);
    return { owed: left ? {} : apportion(a, s, id), left, error: left ? 'sum' : null };
  }
  if (m === 'sh') {
    if (sumOf(s) <= 0) return { owed: {}, error: '至少填一个份数' };
    return { owed: apportion(a, s, id), error: null };
  }
  if (m === 'adj') {
    const rest = a - sumOf(s);
    if (rest < 0) return { owed: {}, error: '额外金额加起来超过了总额' };
    const base = apportion(rest, Object.fromEntries(ids.map((k) => [k, 1])), id);
    const owed = Object.fromEntries(ids.map((k) => [k, (base[k] || 0) + s[k]]));
    if (Object.values(owed).some((v) => v < 0)) return { owed, error: '有人分到了负数，减少一点减免金额' };
    return { owed, error: null };
  }
  return { owed: apportion(a, Object.fromEntries(ids.map((k) => [k, 1])), id), error: null };
}

/** 换算到群组币种后的总额。r 是「1 单位外币 = r 单位群组币种」。 */
export function toBase(minor, from, to, rate) {
  if (from === to) return minor;
  return Math.round(minor * (rate || 0) * 10 ** (cur(to).dec - cur(from).dec));
}

/** 每人付了多少、该付多少，都换算成群组币种。 */
export function ledger(tx, base) {
  const total = toBase(tx.a, tx.cur, base, tx.r);
  if (tx.k === 'p') return { total, paid: { [tx.from]: total }, owed: { [tx.to]: total } };
  const { owed } = splitExpense(tx);
  if (tx.cur === base) return { total, paid: { ...tx.pay }, owed };
  return { total, paid: apportion(total, tx.pay, tx.id), owed: apportion(total, owed, tx.id) };
}

/** 这笔账让每个人的净额变化多少（正 = 别人欠他）。 */
export function txNet(tx, base) {
  const { paid, owed } = ledger(tx, base);
  const net = {};
  for (const [id, v] of Object.entries(paid)) net[id] = (net[id] || 0) + v;
  for (const [id, v] of Object.entries(owed)) net[id] = (net[id] || 0) - v;
  return net;
}

export const liveTx = (g) => Object.values(g.tx).filter((t) => !t.del);
export const members = (g) =>
  Object.values(g.members).filter((m) => !m.del).sort((a, b) => a.c - b.c || (a.id < b.id ? -1 : 1));

// ---------- 余额与结算 ----------

export function balances(g) {
  const net = Object.fromEntries(Object.keys(g.members).map((id) => [id, 0]));
  for (const t of liveTx(g)) {
    for (const [id, v] of Object.entries(txNet(t, g.meta.cur))) net[id] = (net[id] || 0) + v;
  }
  return net;
}

/** 按每笔账直接算谁欠谁，只把同两人之间的互相抵消。 */
export function directDebts(g) {
  const owe = new Map();
  const add = (from, to, v) => {
    if (from === to || !v) return;
    const [x, y, sign] = from < to ? [from, to, 1] : [to, from, -1];
    const key = x + '|' + y;
    owe.set(key, (owe.get(key) || 0) + sign * v);
  };
  for (const t of liveTx(g)) {
    const net = txNet(t, g.meta.cur);
    const deb = Object.keys(net).filter((k) => net[k] < 0).sort().map((k) => [k, -net[k]]);
    const cre = Object.keys(net).filter((k) => net[k] > 0).sort().map((k) => [k, net[k]]);
    let j = 0;
    for (const [d, amt] of deb) {
      let rest = amt;
      while (rest > 0 && j < cre.length) {
        const pay = Math.min(rest, cre[j][1]);
        add(d, cre[j][0], pay);
        rest -= pay; cre[j][1] -= pay;
        if (!cre[j][1]) j++;
      }
    }
  }
  const out = [];
  for (const [key, v] of owe) {
    if (!v) continue;
    const [x, y] = key.split('|');
    out.push(v > 0 ? { from: x, to: y, a: v } : { from: y, to: x, a: -v });
  }
  return out.sort((p, q) => q.a - p.a || (p.from + p.to < q.from + q.to ? -1 : 1));
}

function greedy(entries) {
  const deb = entries.filter((e) => e[1] < 0).map(([id, v]) => [id, -v]);
  const cre = entries.filter((e) => e[1] > 0).map(([id, v]) => [id, v]);
  const by = (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1);
  const out = [];
  while (deb.length && cre.length) {
    deb.sort(by); cre.sort(by);
    const a = Math.min(deb[0][1], cre[0][1]);
    out.push({ from: deb[0][0], to: cre[0][0], a });
    deb[0][1] -= a; cre[0][1] -= a;
    if (!deb[0][1]) deb.shift();
    if (!cre[0][1]) cre.shift();
  }
  return out;
}

/**
 * 用最少的转账次数结清。人数 n、可拆成 k 个内部能抵平的小组时，最少需要 n − k 次；
 * 用子集动态规划求最大的 k。超过 15 个人有余额时改用贪心（最多 n − 1 次）。
 */
export function simplifyDebts(net) {
  const e = Object.entries(net).filter(([, v]) => v !== 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const n = e.length;
  if (!n) return [];
  if (n > 15) return greedy(e);
  const size = 1 << n;
  const sum = new Float64Array(size);
  const best = new Int8Array(size);
  const drop = new Int8Array(size).fill(-1);
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask);
    sum[mask] = sum[mask & (mask - 1)] + e[low][1];
    let b = -1;
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i) && best[mask ^ (1 << i)] > b) { b = best[mask ^ (1 << i)]; drop[mask] = i; }
    }
    best[mask] = b + (sum[mask] === 0 ? 1 : 0);
  }
  const out = [];
  let mask = size - 1;
  let part = [];
  while (mask) {
    part.push(e[drop[mask]]);
    mask ^= 1 << drop[mask];
    if (sum[mask] === 0) { out.push(...greedy(part)); part = []; }
  }
  return out.sort((p, q) => q.a - p.a || (p.from + p.to < q.from + q.to ? -1 : 1));
}

export const settlements = (g) => (g.meta.simplify ? simplifyDebts(balances(g)) : directDebts(g));

// ---------- 统计 ----------

export function stats(g, { from = '', to = '9999' } = {}) {
  const base = g.meta.cur;
  const res = { total: 0, count: 0, byCat: {}, byMonth: {}, paid: {}, owed: {} };
  for (const t of liveTx(g)) {
    if (t.k !== 'e' || t.d < from || t.d > to) continue;
    const l = ledger(t, base);
    res.total += l.total; res.count++;
    res.byCat[t.cat] = (res.byCat[t.cat] || 0) + l.total;
    const mon = t.d.slice(0, 7);
    res.byMonth[mon] = (res.byMonth[mon] || 0) + l.total;
    for (const [id, v] of Object.entries(l.paid)) res.paid[id] = (res.paid[id] || 0) + v;
    for (const [id, v] of Object.entries(l.owed)) res.owed[id] = (res.owed[id] || 0) + v;
  }
  return res;
}

// ---------- 日期与重复账单 ----------

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 下一期的日期。每月重复按 anchor（原定几号）算，31 号遇到小月落在当月最后一天，下个月再回到 31 号。 */
export function nextDate(d, rep, anchor) {
  const [y, m, day] = d.split('-').map(Number);
  if (rep !== 'm') return isoDate(new Date(y, m - 1, day + (rep === 'w' ? 7 : 14)));
  const last = new Date(y, m + 1, 0).getDate();
  return isoDate(new Date(y, m, Math.min(anchor || day, last)));
}

// 一串重复账单共用前 11 位编号，第 n 期的编号是「前缀 + x + n」。
const ROOT = 11;
export const nextId = (id) => `${id.slice(0, ROOT)}x${(Number(id.slice(ROOT + 1)) || 0) + 1}`;
/** 重复设置只在最新一期上生效；下一期已经存在（哪怕被删了）就说明它不是最新的。 */
export const isRepeatHead = (g, t) => !!t.rep && !g.tx[nextId(t.id)];

/**
 * 补上到期的重复账单。编号和时间戳都由账单本身推出，所以几台设备各自补，合并后仍只有一份，
 * 而且时间戳早于任何人工修改，不会盖掉别人的编辑。
 */
export function dueRepeats(g, today) {
  const out = [];
  for (const start of liveTx(g)) {
    if (!isRepeatHead(g, start)) continue;
    let t = start;
    for (let i = 0; i < 400; i++) {
      const d = nextDate(t.d, t.rep, t.ra);
      if (d > today) break;
      const u = Date.parse(d) - 14 * 3600e3;
      t = { ...t, id: nextId(t.id), d, c: u, u };
      delete t.ub;
      out.push(t);
    }
  }
  return out;
}

// ---------- 编号、清洗、合并 ----------

const ABC = '0123456789abcdefghijklmnopqrstuvwxyz';
export function newId(prefix, len = 10) {
  const buf = crypto.getRandomValues(new Uint8Array(len * 2));
  let s = prefix;
  for (const b of buf) if (b < 252 && s.length <= len) s += ABC[b % 36];
  while (s.length <= len) s += ABC[Math.floor(Math.random() * 36)];
  return s;
}

const ID = { g: /^g[0-9a-z]{8,40}$/, m: /^m[0-9a-z]{6,40}$/, t: /^t[0-9a-z]{10,20}$/ };
export const isId = (kind, v) => typeof v === 'string' && ID[kind].test(v);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const int = (v) => (Number.isSafeInteger(v) ? v : 0);
const time = (v) => (Number.isFinite(v) && v > 0 && v < 1e14 ? Math.floor(v) : 0);
const amounts = (o, neg = false) => {
  const out = {};
  for (const [k, v] of Object.entries(o && typeof o === 'object' ? o : {})) {
    if (isId('m', k) && Number.isSafeInteger(v) && (neg || v >= 0)) out[k] = v;
  }
  return out;
};

export function cleanMember(m) {
  if (!m || !isId('m', m.id)) return null;
  const o = { id: m.id, name: str(m.name, 40) || '未命名', c: time(m.c), u: time(m.u) };
  if (m.del) o.del = 1;
  return o;
}

export function cleanTx(t) {
  if (!t || !isId('t', t.id)) return null;
  const o = {
    id: t.id, k: t.k === 'p' ? 'p' : 'e', a: int(t.a), cur: CUR.has(t.cur) ? t.cur : 'USD',
    r: Number.isFinite(t.r) && t.r > 0 ? t.r : 1, d: /^\d{4}-\d\d-\d\d$/.test(t.d) ? t.d : '1970-01-01',
    c: time(t.c), u: time(t.u),
  };
  if (o.a < 0) return null;
  if (isId('m', t.cb)) o.cb = t.cb;
  if (isId('m', t.ub)) o.ub = t.ub;
  if (t.n) o.n = str(t.n, 500);
  if (t.del) o.del = 1;
  if (o.k === 'p') {
    if (!isId('m', t.from) || !isId('m', t.to)) return null;
    o.from = t.from; o.to = t.to;
    return o;
  }
  o.t = str(t.t, 80) || '未命名';
  o.cat = CAT.has(t.cat) ? t.cat : 'other';
  o.m = ['eq', 'ex', 'pct', 'sh', 'adj'].includes(t.m) ? t.m : 'eq';
  o.pay = amounts(t.pay);
  o.s = amounts(t.s, o.m === 'adj');
  if (sumOf(o.pay) !== o.a || splitExpense(o).error) return null;
  if (['w', 'b', 'm'].includes(t.rep)) o.rep = t.rep;
  if (o.rep === 'm' && t.ra >= 1 && t.ra <= 31) o.ra = int(t.ra);
  return o;
}

/** 链接、文件、云端来的数据都先过这里：只留认识的字段，算不平的账直接丢掉。 */
export function cleanGroup(g) {
  if (!g || typeof g !== 'object' || !isId('g', g.id)) return null;
  const meta = g.meta || {};
  const out = {
    id: g.id,
    meta: {
      name: str(meta.name, 60) || '未命名群组', cur: CUR.has(meta.cur) ? meta.cur : 'USD',
      note: int(meta.note) % 6, simplify: meta.simplify ? 1 : 0, c: time(meta.c), u: time(meta.u),
    },
    members: {}, tx: {},
  };
  for (const m of Object.values(g.members || {})) { const c = cleanMember(m); if (c) out.members[c.id] = c; }
  for (const t of Object.values(g.tx || {})) { const c = cleanTx(t); if (c) out.tx[c.id] = c; }
  return out;
}

const canon = (v) => (v && typeof v === 'object'
  ? '{' + Object.keys(v).sort().map((k) => k + ':' + canon(v[k])).join() + '}'
  : JSON.stringify(v));
export const same = (a, b) => canon(a) === canon(b);
const newer = (a, b) => (!a ? b : !b ? a : a.u !== b.u ? (a.u > b.u ? a : b) : canon(a) >= canon(b) ? a : b);

/** 每条记录各自「后改的赢」。结果与合并顺序无关，重复合并也不会变。 */
export function mergeGroup(a, b) {
  if (!a) return b;
  if (!b) return a;
  const out = { id: a.id, meta: newer(a.meta, b.meta), members: {}, tx: {} };
  for (const part of ['members', 'tx']) {
    for (const id of new Set([...Object.keys(a[part]), ...Object.keys(b[part])])) {
      out[part][id] = newer(a[part][id], b[part][id]);
    }
  }
  return out;
}

/** mine 里比 theirs 新的记录，写成 { "tx/<id>": 记录 } 的形式，用来上传。 */
export function diffPaths(mine, theirs) {
  const out = {};
  if (!theirs || !same(mine.meta, theirs.meta)) out.meta = mine.meta;
  for (const part of ['members', 'tx']) {
    for (const [id, v] of Object.entries(mine[part])) {
      const o = theirs && theirs[part][id];
      if (!o || !same(v, o)) out[`${part}/${id}`] = v;
    }
  }
  return out;
}

// ---------- 链接与导出 ----------

const b64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const pipe = async (bytes, stream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export const packGroup = async (g) =>
  b64(await pipe(new TextEncoder().encode(JSON.stringify(g)), new CompressionStream('deflate-raw')));

export async function unpackGroup(s) {
  try {
    const bytes = await pipe(unb64(s), new DecompressionStream('deflate-raw'));
    return cleanGroup(JSON.parse(new TextDecoder().decode(bytes)));
  } catch { return null; }
}

export function toCSV(g) {
  const ms = members(g);
  const base = g.meta.cur;
  const extra = Object.values(g.members).filter((m) => m.del);
  const all = [...ms, ...extra];
  const name = (id) => g.members[id]?.name || '?';
  // 以 = + - @ 开头的文字在 Excel 里会被当成公式，前面加一个单引号
  const q = (v) => {
    let s = String(v);
    if (/^[=+\-@\t]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const num = (v, c) => formatPlain(v, c, false).replace('−', '-');
  const rows = [['日期', '内容', '类别', '金额', '币种', `折合${base}`, '付款人', ...all.map((m) => m.name), '备注']];
  for (const t of liveTx(g).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.c - b.c))) {
    const net = txNet(t, base);
    rows.push([
      t.d, t.k === 'p' ? `${name(t.from)} 还给 ${name(t.to)}` : t.t, t.k === 'p' ? '还款' : cat(t.cat).name,
      num(t.a, t.cur), t.cur, num(toBase(t.a, t.cur, base, t.r), base),
      t.k === 'p' ? name(t.from) : Object.keys(t.pay).filter((k) => t.pay[k]).map(name).join('、'),
      ...all.map((m) => num(net[m.id] || 0, base)), t.n || '',
    ]);
  }
  const net = balances(g);
  rows.push(['', '余额', '', '', base, '', '', ...all.map((m) => num(net[m.id] || 0, base)), '']);
  return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n');
}

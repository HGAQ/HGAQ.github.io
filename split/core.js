// 分账核心：金额、拆分、余额、最少转账、合并。不碰 DOM，也不碰网络。
// 所有金额都是「最小货币单位」的整数（美元是美分，日元是円），不用浮点数累加。

export const CURRENCIES = [
  ['USD', 'US dollar', '$', 2], ['CNY', 'Chinese yuan', '¥', 2], ['EUR', 'Euro', '€', 2],
  ['GBP', 'British pound', '£', 2], ['JPY', 'Japanese yen', 'JP¥', 0], ['HKD', 'Hong Kong dollar', 'HK$', 2],
  ['TWD', 'Taiwan dollar', 'NT$', 2], ['KRW', 'Korean won', 'KRW ', 0], ['SGD', 'Singapore dollar', 'S$', 2],
  ['CAD', 'Canadian dollar', 'CA$', 2], ['AUD', 'Australian dollar', 'A$', 2], ['NZD', 'New Zealand dollar', 'NZ$', 2],
  ['CHF', 'Swiss franc', 'CHF ', 2], ['THB', 'Thai baht', 'THB ', 2], ['MYR', 'Malaysian ringgit', 'RM ', 2],
  ['VND', 'Vietnamese dong', 'VND ', 0], ['IDR', 'Indonesian rupiah', 'IDR ', 0], ['INR', 'Indian rupee', 'INR ', 2],
  ['MXN', 'Mexican peso', 'MX$', 2], ['SEK', 'Swedish krona', 'SEK ', 2], ['DKK', 'Danish krone', 'DKK ', 2],
  ['NOK', 'Norwegian krone', 'NOK ', 2], ['ISK', 'Icelandic króna', 'ISK ', 0], ['TRY', 'Turkish lira', 'TRY ', 2],
  ['PHP', 'Philippine peso', 'PHP ', 2], ['MOP', 'Macanese pataca', 'MOP ', 2], ['BRL', 'Brazilian real', 'R$', 2],
  ['PLN', 'Polish złoty', 'PLN ', 2], ['CZK', 'Czech koruna', 'CZK ', 2], ['HUF', 'Hungarian forint', 'HUF ', 2],
  ['RON', 'Romanian leu', 'RON ', 2], ['ILS', 'Israeli shekel', 'ILS ', 2], ['AED', 'UAE dirham', 'AED ', 2],
  ['SAR', 'Saudi riyal', 'SAR ', 2], ['ZAR', 'South African rand', 'ZAR ', 2], ['EGP', 'Egyptian pound', 'EGP ', 2],
  ['RUB', 'Russian ruble', 'RUB ', 2], ['UAH', 'Ukrainian hryvnia', 'UAH ', 2], ['PKR', 'Pakistani rupee', 'PKR ', 2],
  ['BDT', 'Bangladeshi taka', 'BDT ', 2], ['LKR', 'Sri Lankan rupee', 'LKR ', 2], ['CLP', 'Chilean peso', 'CLP ', 0],
  ['COP', 'Colombian peso', 'COP ', 2], ['ARS', 'Argentine peso', 'ARS ', 2], ['PEN', 'Peruvian sol', 'PEN ', 2],
].map(([code, name, sym, dec]) => ({ code, name, sym, dec }));

const CUR = new Map(CURRENCIES.map((c) => [c.code, c]));
export const cur = (code) => CUR.get(code) || CUR.get('USD');

export const CATEGORIES = [
  ['food', 'fork-knife', 'Food'], ['grocery', 'shopping-cart', 'Groceries'], ['rent', 'house', 'Rent'],
  ['utility', 'lightning', 'Utilities'], ['transit', 'car', 'Transport'], ['flight', 'airplane-tilt', 'Flight'],
  ['hotel', 'bed', 'Hotel'], ['fun', 'film-slate', 'Fun'], ['shop', 'shopping-bag', 'Shopping'],
  ['home', 'armchair', 'Home'], ['health', 'first-aid-kit', 'Health'], ['gift', 'gift', 'Gift'],
  ['other', 'receipt', 'Other'],
].map(([id, icon, name]) => ({ id, icon, name }));
const CAT = new Map(CATEGORIES.map((c) => [c.id, c]));
export const cat = (id) => CAT.get(id) || CAT.get('other');

export const TYPES = [
  ['trip', 'airplane-tilt', 'Trip'], ['home', 'house', 'Home'], ['couple', 'heart', 'Couple'], ['other', 'users-three', 'Other'],
].map(([id, icon, name]) => ({ id, icon, name }));
export const groupType = (g) => TYPES.find((t) => t.id === g.meta.type) || TYPES[3];

const GUESS = [
  ['flight', /机票|航班|flight|airline|airfare/i],
  ['hotel', /酒店|民宿|住宿|旅馆|hotel|airbnb|hostel/i],
  ['rent', /房租|租金|押金|\brent\b/i],
  ['utility', /水电|电费|水费|网费|燃气|煤气|暖气|话费|wi-?fi|internet|electric|utilit|\bpower\b|water bill/i],
  ['transit', /打车|出租|地铁|公交|油费|加油|停车|火车|高铁|租车|过路|uber|lyft|taxi|metro|train|\bgas\b|parking|\bbus\b/i],
  ['grocery', /买菜|超市|水果|蔬菜|大华|h ?mart|costco|trader joe|whole ?foods|walmart|grocer|市场/i],
  ['health', /药|医院|看病|诊所|doctor|pharmacy|cvs/i],
  ['gift', /礼物|生日|红包|gift/i],
  ['home', /家具|日用|清洁|纸巾|宜家|洗衣|ikea|furniture|laundry/i],
  ['fun', /电影|门票|演唱会|ktv|滑雪|游戏|展|乐园|博物馆|ticket|movie|museum|concert|\bski|\bshow\b|\bgame/i],
  ['food', /饭|餐|火锅|烧烤|奶茶|咖啡|外卖|面|寿司|拉面|披萨|酒|吃|cafe|coffee|lunch|dinner|brunch|breakfast|pizza|\bbar\b|restaurant|food|sushi|ramen|noodle|burger|bbq|hot ?pot|beer|wine|drinks|snack|\btea\b|boba/i],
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
 * 拆分方式 m（界面只提供前三种，sh 和 adj 是旧账单留下的）：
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
  if (!ids.length) return { owed: {}, error: 'empty' };
  if (m === 'ex') {
    const left = a - sumOf(s);
    return { owed: { ...s }, left, error: left ? 'sum' : null };
  }
  if (m === 'pct') {
    const left = 10000 - sumOf(s);
    return { owed: left ? {} : apportion(a, s, id), left, error: left ? 'sum' : null };
  }
  if (m === 'sh') {
    if (sumOf(s) <= 0) return { owed: {}, error: 'empty' };
    return { owed: apportion(a, s, id), error: null };
  }
  if (m === 'adj') {
    const rest = a - sumOf(s);
    if (rest < 0) return { owed: {}, error: 'over' };
    const base = apportion(rest, Object.fromEntries(ids.map((k) => [k, 1])), id);
    const owed = Object.fromEntries(ids.map((k) => [k, (base[k] || 0) + s[k]]));
    if (Object.values(owed).some((v) => v < 0)) return { owed, error: 'negative' };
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

const byTime = (a, b) => (a.d !== b.d ? (a.d < b.d ? -1 : 1) : a.c - b.c || (a.id < b.id ? -1 : 1));
/** 没删掉的花费和还款，不含平账记录。 */
export const liveTx = (g) => Object.values(g.tx).filter((t) => !t.del && t.k !== 's');

// ---------- 平账 ----------
// 平账记录 k:'s' 记下「这次结清了哪几笔」(ids) 和「谁付给谁」(p)。被结清的账不再算进余额，
// 所以之后补录的旧账、两个人同时点了平账，都不会把数字弄乱；删掉平账记录就恢复原样。

/** Map：账单编号 → 结清它的那次平账。 */
export function settledBy(g) {
  const out = new Map();
  const list = Object.values(g.tx).filter((t) => t.k === 's' && !t.del).sort((a, b) => a.c - b.c || (a.id < b.id ? -1 : 1));
  for (const e of list) {
    for (const id of e.ids.split(' ')) {
      const t = g.tx[id];
      if (t && !t.del && t.k !== 's' && !out.has(id)) out.set(id, e);
    }
  }
  return out;
}
/** 有效的平账，新的在前。 */
export const evens = (g) => [...new Set(settledBy(g).values())].sort((a, b) => byTime(b, a));
/** 还没结清的账。余额只看这些。 */
export function openTx(g) {
  const done = settledBy(g);
  return liveTx(g).filter((t) => !done.has(t.id));
}

/** 把现在没结清的账一次平掉；已经两清时返回 null。 */
export function settleAll(g, { id, d, c, cb }) {
  const p = simplifyDebts(balances(g)).map(({ from, to, a }) => ({ f: from, t: to, a }));
  return p.length ? { id, k: 's', d, c, cb, cur: g.meta.cur, p, ids: openTx(g).map((t) => t.id).join(' ') } : null;
}

const SETTLE = /\b(even|settle\w*|(pay|paid) ?back|repa(y|id)\w*|reimburs\w*|venmo|zelle|cash ?app|paypal|transfer)\b|平账|平帐|结清|结账|结帐|清账|清帐|还款|还钱|转账|转帐/i;
/** 一笔账其实是「谁把钱还给谁」时，返回 { f, t, a }：还款，或者名字像平账、且付款人自己一分不摊的账。 */
function asTransfer(t) {
  if (t.k === 'p') return { f: t.from, t: t.to, a: t.a };
  if (t.k !== 'e' || !SETTLE.test(t.t)) return null;
  const net = Object.entries(txNet({ ...t, r: 1 }, t.cur)).filter(([, v]) => v);
  const plus = net.find(([, v]) => v === t.a);
  const minus = net.find(([, v]) => v === -t.a);
  return net.length === 2 && plus && minus ? { f: plus[0], t: minus[0], a: t.a } : null;
}

/**
 * 找出已经发生过的平账：按时间顺序累加，某笔还款之后所有人正好归零，那笔就是平账。
 * 返回要替换成平账记录的账（编号不变）。各币种分别归零也算，免得汇率的零头挡住。
 */
export function findEvens(g) {
  const out = [];
  let own = {};
  let base = {};
  let ids = [];
  const add = (sum, net, code) => { for (const [id, v] of Object.entries(net)) sum[code + id] = (sum[code + id] || 0) + v; };
  const flat = (sum) => Object.values(sum).every((v) => !v);
  for (const t of openTx(g).sort(byTime)) {
    const was = flat(base) || flat(own);
    add(own, txNet({ ...t, r: 1 }, t.cur), t.cur);
    add(base, txNet(t, g.meta.cur), '');
    const p = !was && (flat(own) || flat(base)) ? asTransfer(t) : null;
    if (!p) { ids.push(t.id); continue; }
    out.push({ id: t.id, k: 's', d: t.d, c: t.c, u: t.u, cb: t.cb, x: t.x, cur: t.cur, t: t.t, p: [p], ids: ids.join(' ') });
    own = {}; base = {}; ids = [];
  }
  return out;
}

export const members = (g) =>
  Object.values(g.members).filter((m) => !m.del).sort((a, b) => a.c - b.c || (a.id < b.id ? -1 : 1));

// ---------- 余额与结算 ----------

export function balances(g) {
  const net = Object.fromEntries(Object.keys(g.members).map((id) => [id, 0]));
  for (const t of openTx(g)) {
    for (const [id, v] of Object.entries(txNet(t, g.meta.cur))) net[id] = (net[id] || 0) + v;
  }
  return net;
}

/** 一笔账里谁欠谁：[{ from, to, a }]。只有一个人付钱时，就是每个人欠他自己的那份。 */
export function txDebts(t, base) {
  const net = txNet(t, base);
  const deb = Object.keys(net).filter((k) => net[k] < 0).sort().map((k) => [k, -net[k]]);
  const cre = Object.keys(net).filter((k) => net[k] > 0).sort().map((k) => [k, net[k]]);
  const out = [];
  let j = 0;
  for (const [from, amt] of deb) {
    let rest = amt;
    while (rest > 0 && j < cre.length) {
      const a = Math.min(rest, cre[j][1]);
      out.push({ from, to: cre[j][0], a });
      rest -= a;
      cre[j][1] -= a;
      if (!cre[j][1]) j++;
    }
  }
  return out;
}

const bigFirst = (p, q) => q.a - p.a || (p.from + p.to < q.from + q.to ? -1 : 1);

/**
 * 按账单直接算谁欠谁：同两个人之间互相抵消，再去掉绕圈的欠款（甲欠乙、乙欠丙、丙欠甲）。
 * 绕圈出现在有人按「最少转账」付过钱之后；去掉它们，大家都结清时这里就是空的。
 */
export function directDebts(g) {
  const owe = {}; // owe[from][to] > 0
  const add = (from, to, a) => {
    const back = owe[to]?.[from] || 0;
    const v = (owe[from]?.[to] || 0) + a - back;
    if (owe[to]) delete owe[to][from];
    if (owe[from]) delete owe[from][to];
    if (v > 0) (owe[from] ||= {})[to] = v;
    if (v < 0) (owe[to] ||= {})[from] = -v;
  };
  for (const t of openTx(g)) for (const d of txDebts(t, g.meta.cur)) add(d.from, d.to, d.a);
  const next = (id) => Object.keys(owe[id] || {}).sort();
  const findCycle = () => {
    const done = new Set();
    const path = [];
    const visit = (id) => {
      const at = path.indexOf(id);
      if (at >= 0) return path.slice(at);
      if (done.has(id)) return null;
      path.push(id);
      for (const to of next(id)) { const c = visit(to); if (c) return c; }
      path.pop();
      done.add(id);
      return null;
    };
    for (const id of Object.keys(owe).sort()) { const c = visit(id); if (c) return c; }
    return null;
  };
  for (let c = findCycle(); c; c = findCycle()) {
    const steps = c.map((id, i) => [id, c[(i + 1) % c.length]]);
    const min = Math.min(...steps.map(([x, y]) => owe[x][y]));
    for (const [x, y] of steps) { owe[x][y] -= min; if (!owe[x][y]) delete owe[x][y]; }
  }
  return Object.entries(owe).flatMap(([from, to]) => Object.entries(to).map(([id, a]) => ({ from, to: id, a }))).sort(bigFirst);
}

/**
 * 两个人之间的明细。lent：to 替 from 付的；back：from 替 to 付的；paid：两人之间的还款（from 付给 to 为正）。
 * net = lent − back − paid。
 */
export function pairDetail(g, from, to) {
  const out = { lent: [], back: [], paid: [], lentSum: 0, backSum: 0, paidSum: 0, net: 0 };
  for (const t of openTx(g)) {
    for (const d of txDebts(t, g.meta.cur)) {
      const fwd = d.from === from && d.to === to;
      if (!fwd && !(d.from === to && d.to === from)) continue;
      // 还款在账上是「收款人欠付款人」，所以方向和花费相反
      const kind = t.k === 'p' ? 'paid' : fwd ? 'lent' : 'back';
      const a = t.k === 'p' && fwd ? -d.a : d.a;
      out[kind].push({ t, a });
      out[`${kind}Sum`] += a;
    }
  }
  out.net = out.lentSum - out.backSum - out.paidSum;
  for (const k of ['lent', 'back', 'paid']) out[k].sort((x, y) => (x.t.d !== y.t.d ? (x.t.d < y.t.d ? 1 : -1) : y.t.c - x.t.c));
  return out;
}

/** 某人的两个总数：别人欠他的、他欠别人的（抵消之前）。已经两清的人不算在内；两数之差就是他的净额。 */
export function myTotals(g, me, edges = directDebts(g)) {
  let owed = 0;
  let owe = 0;
  for (const e of edges) {
    if (e.from !== me && e.to !== me) continue;
    const other = pairDetail(g, e.from, e.to).backSum; // 反方向被抵掉的部分
    if (e.to === me) { owed += e.a + other; owe += other; } else { owe += e.a + other; owed += other; }
  }
  return { owed, owe };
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
  return out.sort(bigFirst);
}

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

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
  const o = { id: m.id, name: str(m.name, 40) || 'Unnamed', c: time(m.c), u: time(m.u) };
  if (m.x) o.x = str(m.x, 40); // 在 Splitwise 里的名字，改名后还能认出来
  if (m.del) o.del = 1;
  return o;
}

export function cleanTx(t) {
  if (!t || !isId('t', t.id)) return null;
  const o = {
    id: t.id, k: t.k === 'p' || t.k === 's' ? t.k : 'e', a: int(t.a), cur: CUR.has(t.cur) ? t.cur : 'USD',
    r: Number.isFinite(t.r) && t.r > 0 ? t.r : 1, d: /^\d{4}-\d\d-\d\d$/.test(t.d) ? t.d : '1970-01-01',
    c: time(t.c), u: time(t.u),
  };
  if (o.a < 0) return null;
  if (isId('m', t.cb)) o.cb = t.cb;
  if (isId('m', t.ub)) o.ub = t.ub;
  if (t.n) o.n = str(t.n, 500);
  if (t.x) o.x = str(t.x, 20); // 导入时那一行的指纹，再次导入时用来认出同一笔
  if (t.del) o.del = 1;
  if (o.k === 's') {
    o.p = Object.values(t.p || {}).filter((p) => p && isId('m', p.f) && isId('m', p.t) && Number.isSafeInteger(p.a) && p.a > 0).map(({ f, t: to, a }) => ({ f, t: to, a }));
    o.ids = [...new Set(str(t.ids, 1e6).split(' ').filter((id) => isId('t', id)))].sort().join(' ');
    o.a = o.p.reduce((s, p) => s + p.a, 0);
    if (t.t) o.t = str(t.t, 80);
    return o.p.length && o.ids ? o : null;
  }
  if (o.k === 'p') {
    if (!isId('m', t.from) || !isId('m', t.to)) return null;
    o.from = t.from; o.to = t.to;
    return o;
  }
  o.t = str(t.t, 80) || 'Unnamed';
  o.cat = CAT.has(t.cat) ? t.cat : 'other';
  o.m = ['eq', 'ex', 'pct', 'sh', 'adj'].includes(t.m) ? t.m : 'eq';
  o.pay = amounts(t.pay);
  o.s = amounts(t.s, o.m === 'adj');
  if (sumOf(o.pay) !== o.a || splitExpense(o).error) return null;
  return o;
}

/** 链接、文件、云端来的数据都先过这里：只留认识的字段，算不平的账直接丢掉。 */
export function cleanGroup(g) {
  if (!g || typeof g !== 'object' || !isId('g', g.id)) return null;
  const meta = g.meta || {};
  const out = {
    id: g.id,
    meta: {
      name: str(meta.name, 60) || 'Untitled group', cur: CUR.has(meta.cur) ? meta.cur : 'USD',
      type: TYPES.some((t) => t.id === meta.type) ? meta.type : 'other', c: time(meta.c), u: time(meta.u),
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

// ---------- 旧版分享链接（账目直接写在链接里） ----------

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

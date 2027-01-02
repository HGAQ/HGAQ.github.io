// 谁欠谁：关系图、列表、点开看明细
import { cat, formatMoney, members, balances, directDebts, simplifyDebts, pairDetail, liveTx } from './core.js?v=11';
import { h, svg, icon, tile, avatar, colorOf, money, sheet, dayText } from './ui.js?v=11';
import { getMe } from './store.js?v=11';
import { expenseForm, paymentForm } from './form.js?v=11';
import { settleSheet } from './settle.js?v=11';

let mode = 'direct'; // direct：按账单，每笔都能查；simple：合并成最少的转账次数
let focus = null; // 点了头像后只看这个人的
let shownFor = '';

const nameOf = (g, id) => g.members[id]?.name || '?';
const You = (g, id) => (id === getMe(g.id) ? 'You' : nameOf(g, id));
const you = (g, id) => (id === getMe(g.id) ? 'you' : nameOf(g, id));
const verb = (g, id, one, many) => (id === getMe(g.id) ? many : one);
/** 和我有关的才上色：收绿，付橙。 */
const toneOf = (g, e) => (e.to === getMe(g.id) ? 'pos' : e.from === getMe(g.id) ? 'neg' : 'other');
const sameEdges = (a, b) => a.length === b.length && a.every((e) => b.some((f) => f.from === e.from && f.to === e.to && f.a === e.a));

export function owePage(g, redraw) {
  if (shownFor !== g.id) { shownFor = g.id; focus = null; }
  const net = balances(g);
  const direct = directDebts(g);
  const simple = simplifyDebts(net);
  const both = !sameEdges(direct, simple);
  const edges = both && mode === 'simple' ? simple : direct;
  if (focus && !edges.some((e) => e.from === focus || e.to === focus)) focus = null;
  const seen = edges.filter((e) => !focus || e.from === focus || e.to === focus);
  const open = (e) => (edges === simple ? simpleSheet(g, e, direct, net) : pairSheet(g, e));
  const bar = h('header.bar', null, h('a.icon-btn', { href: `#/g/${g.id}`, 'aria-label': 'Back' }, icon('caret-left')), h('h1', null, 'Who owes who'));
  if (!edges.length) {
    return h('main.group', null, bar, h('div.blank.small', null, h('span.pos', null, icon('check-circle')), h('p', null, 'All settled up'),
      members(g).length > 1 && liveTx(g).length ? h('button.wide', { type: 'button', onclick: () => paymentForm(g.id) }, icon('money'), 'Record a payment') : null));
  }
  return h('main.group', null, bar,
    both ? h('div.seg', { role: 'radiogroup', 'aria-label': 'View' }, [['direct', 'Direct', direct], ['simple', 'Simplified', simple]].map(([k, t, list]) => h('label', null,
      h('input', { type: 'radio', name: 'view', checked: mode === k, 'aria-label': t, onchange: () => { mode = k; redraw(); } }),
      h('span', null, t, h('small', null, `${list.length} payment${list.length > 1 ? 's' : ''}`))))) : null,
    graph(g, edges, net, open, redraw),
    h('ul.rows.net', null, seen.map((e) => h('li', null, h('button.row', { type: 'button', onclick: () => open(e) },
      h('span.pair', null, avatar(g.members[e.from]), icon('arrow-right'), avatar(g.members[e.to])),
      h('span.grow.who-row', null, `${You(g, e.from)} ${verb(g, e.from, 'owes', 'owe')} ${you(g, e.to)}`, edges === direct ? offset(g, e) : null),
      money(e.a, g.meta.cur, `strong ${toneOf(g, e)}`), h('span.muted', null, icon('caret-right')))))),
    h('button.primary.pay.all', { type: 'button', onclick: () => settleSheet(g.id) }, icon('check-circle'), 'Settle up'));
}

/** 互相都垫过钱时，写出是怎么抵的。 */
function offset(g, e) {
  const p = pairDetail(g, e.from, e.to);
  return p.backSum ? h('small.muted.num', null, `${formatMoney(e.a + p.backSum, g.meta.cur)} − ${formatMoney(p.backSum, g.meta.cur)}`) : null;
}

// ---------- 图 ----------

const W = 380;
const R = 21;

/** 围成一圈，自己在最上面；七个人以内挑交叉最少的排法。 */
function arrange(ids, edges, me) {
  const first = ids.includes(me) ? me : ids[0];
  const rest = ids.filter((id) => id !== first);
  const cost = (order) => {
    const at = new Map(order.map((id, i) => [id, i]));
    let n = 0;
    for (let i = 0; i < edges.length; i++) {
      const [a, b] = [at.get(edges[i].from), at.get(edges[i].to)].sort((x, y) => x - y);
      for (let j = i + 1; j < edges.length; j++) {
        const [c, d] = [at.get(edges[j].from), at.get(edges[j].to)].sort((x, y) => x - y);
        if ((a < c && c < b && b < d) || (c < a && a < d && d < b)) n++;
      }
    }
    return n;
  };
  let best = [first, ...rest];
  if (rest.length > 6) return best;
  let low = cost(best);
  const go = (done, left) => {
    if (!low) return;
    if (!left.length) { const c = cost(done); if (c < low) { low = c; best = done; } return; }
    left.forEach((id, i) => go([...done, id], [...left.slice(0, i), ...left.slice(i + 1)]));
  };
  go([first], rest);
  return best;
}

function graph(g, edges, net, open, redraw) {
  const me = getMe(g.id);
  const base = g.meta.cur;
  const ids = arrange([...new Set(edges.flatMap((e) => [e.from, e.to]))].sort(), edges, me);
  const two = ids.length === 2;
  const HGT = two ? 150 : 372;
  const mid = { x: W / 2, y: HGT / 2 };
  const pos = new Map(ids.map((id, i) => {
    const t = (two ? Math.PI : -Math.PI / 2) + (i / ids.length) * Math.PI * 2;
    return [id, { x: mid.x + (two ? 120 : 140) * Math.cos(t), y: mid.y - (two ? 14 : 0) + 122 * Math.sin(t) }];
  }));
  const isUp = (p) => !two && p.y < mid.y - 1;
  const max = Math.max(...edges.map((e) => e.a));
  const boxes = ids.map((id) => { const p = pos.get(id); return [p.x - 36, p.y - R - (isUp(p) ? 36 : 4), 72, R * 2 + 40]; });
  const hits = (b) => boxes.reduce((n, c) => n + Math.max(0, Math.min(b[0] + b[2], c[0] + c[2]) - Math.max(b[0], c[0])) * Math.max(0, Math.min(b[1] + b[3], c[1] + c[3]) - Math.max(b[1], c[1])), 0);
  const off = (e) => focus && e.from !== focus && e.to !== focus;
  // 线太多时金额会糊成一片，只标跟自己（或选中的人）有关的；其余的点线或看列表
  const tagged = (e) => !off(e) && (edges.length <= 10 || focus || toneOf(g, e) !== 'other');
  const toward = (p, q, d) => { const n = Math.hypot(q.x - p.x, q.y - p.y) || 1; return { x: p.x + ((q.x - p.x) / n) * d, y: p.y + ((q.y - p.y) / n) * d }; };
  const lines = [];
  const tags = [];
  // 跟自己有关的压在上面
  const order = [...edges].sort((p, q) => (toneOf(g, p) !== 'other') - (toneOf(g, q) !== 'other') || p.a - q.a);
  for (const e of order) {
    const a = pos.get(e.from);
    const b = pos.get(e.to);
    // 线条微微弯向圆心；两头各留一点空，不贴着头像
    const c = { x: (a.x + b.x) / 2 + (mid.x - (a.x + b.x) / 2) * 0.24, y: two ? a.y : (a.y + b.y) / 2 + (mid.y - (a.y + b.y) / 2) * 0.24 };
    const s = toward(a, c, R + 6);
    const tip = toward(b, c, R + 7);
    const at = (t) => ({ x: (1 - t) ** 2 * s.x + 2 * t * (1 - t) * c.x + t * t * tip.x, y: (1 - t) ** 2 * s.y + 2 * t * (1 - t) * c.y + t * t * tip.y });
    const wide = 1 + 1.1 * Math.sqrt(e.a / max);
    const back = toward(tip, c, 7);
    const nx = (tip.y - back.y) / 7;
    const ny = (back.x - tip.x) / 7;
    const curve = `M${s.x.toFixed(1)} ${s.y.toFixed(1)}Q${c.x.toFixed(1)} ${c.y.toFixed(1)} ${tip.x.toFixed(1)} ${tip.y.toFixed(1)}`;
    const arrow = `M${(back.x + nx * 4.2).toFixed(1)} ${(back.y + ny * 4.2).toFixed(1)}L${tip.x.toFixed(1)} ${tip.y.toFixed(1)}L${(back.x - nx * 4.2).toFixed(1)} ${(back.y - ny * 4.2).toFixed(1)}`;
    const cls = `edge ${toneOf(g, e)}${off(e) ? ' off' : ''}`;
    const go = () => open(e);
    lines.push(svg('g', { class: cls, onclick: go },
      svg('path', { class: 'hit', d: curve }), svg('path', { d: curve + arrow, 'stroke-width': wide })));
    if (!tagged(e)) continue;
    const text = formatMoney(e.a, base);
    const tw = text.length * 7.2 + 8;
    // 金额标在线上，挨个位置试，选和头像、其他金额重叠最少的
    let spot = null;
    for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73]) {
      const p = at(t);
      const box = [p.x - tw / 2, p.y - 10, tw, 20];
      const n = hits(box);
      if (!spot || n < spot.n - 0.5) spot = { p, box, n };
      if (!n) break;
    }
    boxes.push(spot.box);
    tags.push(svg('g', {
      class: cls, role: 'button', tabindex: 0, 'aria-label': `${You(g, e.from)} ${verb(g, e.from, 'owes', 'owe')} ${you(g, e.to)} ${text}`,
      onclick: go, onkeydown: (k) => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); go(); } },
    },
    svg('rect', { x: spot.box[0], y: spot.box[1] - 5, width: tw, height: 30, rx: 8 }),
    svg('text', { x: spot.p.x, y: spot.p.y + 4.3 }, text)));
  }
  const nodes = ids.map((id) => {
    const p = pos.get(id);
    const name = You(g, id);
    const far = focus && id !== focus && !edges.some((e) => !off(e) && (e.from === id || e.to === id));
    const toggle = () => { focus = focus === id ? null : id; redraw(); };
    const y = isUp(p) ? p.y - R - 24 : p.y + R + 18;
    return svg('g', {
      class: `node a${colorOf(id)}${far ? ' off' : ''}${focus === id ? ' on' : ''}`, role: 'button', tabindex: 0, 'aria-pressed': String(focus === id), 'aria-label': `${name}, ${net[id] > 0 ? '+' : ''}${formatMoney(net[id], base)}`,
      onclick: toggle, onkeydown: (k) => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); toggle(); } },
    },
    svg('circle', { cx: p.x, cy: p.y, r: R }),
    svg('text', { class: 'letter', x: p.x, y: p.y + 5.5 }, [...nameOf(g, id)][0].toUpperCase()),
    svg('text', { class: 'who-name', x: p.x, y }, [...name].length > 11 ? `${[...name].slice(0, 10).join('')}…` : name),
    svg('text', { class: `who-net ${net[id] > 0 ? 'pos' : net[id] < 0 ? 'neg' : ''}`, x: p.x, y: y + 15 }, `${net[id] > 0 ? '+' : ''}${formatMoney(net[id], base)}`));
  });
  return svg('svg', { class: 'graph', viewBox: `0 0 ${W} ${HGT}`, role: 'group', 'aria-label': 'Who owes who' }, lines, tags, nodes);
}

// ---------- 明细 ----------

function heading(g, e) {
  return h('div.pair-head', null,
    h('span.pair.lg', null, avatar(g.members[e.from], 'xl'), icon('arrow-right'), avatar(g.members[e.to], 'xl')),
    h('p', null, `${You(g, e.from)} ${verb(g, e.from, 'owes', 'owe')} ${you(g, e.to)}`),
    money(e.a, g.meta.cur, `sum ${toneOf(g, e)}`));
}

const payBtn = (g, e, close) => h('button.primary.pay', { type: 'button', onclick: () => { close(); paymentForm(g.id, e); } }, icon('money'), 'Record payment');

/** 两个人之间：谁替谁付了哪几笔，抵掉多少，最后剩多少。 */
function pairSheet(g, e) {
  const base = g.meta.cur;
  const p = pairDetail(g, e.from, e.to);
  sheet('Details', (close) => {
    const row = ({ t, a }, minus) => h('li', null, h('button.row', { type: 'button', onclick: () => { close(); if (t.k === 'p') paymentForm(g.id, { txId: t.id }); else expenseForm(g.id, t.id); } },
      t.k === 'p' ? tile('money', 'pay') : tile(cat(t.cat).icon, t.cat),
      h('span.grow', null, h('span.name', null, t.k === 'p' ? 'Payment' : t.t), h('small.muted', null, t.k === 'p' ? dayText(t.d).md : `${dayText(t.d).md}, ${formatMoney(t.a, t.cur)} total`)),
      money(minus ? -a : a, base)));
    const part = (title, list, sum, minus) => (list.length ? [h('h3', null, h('span.grow', null, title), money(minus ? -sum : sum, base)), h('ul.rows', null, list.map((x) => row(x, minus)))] : null);
    const rerouted = p.net - e.a;
    return h('div.detail', null, heading(g, e),
      part(`${You(g, e.to)} paid for ${you(g, e.from)}`, p.lent, p.lentSum),
      part(`${You(g, e.from)} paid for ${you(g, e.to)}`, p.back, p.backSum, true),
      part('Payments', p.paid, p.paidSum, true),
      rerouted ? h('h3', null, h('span.grow', null, 'Settled through others'), money(-rerouted, base)) : null,
      h('h3.total-line', null, h('span.grow', null, 'Total'), money(e.a, base, toneOf(g, e))),
      payBtn(g, e, close));
  });
}

/** 合并后的转账对不上某几笔账，所以改为说明付款人的总数是怎么来的。 */
function simpleSheet(g, e, direct, net) {
  const base = g.meta.cur;
  const out = direct.filter((d) => d.from === e.from);
  const back = direct.filter((d) => d.to === e.from);
  sheet('Details', (close) => {
    const row = (d, minus) => h('li', null, h('button.row', { type: 'button', onclick: () => { close(); pairSheet(g, d); } },
      avatar(g.members[minus ? d.from : d.to]),
      h('span.grow', null, minus ? `${You(g, d.from)} ${verb(g, d.from, 'owes', 'owe')} ${you(g, d.to)}` : `Owed to ${you(g, d.to)}`),
      money(minus ? -d.a : d.a, base), h('span.muted', null, icon('caret-right'))));
    return h('div.detail', null, heading(g, e),
      h('h3', null, h('span.grow', null, `${verb(g, e.from, `${nameOf(g, e.from)}'s`, 'Your')} debts`)),
      h('ul.rows', null, out.map((d) => row(d)), back.map((d) => row(d, true))),
      h('h3.total-line', null, h('span.grow', null, `${You(g, e.from)} ${verb(g, e.from, 'pays', 'pay')} in total`), money(-net[e.from], base)),
      payBtn(g, e, close));
  });
}

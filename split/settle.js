// 平账：一键结清、平账详情、已结清账单的只读详情
import { cat, formatMoney, balances, simplifyDebts, openTx, liveTx, settledBy, settleAll, ledger, isoDate, newId } from './core.js?v=10';
import { h, icon, tile, avatar, money, sheet, toast, dayText } from './ui.js?v=10';
import { getGroup, getMe, commit } from './store.js?v=10';
import { restoreTx } from './form.js?v=10';

const You = (g, id) => (id === getMe(g.id) ? 'You' : g.members[id]?.name || '?');
const you = (g, id) => (id === getMe(g.id) ? 'you' : g.members[id]?.name || '?');
const tone = (g, from, to) => (to === getMe(g.id) ? 'pos' : from === getMe(g.id) ? 'neg' : 'other');
const bills = (n) => `${n} bill${n === 1 ? '' : 's'}`;

const line = (g, { f, t, a }, code, text) => h('li', null, h('div.row', null,
  h('span.pair', null, avatar(g.members[f]), icon('arrow-right'), avatar(g.members[t])),
  h('span.grow.who-row', null, text), money(a, code, `strong ${tone(g, f, t)}`)));

/** 「Ann paid you $20.00」；有好几笔时只写笔数。 */
export const evenText = (g, e) => (e.p.length === 1 ? `${You(g, e.p[0].f)} paid ${you(g, e.p[0].t)} ${formatMoney(e.p[0].a, e.cur)}` : `${e.p.length} payments`);

export function settleSheet(gid) {
  const g = getGroup(gid);
  const list = simplifyDebts(balances(g));
  if (!list.length) { toast('Already even'); return; }
  sheet('Settle up', (close) => h('div.detail', null,
    h('ul.rows.first', null, list.map(({ from, to, a }) => line(g, { f: from, t: to, a }, g.meta.cur, `${You(g, from)} ${from === getMe(gid) ? 'pay' : 'pays'} ${you(g, to)}`))),
    h('button.primary.pay', {
      type: 'button', onclick: () => {
        close();
        const rec = settleAll(getGroup(gid), { id: newId('t'), d: isoDate(new Date()), c: Date.now(), cb: getMe(gid) });
        if (!rec) { toast('Already even'); return; }
        commit(gid, (x) => x.tx(rec));
        toast('Everyone is even', { label: 'Undo', run: () => undo(gid, rec.id) });
      },
    }, icon('check-circle'), 'Settle up'),
    h('p.note', null, `Crosses out ${bills(openTx(g).length)}`)));
}

function undo(gid, id) {
  commit(gid, (x) => x.tx({ ...getGroup(gid).tx[id], del: 1 }));
}

export function evenSheet(gid, id) {
  const g = getGroup(gid);
  const e = g.tx[id];
  const n = [...settledBy(g).values()].filter((x) => x.id === id).length;
  sheet('Even', (close) => h('div.detail', null,
    h('div.pair-head', null, h('span.even-mark', null, icon('check-circle')), h('p', null, `${dayText(e.d).full}, ${bills(n)}`)),
    h('ul.rows.first', null, e.p.map((p) => line(g, p, e.cur, `${You(g, p.f)} paid ${you(g, p.t)}`))),
    h('button.wide.neg.undo', {
      type: 'button', onclick: () => { close(); undo(gid, id); toast('Settle up undone', { label: 'Restore', run: () => restoreTx(gid, id) }); },
    }, icon('arrow-u-up-left'), 'Undo settle up')));
}

/** 结清了的账只能看；要改就先撤销那次平账。 */
export function billSheet(gid, id) {
  const g = getGroup(gid);
  const t = liveTx(g).find((x) => x.id === id);
  const e = settledBy(g).get(id);
  const { paid, owed } = ledger({ ...t, r: 1 }, t.cur);
  const part = (title, map) => [h('h3', null, title), h('ul.rows', null, Object.entries(map).filter(([, v]) => v).map(([m, v]) =>
    h('li', null, h('div.row', null, avatar(g.members[m]), h('span.grow', null, You(g, m)), money(v, t.cur)))))];
  sheet('Details', (close) => h('div.detail.done', null,
    h('div.pair-head', null, t.k === 'p' ? tile('money', 'pay', 'lg') : tile(cat(t.cat).icon, t.cat, 'lg'),
      h('p.name', null, t.k === 'p' ? 'Payment' : t.t), money(t.a, t.cur, 'sum'), h('small', null, dayText(t.d).full)),
    part('Paid', paid), part(t.k === 'p' ? 'Received' : 'Share', owed),
    h('button.wide.undo', { type: 'button', onclick: () => { close(); evenSheet(gid, e.id); } }, icon('check-circle'), `Even on ${dayText(e.d).full}`)));
}

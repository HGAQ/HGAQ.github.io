import {
  CURRENCIES, TYPES, groupType, cat, formatMoney, members, balances, simplifyDebts, txNet, liveTx, ledger, newId, unpackGroup,
} from './core.js?v=4';
import { h, icon, iconBtn, tile, avatar, money, toast, sheet, select, copyText, dayText, say, assignColors } from './ui.js?v=4';
import * as store from './store.js?v=4';
import { expenseForm, paymentForm, restoreTx } from './form.js?v=4';

const root = document.getElementById('app');
const go = (hash, replace) => {
  if (replace) { history.replaceState(null, '', hash); render(); } else location.hash = hash;
};
const nameOf = (g, id) => g.members[id]?.name || '?';
const whoOf = (g, id) => (id === store.getMe(g.id) ? '你' : nameOf(g, id));
const typeTile = (g, cls) => tile(groupType(g).icon, `g-${groupType(g).id}`, cls);

function render() {
  const [page, id] = location.hash.replace(/^#\/?/, '').split('/');
  if (page === 'import') return importLink(id);
  if (page === 'join') return joinLink(id);
  const g = page === 'g' ? store.getGroup(id) : null;
  if (page === 'g' && !g) return go('#/', true);
  if (g) { assignColors(g); store.watch(g.id); } else store.unwatch();
  document.title = g ? g.meta.name : 'AA 账本';
  root.replaceChildren(store.storageBroken() ? h('p.banner', { role: 'alert' }, '数据存不下来，请关闭无痕模式') : '', g ? groupPage(g) : homePage());
  return undefined;
}

// ---------- 首页 ----------

function homePage() {
  const gs = store.allGroups();
  if (!gs.length) {
    return h('main.blank', null, h('img', { src: 'icon.svg', alt: '', width: 88, height: 88 }), h('h1', null, 'AA 账本'),
      h('button.primary', { type: 'button', onclick: newGroup }, icon('plus'), '新建群组'));
  }
  const tot = {};
  for (const g of gs) {
    const me = store.getMe(g.id);
    if (me) tot[g.meta.cur] = (tot[g.meta.cur] || 0) + balances(g)[me];
  }
  const sums = Object.entries(tot).filter(([, v]) => v);
  return h('main', null,
    h('header.bar', null, h('h1', null, 'AA 账本'), iconBtn('plus', '新建群组', newGroup)),
    h('p.total', null, sums.length ? sums.map(([c, v]) => h('span', { class: tone(v) }, owe(v), ' ', money(Math.abs(v), c))) : '都结清了'),
    h('ul.rows.groups', null, gs.map((g) => {
      const me = store.getMe(g.id);
      const v = me ? balances(g)[me] : 0;
      return h('li', null, h('a.row', { href: `#/g/${g.id}` }, typeTile(g, 'lg'), h('span.grow.name', null, g.meta.name),
        v ? h('span.amt', { class: tone(v) }, h('small', null, owe(v)), money(Math.abs(v), g.meta.cur)) : h('span.muted', null, icon('check'))));
    })));
}

const tone = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted');
const owe = (v) => (v > 0 ? '应收' : '应付');
const splitNames = (s) => [...new Set(s.split(/[,，、;；\n]+/).map((x) => x.trim().slice(0, 40)).filter(Boolean))];

function newGroup() {
  let type = 'trip';
  const name = h('input', { placeholder: '群组名称', maxLength: 60, autocomplete: 'off', 'aria-label': '群组名称', autofocus: true });
  const mine = h('input', { value: store.myName(), placeholder: '你的名字', maxLength: 40, autocomplete: 'off', 'aria-label': '你的名字' });
  const rest = h('input', { placeholder: '其他人，用逗号隔开', autocomplete: 'off', 'aria-label': '其他人' });
  const code = select(CURRENCIES.map((c) => [c.code, `${c.code} ${c.name}`]), 'USD', null, { 'aria-label': '币种' });
  const done = sheet('新建群组', () => h('form.fields', {
    id: 'grp', noValidate: true, onsubmit: (e) => {
      e.preventDefault();
      const me = mine.value.trim();
      if (!name.value.trim()) { toast('起个群组名称'); name.focus(); return; }
      if (!me) { toast('写上你的名字'); mine.focus(); return; }
      const now = Date.now();
      const id = newId('g', 24);
      const people = [me, ...splitNames(rest.value).filter((n) => n !== me)].map((n, i) => ({ id: newId('m', 8), name: n, c: now + i, u: now }));
      store.setMyName(me);
      store.addGroup({ id, meta: { name: name.value.trim(), cur: code.value, type, c: now, u: now }, members: Object.fromEntries(people.map((p) => [p.id, p])), tx: {} }, people[0].id);
      if (store.cloudReady) store.enableCloud(id); // 直接存到云端；没网时先存本机，联网后补传
      done();
      go(`#/g/${id}`);
    },
  },
  h('div.types', { role: 'radiogroup', 'aria-label': '类型' }, TYPES.map((t) => h('label', null,
    h('input', { type: 'radio', name: 'type', checked: t.id === type, onchange: () => { type = t.id; } }), h('span', null, icon(t.icon), t.name)))),
  h('label.with-icon', null, icon('pencil-simple'), name),
  h('label.with-icon', null, icon('user-check'), mine),
  h('label.with-icon', null, icon('users-three'), rest),
  h('label.with-icon', null, icon('money'), code)), { actions: () => h('button.save', { type: 'submit', form: 'grp' }, '完成') });
}

// ---------- 群组 ----------

function groupPage(g) {
  const me = store.getMe(g.id);
  const net = balances(g);
  const debts = simplifyDebts(net);
  const alone = members(g).length < 2;
  const add = () => (alone ? addPeople(g.id, () => expenseForm(g.id)) : expenseForm(g.id));
  const mine = debts.filter((d) => d.from === me || d.to === me);
  const bills = liveTx(g).sort((a, b) => (a.d !== b.d ? (a.d < b.d ? 1 : -1) : b.c - a.c));
  return h('main.group', null,
    h('header.bar', null, h('a.icon-btn', { href: '#/', 'aria-label': '返回' }, icon('caret-left')), h('span.grow'),
      cloudBtn(g.id), iconBtn('share-network', '分享', () => share(g.id)), iconBtn('gear-six', '设置', () => settings(g.id))),
    h('div.head', null, typeTile(g, 'xl'), h('div.grow', null, h('h1', null, g.meta.name),
      !me ? null : mine.length ? mine.slice(0, 3).map((d) => h('p', { class: d.to === me ? 'pos' : 'neg' },
        `${d.to === me ? say(nameOf(g, d.from), '欠你') : say('你欠', nameOf(g, d.to))} `, money(d.a, g.meta.cur)))
        : h('p.muted', null, bills.length ? '你已结清' : `${members(g).length} 人`))),
    me ? h('div.actions', null,
      h('button', { type: 'button', onclick: () => settle(g.id) }, icon('hand-coins'), '结算'),
      h('button', { type: 'button', onclick: () => addPeople(g.id) }, icon('user-plus'), '加人'),
      h('button', { type: 'button', onclick: () => activity(g.id) }, icon('clock-counter-clockwise'), '动态')) : whoPicker(g),
    bills.length ? billList(g, bills, me) : h('div.blank.small', null, icon('receipt'), h('p.muted', null, '还没有账单')),
    me ? h('div.fab-wrap', null, h('button.fab', { type: 'button', onclick: add }, icon('plus'), '记一笔')) : null);
}

function billList(g, bills, me) {
  const out = [];
  let month = '';
  let ul;
  for (const t of bills) {
    const { ym } = dayText(t.d);
    if (ym !== month) { month = ym; ul = h('ul.rows'); out.push(h('h2.month', null, ym), ul); }
    ul.append(h('li', null, billRow(g, t, me)));
  }
  return h('section.bills', null, out);
}

function billRow(g, t, me) {
  const base = g.meta.cur;
  const day = dayText(t.d);
  const when = h('span.day', null, day.m, h('b', null, day.d));
  if (t.k === 'p') {
    return h('button.row', { type: 'button', onclick: () => paymentForm(g.id, { txId: t.id }) }, when, tile('money', 'pay'),
      h('span.grow.slim', null, say(whoOf(g, t.from), '付给', whoOf(g, t.to))), money(ledger(t, base).total, base, 'muted'));
  }
  const payers = Object.keys(t.pay).filter((k) => t.pay[k]);
  const v = me ? txNet(t, base)[me] : undefined;
  return h('button.row', { type: 'button', onclick: () => expenseForm(g.id, t.id) }, when, tile(cat(t.cat).icon, t.cat),
    h('span.grow', null, h('span.name', null, t.t),
      h('small.muted', null, payers.length > 1 ? `${payers.length} 人付了 ` : `${say(whoOf(g, payers[0]), '付了')} `, formatMoney(t.a, t.cur))),
    v ? h('span.amt', { class: tone(v) }, h('small', null, v > 0 ? '借出' : '欠'), money(Math.abs(v), base)) : me ? h('small.muted', null, v === 0 ? '两清' : '未参与') : null);
}

function cloudBtn(id) {
  if (!store.cloudReady) return null;
  const s = store.isCloud(id) ? store.syncStatus(id) : 'local';
  const [name, label] = { ok: ['cloud-check', '已同步'], busy: ['cloud-arrow-up', '正在同步'], off: ['cloud-slash', '没连上，稍后自动重试'], local: ['cloud-slash', '还没同步，点一下上传'] }[s];
  return iconBtn(name, label, async () => {
    if (s === 'ok' || s === 'busy') return toast(label);
    return toast((await store.enableCloud(id)) ? '已同步' : '没连上，稍后自动重试');
  }, { class: `cloud ${s}` });
}

/** 手机上直接调出系统分享，电脑上复制链接。 */
async function share(id) {
  if (!store.isCloud(id) || store.syncStatus(id) !== 'ok') await store.enableCloud(id);
  if (store.syncStatus(id) !== 'ok') { toast('没连上网，稍后再分享'); return; }
  const url = `${location.origin}${location.pathname}#/join/${id}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: store.getGroup(id).meta.name, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  toast((await copyText(url)) ? '链接已复制' : url);
}

// ---------- 成员 ----------

function whoPicker(g) {
  return h('section.who', null, h('h2', null, '你是谁？'), h('div', null,
    members(g).map((m) => h('button', { type: 'button', onclick: () => { store.setMyName(m.name); store.setMe(g.id, m.id); } }, avatar(m, 'xl'), m.name)),
    h('button', { type: 'button', onclick: () => addPeople(g.id, null, true) }, h('span.avatar.xl.new', null, icon('plus')), '加上我')));
}

/** next：加完接着做的事。asMe：加的就是自己。 */
function addPeople(id, next, asMe) {
  const inp = h('input', { value: asMe ? store.myName() : '', placeholder: asMe ? '你的名字' : '名字，用逗号隔开', autocomplete: 'off', 'aria-label': '名字', autofocus: true });
  const done = sheet(asMe ? '加入' : '加人', () => h('form.fields', {
    id: 'ppl', noValidate: true, onsubmit: (e) => {
      e.preventDefault();
      const names = asMe ? [inp.value.trim()].filter(Boolean) : splitNames(inp.value);
      const all = Object.values(store.getGroup(id).members);
      const dup = names.find((n) => all.some((m) => m.name === n && !m.del));
      if (!names.length || dup) { toast(dup ? `已经有 ${dup} 了` : '写个名字'); inp.focus(); return; }
      let first;
      for (const [i, n] of names.entries()) {
        // 和以前移除的人同名就恢复那个人，旧账不会断
        const gone = all.find((m) => m.name === n);
        const m = gone ? { id: gone.id, name: n, c: gone.c } : { id: newId('m', 8), name: n, c: Date.now() + i };
        store.commit(id, (x) => x.member(m));
        first ||= m.id;
      }
      if (asMe) { store.setMyName(names[0]); store.setMe(id, first); }
      done();
      next?.();
    },
  }, h('label.with-icon', null, icon('user-plus'), inp),
  asMe ? null : h('button.wide', { type: 'button', onclick: () => { done(); share(id); } }, icon('share-network'), '发链接邀请')),
  { actions: () => h('button.save', { type: 'submit', form: 'ppl' }, '完成') });
}

function settings(id) {
  sheet('设置', (close) => {
    const box = h('div.fields');
    const draw = () => {
      const g = store.getGroup(id);
      const me = store.getMe(id);
      const net = balances(g);
      const rename = (value, ok) => (e) => { const v = e.target.value.trim(); if (v && v !== value) ok(v); draw(); };
      box.replaceChildren(
        h('label.with-icon', null, icon(groupType(g).icon), h('input', { value: g.meta.name, maxLength: 60, 'aria-label': '群组名称', onchange: rename(g.meta.name, (v) => store.commit(id, (x) => x.meta({ name: v }))) })),
        h('div.types', { role: 'radiogroup', 'aria-label': '类型' }, TYPES.map((t) => h('label', null,
          h('input', { type: 'radio', name: 'type', checked: t.id === groupType(g).id, onchange: () => { store.commit(id, (x) => x.meta({ type: t.id })); draw(); } }), h('span', null, icon(t.icon), t.name)))),
        h('ul.rows', null, members(g).map((m) => h('li', null, h('div.row', null, avatar(m),
          h('input.grow', { value: m.name, maxLength: 40, 'aria-label': `${m.name}的名字`, onchange: rename(m.name, (v) => (members(g).some((o) => o.name === v) ? toast(`已经有 ${v} 了`) : store.commit(id, (x) => x.member({ ...m, name: v })))) }),
          m.id === me ? h('span.tag', null, '你') : iconBtn('user-check', `我是 ${m.name}`, () => { store.setMe(id, m.id); draw(); }),
          iconBtn('trash', `移除 ${m.name}`, () => {
            if (net[m.id]) { toast(`${m.name} 还没结清`); return; }
            store.commit(id, (x) => x.member({ ...m, del: 1 }));
            draw();
            toast('已移除', { label: '撤销', run: () => { store.commit(id, (x) => x.member({ id: m.id, name: m.name, c: m.c })); draw(); } });
          }))))),
        h('button.wide.neg', {
          type: 'button', onclick: (e) => {
            const b = e.currentTarget;
            if (!b.dataset.sure) { b.dataset.sure = 1; b.lastChild.data = store.isCloud(id) ? '再点一次退出' : '没有同步过，退出就没了，再点一次'; return; }
            close(); go('#/'); store.removeLocal(id);
          },
        }, icon('sign-out'), '退出群组'));
    };
    draw();
    return box;
  });
}

// ---------- 结算、动态 ----------

function settle(id) {
  const g = store.getGroup(id);
  const base = g.meta.cur;
  const net = balances(g);
  const debts = simplifyDebts(net);
  if (members(g).length < 2) { addPeople(id); return; }
  sheet('结算', (close) => (!debts.length
    ? h('div.blank.small', null, h('span.pos', null, icon('check-circle')), h('p', null, '都结清了'), h('button.wide', { type: 'button', onclick: () => { close(); paymentForm(id); } }, icon('money'), '记还款'))
    : h('div', null,
      h('ul.rows', null, debts.map((d) => h('li', null, h('button.row', { type: 'button', onclick: () => { close(); paymentForm(id, d); } },
        h('span.pair', null, avatar(g.members[d.from]), icon('arrow-right'), avatar(g.members[d.to])),
        h('span.grow', null, say(whoOf(g, d.from), '付给', whoOf(g, d.to))), money(d.a, base, 'strong'), h('span.muted', null, icon('caret-right')))))),
      h('ul.rows.net', null, Object.values(g.members).filter((m) => !m.del || net[m.id]).sort((a, b) => net[b.id] - net[a.id]).map((m) => h('li', null, h('div.row', null,
        avatar(m), h('span.grow', null, whoOf(g, m.id)), net[m.id] ? h('span.amt', { class: tone(net[m.id]) }, h('small', null, owe(net[m.id])), money(Math.abs(net[m.id]), base)) : h('span.muted', null, icon('check')))))))));
}

function activity(id) {
  sheet('动态', (close) => {
    const g = store.getGroup(id);
    const ev = [];
    for (const t of Object.values(g.tx)) {
      const what = t.k === 'p' ? say(whoOf(g, t.from), '付给', whoOf(g, t.to)) : t.t;
      const e = (at, by, verb, undo) => ev.push({ at, text: say(by ? whoOf(g, by) : '有人', verb, what), t, undo });
      e(t.c, t.cb, t.k === 'p' ? '记下' : '记了');
      if (t.del) e(t.u, t.ub, '删了', true); else if (t.ub && t.u > t.c + 1000) e(t.u, t.ub, '改了');
    }
    ev.sort((a, b) => b.at - a.at);
    if (!ev.length) return h('div.blank.small', null, icon('clock-counter-clockwise'), h('p.muted', null, '还没有动态'));
    return h('ul.rows', null, ev.slice(0, 100).map((e) => {
      const d = new Date(e.at);
      return h('li', null, h('div.row', null, e.t.k === 'p' ? tile('money', 'pay') : tile(cat(e.t.cat).icon, e.t.cat),
        h('span.grow', null, h('span', null, e.text), h('small.muted', null, `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)),
        e.undo ? iconBtn('arrow-u-up-left', '恢复', () => { close(); restoreTx(id, e.t.id); toast('已恢复'); }) : null));
    }));
  });
}

// ---------- 打开链接 ----------

let busy = '';
const loading = () => root.replaceChildren(h('main.blank', null, h('span.spin', { role: 'status', 'aria-label': '正在打开' })));

async function joinLink(id) {
  if (busy === id) return;
  busy = id;
  loading();
  const r = await store.joinCloud(id);
  busy = '';
  if (r === 'ok') { go(`#/g/${id}`, true); return; }
  go('#/', true);
  toast(r === 'offline' ? '没连上网，再打开一次链接' : '找不到这个群组');
}

async function importLink(data) {
  if (busy === data) return;
  busy = data;
  loading();
  const g = await unpackGroup(data || '');
  busy = '';
  if (!g) { go('#/', true); toast('链接不完整'); return; }
  history.replaceState(null, '', `#/g/${g.id}`);
  store.absorb(g);
}

// ---------- 启动 ----------

store.load();
store.onChange(render);
addEventListener('hashchange', () => {
  const [page, id] = location.hash.replace(/^#\/?/, '').split('/');
  if (page === 'g' && store.getGroup(id)) store.markSeen(id);
  render();
  scrollTo(0, 0);
});
render();
store.refreshAll();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

import {
  CURRENCIES, TYPES, groupType, cat, formatMoney, members, balances, directDebts, myTotals, txNet, liveTx, ledger, newId, unpackGroup,
  settledBy, evens, findEvens,
} from './core.js?v=11';
import { h, icon, iconBtn, tile, avatar, money, toast, sheet, select, copyText, dayText, assignColors } from './ui.js?v=11';
import * as store from './store.js?v=11';
import { expenseForm, paymentForm, restoreTx } from './form.js?v=11';
import { owePage } from './owe.js?v=11';
import { importSplitwise, importShared } from './import.js?v=11';
import { settleSheet, evenSheet, billSheet, evenText } from './settle.js?v=11';
import { isApp, canInstall, install, installBar, onInstallChange, moveIn } from './install.js?v=11';
import { account, onSignedOut, sync as syncAccount } from './account.js?v=11';
import { accountSheet } from './login.js?v=11';

const root = document.getElementById('app');
const go = (hash, replace) => {
  if (replace) { history.replaceState(null, '', hash); render(); } else location.hash = hash;
};
const nameOf = (g, id) => g.members[id]?.name || '?';
const isMe = (g, id) => id === store.getMe(g.id);
const You = (g, id) => (isMe(g, id) ? 'You' : nameOf(g, id)); // 句首
const you = (g, id) => (isMe(g, id) ? 'you' : nameOf(g, id)); // 句中
const typeTile = (g, cls) => tile(groupType(g).icon, `g-${groupType(g).id}`, cls);

/** 地址拆成 [页面, 群组编号, 子页]。聊天软件有时会在链接后面粘上标点或参数，编号只取认得的部分。 */
function route() {
  const [page, id = '', tab = ''] = location.hash.replace(/^#\/?/, '').split('/');
  return page === 'import' || page === 'all' ? [page, id] : [page, id.match(/^g[0-9a-z]+/)?.[0] || '', tab.match(/^[a-z]*/)[0]];
}

function render() {
  const [page, id, tab] = route();
  if (page === 'import') return importLink(id);
  if (page === 'join') return joinLink(id);
  // 直接把地址栏里的链接发给别人时，对方还没有这个群组，也当作加入
  if (page === 'g' && !store.getGroup(id) && store.cloudReady && !store.hasLeft(id)) return joinLink(id, tab);
  if (page === 'shared') return sharedFile();
  if (page === 'all' && isApp) return openAll(id);
  const g = page === 'g' ? store.getGroup(id) : null;
  if (page === 'g' && !g) return go('#/', true);
  // 某笔还款之后大家正好两清：认成平账。开着面板时先不动，免得和正在改的内容打架
  if (g && !document.querySelector('dialog[open]')) {
    const found = findEvens(g);
    if (found.length) return store.commit(g.id, (x) => found.forEach(x.auto));
  }
  if (g) { assignColors(g); store.watch(g.id); } else store.unwatch();
  document.title = g ? g.meta.name : 'Split';
  root.replaceChildren(store.storageBroken() ? h('p.banner', { role: 'alert' }, 'Nothing can be saved here. Turn off private browsing.') : '', installBar() || '', !g ? homePage() : tab === 'owe' ? owePage(g, render) : groupPage(g));
  return undefined;
}

// ---------- 首页 ----------

function homePage() {
  const gs = store.allGroups();
  if (!gs.length) {
    return h('main.blank', null, h('img', { src: 'icon.svg', alt: '', width: 88, height: 88 }), h('h1', null, 'Split'),
      h('button.primary', { type: 'button', onclick: newGroup }, icon('plus'), 'New group'),
      store.cloudReady ? h('button.textual', { type: 'button', onclick: openAccount }, icon('user-circle'), account() ? account().user : 'Sign in') : null,
      h('button.textual', { type: 'button', onclick: fromSplitwise }, icon('download-simple'), 'Import from Splitwise'));
  }
  const tot = {};
  for (const g of gs) {
    const me = store.getMe(g.id);
    if (me) tot[g.meta.cur] = (tot[g.meta.cur] || 0) + balances(g)[me];
  }
  const sums = Object.entries(tot).filter(([, v]) => v);
  return h('main', null,
    h('header.bar', null, h('h1', null, 'Split'),
      store.cloudReady ? iconBtn('user-circle', 'Account', openAccount, { class: account() ? 'in' : '' }) : null, iconBtn('plus', 'New group', newGroup)),
    h('p.total', null, sums.length ? sums.map(([c, v]) => h('span', { class: tone(v) }, owe(v), ' ', money(Math.abs(v), c))) : 'All settled up'),
    h('ul.rows.groups', null, gs.map((g) => {
      const me = store.getMe(g.id);
      const v = me ? balances(g)[me] : 0;
      return h('li', null, h('a.row', { href: `#/g/${g.id}` }, typeTile(g, 'lg'), h('span.grow.name', null, g.meta.name),
        v ? h('span.amt', { class: tone(v) }, h('small', null, owe(v)), money(Math.abs(v), g.meta.cur)) : h('span.muted', null, icon('check'))));
    })),
    h('div.tips', null,
      store.cloudReady && !account() ? h('div.row', null, tile('user-circle', 'tip', 'lg'), h('span.grow', null, h('span.name', null, 'Save your groups'), h('small.muted', null, 'Get them back on any phone')),
        h('button.small-btn', { type: 'button', onclick: () => accountSheet(render, true) }, 'Sign up')) : null,
      canInstall() && store.barHidden() ? h('div.row', null, h('img', { src: 'icon.svg', alt: '', width: 48, height: 48 }), h('span.grow.name', null, 'Split app'),
        h('button.small-btn', { type: 'button', onclick: install }, 'Install')) : null));
}

const tone = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted');
const owe = (v) => (v > 0 ? 'you are owed' : 'you owe');
const splitNames = (s) => [...new Set(s.split(/[,，、;；\n]+/).map((x) => x.trim().slice(0, 40)).filter(Boolean))];

const openAccount = () => accountSheet(render);
const fromSplitwise = () => importSplitwise((id) => go(`#/g/${id}`));

function newGroup() {
  let type = 'trip';
  const name = h('input', { placeholder: 'Group name', maxLength: 60, autocomplete: 'off', 'aria-label': 'Group name', autofocus: true });
  const mine = h('input', { value: store.myName(), placeholder: 'Your name', maxLength: 40, autocomplete: 'off', 'aria-label': 'Your name' });
  const rest = h('input', { placeholder: 'Others: Ann, Bob', autocomplete: 'off', 'aria-label': 'Others' });
  const code = select(CURRENCIES.map((c) => [c.code, `${c.code} ${c.name}`]), 'USD', null, { 'aria-label': 'Currency' });
  const done = sheet('New group', () => h('form.fields', {
    id: 'grp', noValidate: true, onsubmit: (e) => {
      e.preventDefault();
      const me = mine.value.trim();
      if (!name.value.trim()) { toast('Name the group'); name.focus(); return; }
      if (!me) { toast('Enter your name'); mine.focus(); return; }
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
  h('div.types', { role: 'radiogroup', 'aria-label': 'Type' }, TYPES.map((t) => h('label', null,
    h('input', { type: 'radio', name: 'type', checked: t.id === type, onchange: () => { type = t.id; } }), h('span', null, icon(t.icon), t.name)))),
  h('label.with-icon', null, icon('pencil-simple'), name),
  h('label.with-icon', null, icon('user-check'), mine),
  h('label.with-icon', null, icon('users-three'), rest),
  h('label.with-icon', null, icon('money'), code),
  h('button.textual', { type: 'button', onclick: () => { done(); fromSplitwise(); } }, icon('download-simple'), 'Import from Splitwise')), { actions: () => h('button.save', { type: 'submit', form: 'grp' }, 'Create') });
}

// ---------- 群组 ----------

function groupPage(g) {
  const me = store.getMe(g.id);
  const edges = directDebts(g);
  const alone = members(g).length < 2;
  const add = () => (alone ? addPeople(g.id, () => expenseForm(g.id)) : expenseForm(g.id));
  const bills = liveTx(g).sort((a, b) => (a.d !== b.d ? (a.d < b.d ? 1 : -1) : b.c - a.c));
  return h('main.group', null,
    h('header.bar', null, h('a.icon-btn', { href: '#/', 'aria-label': 'Back' }, icon('caret-left')), h('span.grow'),
      cloudBtn(g.id), iconBtn('share-network', 'Share', () => share(g.id)), iconBtn('gear-six', 'Settings', () => settings(g.id))),
    h('div.head', null, typeTile(g, 'xl'), h('div.grow', null, h('h1', null, g.meta.name),
      h('p.muted', null, alone ? 'Just you' : `${members(g).length} people`))),
    me && bills.length ? totals(g, me, edges) : null,
    me ? h('div.actions', null,
      h('button', { type: 'button', onclick: () => go(`#/g/${g.id}/owe`) }, icon('graph'), 'Who owes who'),
      h('button', { type: 'button', onclick: () => addPeople(g.id) }, icon('user-plus'), 'Add people'),
      h('button', { type: 'button', onclick: () => activity(g.id) }, icon('clock-counter-clockwise'), 'Activity')) : whoPicker(g),
    bills.length ? billList(g, bills, me) : h('div.blank.small', null, icon('receipt'), h('p.muted', null, 'No expenses yet')),
    me ? h('div.fab-wrap', null, h('button.fab', { type: 'button', onclick: add }, icon('plus'), 'Add expense')) : null);
}

/** 三个数：别人欠我、我欠别人、抵消后。点开是关系图。 */
function totals(g, me, edges) {
  const { owed, owe: owing } = myTotals(g, me, edges);
  const v = owed - owing;
  const cur = g.meta.cur;
  const settle = edges.length ? h('button.settle', { type: 'button', onclick: () => settleSheet(g.id) }, icon('check-circle'), 'Settle up') : null;
  if (!owed && !owing) return h('div.totals-box', null, h('a.totals.even', { href: `#/g/${g.id}/owe` }, h('span.pos', null, icon('check-circle')), 'You are settled up'), settle);
  return h('div.totals-box', null, h('a.totals', { href: `#/g/${g.id}/owe` },
    h('span', { class: owed ? 'pos' : 'muted' }, h('small', null, icon('arrow-down-left'), 'Owed to you'), money(owed, cur)),
    h('span', { class: owing ? 'neg' : 'muted' }, h('small', null, icon('arrow-up-right'), 'You owe'), money(owing, cur)),
    h('span', { class: tone(v) }, h('small', null, icon('equals'), v >= 0 ? 'You get' : 'You pay'), money(Math.abs(v), cur))), settle);
}

/** 没结清的在最上面；每次平账自成一段，后面跟着它结清的账。 */
function billList(g, bills, me) {
  const by = settledBy(g);
  const months = (items) => {
    const out = [];
    let month = '';
    let ul;
    for (const [d, el] of items) {
      const { ym } = dayText(d);
      if (ym !== month) { month = ym; ul = h('ul.rows'); out.push(h('h2.month', null, ym), ul); }
      ul.append(h('li', null, el));
    }
    return out;
  };
  return h('section.bills', null,
    months(bills.filter((t) => !by.has(t.id)).map((t) => [t.d, billRow(g, t, me)])),
    evens(g).map((e) => {
      const list = bills.filter((t) => by.get(t.id) === e);
      const fold = store.isFolded(e.id);
      return h('div.settled', null, months([[e.d, evenRow(g, e, list.length, fold)], ...(fold ? [] : list.map((t) => [t.d, billRow(g, t, me, true)]))]));
    }));
}

function evenRow(g, e, n, fold) {
  const day = dayText(e.d);
  return h('div.even-row', null,
    h('button.row', { type: 'button', onclick: () => evenSheet(g.id, e.id) }, h('span.day', null, day.m, h('b', null, day.d)),
      h('span.even-mark', null, icon('check-circle')), h('span.grow', null, h('span.name', null, 'Even'), h('small.muted', null, evenText(g, e)))),
    h('button.fold', { type: 'button', 'aria-expanded': String(!fold), 'aria-label': `${n} settled bills`, onclick: () => store.setFolded(e.id, !fold) }, String(n), icon('caret-down')));
}

function billRow(g, t, me, done) {
  const base = g.meta.cur;
  const day = dayText(t.d);
  const when = h('span.day', null, day.m, h('b', null, day.d));
  if (t.k === 'p') {
    return h('button.row', { class: done ? 'done' : '', type: 'button', onclick: () => (done ? billSheet(g.id, t.id) : paymentForm(g.id, { txId: t.id })) }, when, tile('money', 'pay'),
      h('span.grow.slim.name', null, `${You(g, t.from)} paid ${you(g, t.to)}`), money(ledger(t, base).total, base, 'muted'));
  }
  const payers = Object.keys(t.pay).filter((k) => t.pay[k]);
  const v = me ? txNet(t, base)[me] : undefined;
  return h('button.row', { class: done ? 'done' : '', type: 'button', onclick: () => (done ? billSheet(g.id, t.id) : expenseForm(g.id, t.id)) }, when, tile(cat(t.cat).icon, t.cat),
    h('span.grow', null, h('span.name', null, t.t),
      h('small.muted', null, payers.length > 1 ? `${payers.length} people paid ` : `${You(g, payers[0])} paid `, formatMoney(t.a, t.cur))),
    v ? h('span.amt', { class: tone(v) }, h('small', null, v > 0 ? 'you lent' : 'you borrowed'), money(Math.abs(v), base)) : me ? h('small.muted', null, v === 0 ? 'even' : 'not involved') : null);
}

function cloudBtn(id) {
  if (!store.cloudReady) return null;
  const s = store.isCloud(id) ? store.syncStatus(id) : 'local';
  const [name, label] = { ok: ['cloud-check', 'Synced'], busy: ['cloud-arrow-up', 'Syncing'], off: ['cloud-slash', 'Offline. Will retry.'], local: ['cloud-slash', 'Not synced. Tap to upload.'] }[s];
  return iconBtn(name, label, async () => {
    if (s === 'ok' || s === 'busy') return toast(label);
    return toast((await store.enableCloud(id)) ? 'Synced' : 'Offline. Will retry.');
  }, { class: `cloud ${s}` });
}

/** 手机上直接调出系统分享，电脑上复制链接。 */
async function share(id) {
  if (!store.isCloud(id) || store.syncStatus(id) !== 'ok') await store.enableCloud(id);
  if (store.syncStatus(id) !== 'ok') { toast("You're offline. Share it later."); return; }
  const url = `${location.origin}${location.pathname}#/join/${id}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: store.getGroup(id).meta.name, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  toast((await copyText(url)) ? 'Link copied' : url);
}

// ---------- 成员 ----------

function whoPicker(g) {
  return h('section.who', null, h('h2', null, 'Who are you?'), h('div', null,
    members(g).map((m) => h('button', { type: 'button', onclick: () => { store.setMyName(m.name); store.setMe(g.id, m.id); } }, avatar(m, 'xl'), m.name)),
    h('button', { type: 'button', onclick: () => addPeople(g.id, null, true) }, h('span.avatar.xl.new', null, icon('plus')), 'Add me')));
}

/** next：加完接着做的事。asMe：加的就是自己。 */
function addPeople(id, next, asMe) {
  const inp = h('input', { value: asMe ? store.myName() : '', placeholder: asMe ? 'Your name' : 'Ann, Bob', autocomplete: 'off', 'aria-label': 'Names', autofocus: true });
  const done = sheet(asMe ? 'Join' : 'Add people', () => h('form.fields', {
    id: 'ppl', noValidate: true, onsubmit: (e) => {
      e.preventDefault();
      const names = asMe ? [inp.value.trim()].filter(Boolean) : splitNames(inp.value);
      const all = Object.values(store.getGroup(id).members);
      const dup = names.find((n) => all.some((m) => m.name === n && !m.del));
      if (!names.length || dup) { toast(dup ? `${dup} is already here` : 'Enter a name'); inp.focus(); return; }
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
  asMe ? null : h('button.wide', { type: 'button', onclick: () => { done(); share(id); } }, icon('share-network'), 'Send invite link')),
  { actions: () => h('button.save', { type: 'submit', form: 'ppl' }, asMe ? 'Join' : 'Add') });
}

function settings(id) {
  sheet('Settings', (close) => {
    const box = h('div.fields');
    const draw = () => {
      const g = store.getGroup(id);
      const me = store.getMe(id);
      const net = balances(g);
      const rename = (value, ok) => (e) => { const v = e.target.value.trim(); if (v && v !== value) ok(v); draw(); };
      box.replaceChildren(
        h('label.with-icon', null, icon(groupType(g).icon), h('input', { value: g.meta.name, maxLength: 60, 'aria-label': 'Group name', onchange: rename(g.meta.name, (v) => store.commit(id, (x) => x.meta({ name: v }))) })),
        h('div.types', { role: 'radiogroup', 'aria-label': 'Type' }, TYPES.map((t) => h('label', null,
          h('input', { type: 'radio', name: 'type', checked: t.id === groupType(g).id, onchange: () => { store.commit(id, (x) => x.meta({ type: t.id })); draw(); } }), h('span', null, icon(t.icon), t.name)))),
        h('ul.rows', null, members(g).map((m) => h('li', null, h('div.row', null, avatar(m),
          h('input.grow', { value: m.name, maxLength: 40, 'aria-label': `Name of ${m.name}`, onchange: rename(m.name, (v) => (members(g).some((o) => o.name === v) ? toast(`${v} is already here`) : store.commit(id, (x) => x.member({ ...m, name: v })))) }),
          m.id === me ? h('span.tag', null, 'You') : iconBtn('user-check', `I am ${m.name}`, () => { store.setMe(id, m.id); draw(); }),
          iconBtn('trash', `Remove ${m.name}`, () => {
            if (net[m.id]) { toast(`${m.name} isn't settled up yet`); return; }
            store.commit(id, (x) => x.member({ ...m, del: 1 }));
            draw();
            toast('Removed', { label: 'Undo', run: () => { store.commit(id, (x) => x.member({ id: m.id, name: m.name, c: m.c })); draw(); } });
          }))))),
        h('button.wide.neg', {
          type: 'button', onclick: (e) => {
            const b = e.currentTarget;
            if (!b.dataset.sure) { b.dataset.sure = 1; b.lastChild.data = store.isCloud(id) ? 'Tap again to leave' : 'Not synced, will be lost. Tap again.'; return; }
            close(); go('#/'); store.removeLocal(id);
          },
        }, icon('sign-out'), 'Leave group'));
    };
    draw();
    return box;
  });
}

// ---------- 动态 ----------

function activity(id) {
  sheet('Activity', (close) => {
    const g = store.getGroup(id);
    const ev = [];
    for (const t of Object.values(g.tx)) {
      if (t.k === 's') { // 平账
        ev.push({ at: t.c, text: t.cb ? `${You(g, t.cb)} settled up` : `Even on ${dayText(t.d).full}`, t });
        if (t.del) ev.push({ at: t.u, text: `${t.ub ? You(g, t.ub) : 'Someone'} undid settling up`, t, undo: true });
        continue;
      }
      const what = t.k === 'p' ? `a ${formatMoney(t.a, t.cur)} payment` : t.t;
      const e = (at, by, verb, undo) => ev.push({ at, text: by ? `${You(g, by)} ${verb} ${what}` : `Imported ${what}`, t, undo });
      e(t.c, t.cb, 'added');
      if (t.del) e(t.u, t.ub, 'deleted', true); else if (t.ub && t.u > t.c + 1000) e(t.u, t.ub, 'edited');
    }
    ev.sort((a, b) => b.at - a.at);
    if (!ev.length) return h('div.blank.small', null, icon('clock-counter-clockwise'), h('p.muted', null, 'No activity yet'));
    return h('ul.rows', null, ev.slice(0, 100).map((e) => {
      const d = new Date(e.at);
      return h('li', null, h('div.row', null, e.t.k === 's' ? tile('check-circle', 'pay') : e.t.k === 'p' ? tile('money', 'pay') : tile(cat(e.t.cat).icon, e.t.cat),
        h('span.grow', null, h('span', null, e.text), h('small.muted', null, d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))),
        e.undo ? iconBtn('arrow-u-up-left', 'Restore', () => { close(); restoreTx(id, e.t.id); toast('Restored'); }) : null));
    }));
  });
}

// ---------- 打开链接 ----------

let busy = '';
const loading = () => root.replaceChildren(h('main.blank', null, h('span.spin', { role: 'status', 'aria-label': 'Opening' })));

async function joinLink(id, tab) {
  if (busy === id) return;
  busy = id;
  loading();
  const r = await store.joinCloud(id);
  busy = '';
  if (r === 'ok') { go(`#/g/${id}${tab && store.getMe(id) ? `/${tab}` : ''}`, true); return; }
  go('#/', true);
  toast(r === 'offline' ? "You're offline. Open the link again later." : 'Group not found');
}

async function importLink(data) {
  if (busy === data) return;
  busy = data;
  loading();
  const g = await unpackGroup(data || '');
  busy = '';
  if (!g) { go('#/', true); toast('This link is incomplete'); return; }
  history.replaceState(null, '', `#/g/${g.id}`);
  store.absorb(g);
}

/** 从别的 App 分享过来的文件或文字，由 sw.js 先存着。 */
async function sharedFile() {
  history.replaceState(null, '', '#/');
  render();
  const link = await importShared((id) => go(`#/g/${id}`));
  if (link) location.hash = link;
}

async function openAll(list) {
  if (busy === list) return;
  busy = list;
  if (!store.hasMoved()) { loading(); await moveIn(list); }
  busy = '';
  history.replaceState(null, '', '#/');
  render();
}

// ---------- 启动 ----------

store.load();
store.onChange(render);
onInstallChange(render);
onSignedOut(() => { render(); toast('Password changed. Sign in again.'); });
addEventListener('hashchange', () => {
  store.forgetLeft(); // 重新点开链接就是想再加入
  const [page, id] = route();
  if (page === 'g' && store.getGroup(id)) store.markSeen(id);
  render();
  scrollTo(0, 0);
});
render();
store.refreshAll();
syncAccount();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

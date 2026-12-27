import {
  CURRENCIES, cur, cat, formatMoney, members, balances, settlements, simplifyDebts, directDebts, txNet, liveTx, stats,
  ledger, isoDate, newId, packGroup, unpackGroup, cleanGroup, toCSV, isRepeatHead,
} from './core.js';
import { h, money, toast, sheet, field, select, icon, rosette, copyText, download, dayText } from './ui.js';
import * as store from './store.js';
import { expenseForm, paymentForm, restoreTx } from './form.js';

const root = document.getElementById('app');
const wide = matchMedia('(min-width: 940px)');
const NOTES = ['red', 'green', 'blue', 'brown', 'purple', 'olive'];
const NOTE_NAMES = ['红', '绿', '蓝', '棕', '紫', '橄榄绿'];
const noteClass = (g) => 'note-' + NOTES[g.meta.note];
const go = (hash, replace) => {
  if (replace) { history.replaceState(null, '', hash); render(); } else location.hash = hash;
};
const nameOf = (g, id) => g.members[id]?.name || '已移除的人';
const lastNet = new Map(); // 余额条动画的起点

// ---------- 路由 ----------

function render() {
  const [page, id, tab] = location.hash.replace(/^#\/?/, '').split('/');
  if (page === 'import') return importLink(id);
  if (page === 'join') return joinLink(id);
  const g = page === 'g' ? store.getGroup(id) : null;
  if (page === 'g' && !g) return go('#/', true);
  if (g) store.watch(g.id); else store.unwatch();
  document.title = g ? `${g.meta.name} · AA 账本` : 'AA 账本';
  const typing = document.activeElement?.classList.contains('search') ? document.activeElement.selectionStart : null;
  root.replaceChildren(store.storageBroken()
    ? h('p.banner', { role: 'alert' }, '浏览器不让本站保存数据，关掉页面后账目会丢失。请退出无痕模式，或清理一下存储空间。') : '',
  g ? groupPage(g, tab || 'bills') : homePage());
  // 别人的改动同步过来会重画页面，正在搜索的人光标不能丢
  const box = typing === null ? null : root.querySelector('.search');
  if (box) { box.focus(); box.setSelectionRange(typing, typing); }
  return undefined;
}

// ---------- 首页 ----------

function homePage() {
  const gs = store.allGroups();
  if (!gs.length) return welcome();
  const tot = {};
  for (const g of gs) {
    const me = store.getMe(g.id);
    if (!me) continue;
    const v = balances(g)[me];
    const t = tot[g.meta.cur] ||= { plus: 0, minus: 0 };
    if (v > 0) t.plus += v; else t.minus -= v;
  }
  const lines = (k) => Object.entries(tot).filter(([, t]) => t[k]).map(([c, t]) => money(t[k], c));
  const sums = [['plus', '一共应收回', 'pos'], ['minus', '一共应付', 'neg']]
    .map(([k, t, c]) => [t, c, lines(k)]).filter((x) => x[2].length);
  return h('main.home', null,
    h('header.home-head', null, h('h1.brand', null, 'AA 账本'),
      h('button.quiet', { type: 'button', onclick: importFile }, '导入文件')),
    h('div.home-sum', null, sums.length
      ? sums.map(([t, c, v]) => h('p', null, t, ' ', h('span', { class: c }, v.flatMap((x, i) => (i ? ['、', x] : [x])))))
      : h('p', null, '所有群组都结清了。')),
    h('ul.wallet', null, gs.map((g) => h('li', null, walletNote(g)))),
    h('button.primary.new-group', { type: 'button', onclick: () => sheet('新建群组', (close) => groupForm(close)) }, icon('plus'), '新建群组'));
}

function balanceWords(v) { return v > 0 ? '你应收回' : v < 0 ? '你应付' : '你已结清'; }

function walletNote(g) {
  const me = store.getMe(g.id);
  const v = me ? balances(g)[me] : 0;
  return h('a.wallet-note', { href: `#/g/${g.id}`, class: noteClass(g) }, rosette(g.id),
    h('span.wn-name', null, g.meta.name),
    h('span.wn-people', null, members(g).map((m) => m.name).join('、')),
    h('span.wn-bal', null, me ? [h('span', null, balanceWords(v)), v ? money(Math.abs(v), g.meta.cur) : null] : '还没选你是谁',
      store.cloudReady && !store.isCloud(g.id) ? h('span.wn-local', null, '仅本机') : null));
}

function welcome() {
  return h('main.welcome', null,
    h('div.welcome-note.note-red', null, rosette('welcome'),
      h('p.brand', null, 'AA 账本'),
      h('h1', null, h('span', null, '一起花的钱，'), h('span', null, '算清楚谁该给谁。')),
      h('p', null, '合租、旅行、聚餐都能用。记下每笔是谁付的、怎么分，这里会算出最少几次转账就能结清。')),
    h('section.welcome-form', null, h('h2', null, '建一个群组'), groupForm(),
      h('p.hint.or', null, '已经有账本了？打开群友发来的链接，或者',
        h('button.link', { type: 'button', onclick: importFile }, '导入文件'), '。想先看看效果，可以',
        h('button.link', { type: 'button', onclick: addSample }, '打开示例群组'), '。')));
}

const splitNames = (s) => [...new Set(s.split(/[,，、;；\n]+/).map((x) => x.trim().slice(0, 40)).filter(Boolean))];

function groupForm(close) {
  const name = h('input', { placeholder: '比如 东京六日、302 室', maxLength: 60, autocomplete: 'off' });
  const code = select(CURRENCIES.map((c) => [c.code, `${c.code} ${c.name}`]), 'USD');
  const mine = h('input', { placeholder: '群友认得出的名字', maxLength: 40, autocomplete: 'off' });
  const rest = h('input', { placeholder: '小李、小王、Alex', autocomplete: 'off' });
  const err = h('p.error', { role: 'alert', hidden: true });
  const fail = (t, el) => { err.textContent = t; err.hidden = false; el.focus(); };
  return h('form.form', {
    noValidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      if (!name.value.trim()) return fail('给群组起个名字。', name);
      if (!mine.value.trim()) return fail('写上你自己的名字。', mine);
      const now = Date.now();
      const id = newId('g', 24);
      const people = [mine.value.trim(), ...splitNames(rest.value).filter((n) => n !== mine.value.trim())]
        .map((n, i) => ({ id: newId('m', 8), name: n, c: now + i, u: now }));
      const count = store.allGroups().length;
      store.addGroup({
        id, meta: { name: name.value.trim(), cur: code.value, note: count % 6, simplify: 1, c: now, u: now },
        members: Object.fromEntries(people.map((p) => [p.id, p])), tx: {},
      }, people[0].id);
      if (store.cloudReady) store.enableCloud(id); // 新群组直接存到云端；没网时先存本机，联网后自动补传
      close?.();
      go(`#/g/${id}`);
      return undefined;
    },
  },
  h('div.two', null, field('群组名称', name), field('结算币种', code)),
  h('div.two', null, field('你的名字', mine), field('其他人', rest, h('p.hint', null, '用顿号或逗号隔开，之后还能再加。'))),
  store.cloudReady ? h('p.hint', null, '账目会存到云端，拿到分享链接的人才能打开。') : null,
  err,
  h('div.form-foot', null, h('button.primary', { type: 'submit' }, '建立群组')));
}

// ---------- 群组页 ----------

const TABS = [['bills', '账单'], ['settle', '结算'], ['stats', '统计'], ['log', '动态']];

function groupPage(g, tab) {
  const me = store.getMe(g.id);
  const net = balances(g);
  const shown = wide.matches && tab === 'settle' ? 'bills' : tab;
  const v = me ? net[me] : 0;
  const alone = members(g).length < 2;
  const body = { bills: billsTab, settle: settleTab, stats: statsTab, log: logTab }[shown] || billsTab;
  const head = h('header.note', { class: noteClass(g) }, rosette(g.id),
    h('div.note-bar', null,
      h('a.on-note', { href: '#/' }, icon('back'), '全部群组'),
      h('span.note-actions', null,
        h('button.on-note', { type: 'button', onclick: () => shareSheet(g.id) }, icon('share'), '分享'),
        h('button.on-note', { type: 'button', onclick: () => settingsSheet(g.id) }, icon('gear'), '设置'))),
    h('h1', null, g.meta.name),
    h('div.note-bal', null, me
      ? [h('span', null, balanceWords(v)), v ? money(Math.abs(v), g.meta.cur, { cls: 'huge' }) : null]
      : h('span', null, '选一下你是谁，就能看到你的余额。')),
    store.isCloud(g.id) ? syncBadge(g.id) : store.cloudReady ? localBadge(g.id) : null,
    h('div.note-cta', null,
      h('button.on-note.solid', { type: 'button', onclick: () => (alone ? needPeople(g.id, () => expenseForm(g.id)) : expenseForm(g.id)) }, '记一笔'),
      h('button.on-note.line', { type: 'button', onclick: () => (alone ? needPeople(g.id, () => paymentForm(g.id)) : paymentForm(g.id)) }, '记还款')));
  return h('main.group', { class: noteClass(g) }, head,
    me ? null : whoPicker(g),
    h('div.cols', null,
      h('section.main-col', null,
        h('nav.tabs', { 'aria-label': '群组内容' }, TABS.map(([k, t]) =>
          h('a', { href: `#/g/${g.id}/${k}`, class: k === 'settle' ? 'narrow-only' : '', 'aria-current': k === shown ? 'page' : null }, t))),
        body(g, me, net)),
      wide.matches ? h('aside.rail', null, settleTab(g, me, net)) : null));
}

/** 群组里只有一个人时先问和谁分，加完直接接着做刚才要做的事。 */
function needPeople(id, next) {
  sheet('和谁一起分？', (close) => {
    const inp = h('input', { placeholder: '小李、小王、Alex', autocomplete: 'off', autofocus: true });
    const err = h('p.error', { role: 'alert', hidden: true });
    return h('form.form', {
      onsubmit: (e) => {
        e.preventDefault();
        if (!addMembers(id, inp.value, (t) => { err.textContent = t; err.hidden = false; })) return;
        close();
        next?.();
      },
    },
    h('p', null, '现在群组里只有你一个人，先写上其他人的名字。'),
    field('其他人的名字', inp, h('p.hint', null, '几个人就用顿号或逗号隔开。')), err,
    h('div.form-foot', null, h('button.primary', { type: 'submit' }, next ? '添加并继续' : '添加')),
    h('p.hint', null, '也可以', h('button.link', { type: 'button', onclick: () => { close(); shareSheet(id); } }, '把链接发给群友'), '，他们打开后自己加名字。'));
  });
}

function syncBadge(id) {
  const s = store.syncStatus(id);
  return h('p.sync', { 'data-s': s }, s === 'ok' ? '已同步到云端' : s === 'busy' ? '正在同步…' : '暂时连不上，改动先存在本机，联网后自动补上');
}

function localBadge(id) {
  return h('div.sync.local', null, h('span', null, '只存在这台设备上，群友看不到'),
    h('button.on-note.line', {
      type: 'button', onclick: async (e) => {
        e.target.disabled = true;
        e.target.textContent = '正在上传…';
        toast((await store.enableCloud(id)) ? '已开启同步，点“分享”把链接发给群友' : '暂时连不上，联网后会自动上传');
      },
    }, '开启同步'));
}

function whoPicker(g) {
  return h('section.who-picker', null, h('h2', null, '你是哪一位？'),
    h('div.chips', null, members(g).map((m) => h('button.chip', { type: 'button', onclick: () => store.setMe(g.id, m.id) }, m.name)),
      h('button.chip.add', { type: 'button', onclick: () => addMemberSheet(g.id, true) }, '都不是，加上我')));
}

function addMemberSheet(id, asMe) {
  sheet(asMe ? '加入群组' : '添加成员', (close) => {
    const inp = h('input', { maxLength: 40, autocomplete: 'off' });
    const err = h('p.error', { role: 'alert', hidden: true });
    return h('form.form', {
      onsubmit: (e) => {
        e.preventDefault();
        const mid = addMember(id, inp.value, (t) => { err.textContent = t; err.hidden = false; });
        if (!mid) return;
        if (asMe) store.setMe(id, mid);
        close();
      },
    }, field(asMe ? '你的名字' : '名字', inp), err, h('div.form-foot', null, h('button.primary', { type: 'submit' }, asMe ? '加入' : '添加')));
  });
}

/** 加成员；名字和以前移除的人相同就恢复那个人，旧账不会断。 */
function addMember(id, raw, fail) {
  const name = raw.trim();
  if (!name) { fail('名字不能空着。'); return null; }
  const all = Object.values(store.getGroup(id).members);
  const hit = all.find((m) => m.name === name);
  if (hit && !hit.del) { fail(`已经有一位 ${name} 了，换个名字区分一下。`); return null; }
  const m = hit ? { id: hit.id, name, c: hit.c } : { id: newId('m', 8), name, c: Date.now() };
  store.commit(id, (x) => x.member(m));
  return m.id;
}

/** 一次加几个人。有一个名字不行就都不加，免得只加了一半。 */
function addMembers(id, raw, fail) {
  const names = splitNames(raw);
  if (!names.length) { fail('写上至少一个名字。'); return false; }
  const dup = names.find((n) => members(store.getGroup(id)).some((m) => m.name === n));
  if (dup) { fail(`已经有一位 ${dup} 了，换个名字区分一下。`); return false; }
  for (const n of names) addMember(id, n, fail);
  return true;
}

// --- 账单 ---

let query = '';
let queryFor = '';
function billsTab(g, me) {
  if (queryFor !== g.id) { query = ''; queryFor = g.id; }
  const all = liveTx(g).sort((a, b) => (a.d !== b.d ? (a.d < b.d ? 1 : -1) : b.c - a.c));
  if (!all.length) {
    return h('div.empty', null, h('h2', null, '还没有账单'),
      h('p', null, members(g).length < 2 ? '先加上群友，再记第一笔。' : '谁先垫了钱，就从那笔开始记。'),
      members(g).length < 2
        ? h('button.primary', { type: 'button', onclick: () => needPeople(g.id) }, '添加成员')
        : h('button.primary', { type: 'button', onclick: () => expenseForm(g.id) }, '记一笔'));
  }
  const list = h('div.bills');
  const draw = () => {
    const q = query.trim().toLowerCase();
    const hits = !q ? all : all.filter((t) => [
      t.t, t.n, t.k === 'p' ? '还款' : cat(t.cat).name, t.d,
      ...(t.k === 'p' ? [t.from, t.to] : Object.keys(t.pay)).map((k) => nameOf(g, k)),
    ].some((s) => s && s.toLowerCase().includes(q)));
    const out = [];
    let month = '';
    let ul;
    for (const t of hits) {
      const { ym } = dayText(t.d);
      if (ym !== month) {
        month = ym;
        ul = h('ul');
        out.push(h('h2.month', null, ym), ul);
      }
      ul.append(h('li', null, billRow(g, t, me)));
    }
    list.replaceChildren(...(out.length ? out : [h('p.empty-line', null, `没有找到和“${query.trim()}”有关的账单。`)]));
  };
  draw();
  return h('div', null,
    all.length > 7 ? h('input.search', { type: 'search', value: query, placeholder: '搜内容、人名、类别或备注', 'aria-label': '搜索账单', oninput: (e) => { query = e.target.value; draw(); } }) : null,
    list);
}

function billRow(g, t, me) {
  const base = g.meta.cur;
  const day = dayText(t.d);
  const when = h('span.day', null, h('b.num', null, String(day.day)), day.week);
  const l = ledger(t, base);
  if (t.k === 'p') {
    return h('button.bill.payment', { type: 'button', onclick: () => paymentForm(g.id, { txId: t.id }) }, when,
      h('span.stamp.pay', { 'aria-hidden': 'true' }, '还'),
      h('span.what', null, h('span.title', null, `${nameOf(g, t.from)} 还给 ${nameOf(g, t.to)}`), t.n ? h('span.sub', null, t.n) : null),
      h('span.effect', null, money(l.total, base)));
  }
  const payers = Object.keys(t.pay).filter((k) => t.pay[k]);
  const who = payers.length > 1 ? `${payers.length} 人一起付了 ` : `${nameOf(g, payers[0])} 付了 `;
  const mine = me ? txNet(t, base)[me] : undefined;
  let effect = null;
  if (me) {
    effect = mine > 0 ? h('span.effect.pos', null, h('small', null, '你垫了'), money(mine, base))
      : mine < 0 ? h('span.effect.neg', null, h('small', null, '你该付'), money(-mine, base))
        : h('span.effect.none', null, mine === undefined ? '你没参与' : '两清');
  }
  return h('button.bill', { type: 'button', onclick: () => expenseForm(g.id, t.id) }, when,
    h('span.stamp', { title: cat(t.cat).name, 'aria-hidden': 'true' }, cat(t.cat).glyph),
    h('span.what', null, h('span.title', null, t.t),
      h('span.sub', null, who, money(t.a, t.cur), isRepeatHead(g, t) ? h('span.tag', null, { w: '每周', b: '每两周', m: '每月' }[t.rep]) : null)),
    effect);
}

// --- 余额与结算 ---

function settleTab(g, me, net) {
  const base = g.meta.cur;
  const list = settlements(g);
  const people = Object.values(g.members).filter((m) => !m.del || net[m.id]).sort((a, b) => net[b.id] - net[a.id] || a.c - b.c);
  const max = Math.max(1, ...people.map((m) => Math.abs(net[m.id])));
  const prev = lastNet.get(g.id) || {};
  const rows = people.map((m) => {
    const v = net[m.id];
    const pct = (x) => `${(Math.abs(x) / max) * 50}%`;
    const bar = h('i', { class: v >= 0 ? 'pos' : 'neg', style: { width: pct(prev[m.id] ?? 0) } });
    requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = pct(v); }));
    return h('li', null, h('span.b-name', null, m.name, m.id === me ? h('em', null, '你') : null),
      h('span.b-val', { class: v > 0 ? 'pos' : v < 0 ? 'neg' : 'none' }, v ? [h('small', null, v > 0 ? '应收' : '应付'), money(Math.abs(v), base)] : '结清'),
      h('span.beam', { 'aria-hidden': 'true' }, bar));
  });
  lastNet.set(g.id, net);
  const alt = g.meta.simplify ? directDebts(g).length : simplifyDebts(net).length;
  return h('div.settle', null,
    h('section', null, h('h2', null, '余额'), h('ul.balance', null, rows)),
    h('section', null, h('h2', null, '怎么结清'),
      list.length ? [
        h('ul.transfers', null, list.map((d) => h('li', { class: d.from === me || d.to === me ? 'mine' : '' },
          h('span', null, h('b', null, d.from === me ? '你' : nameOf(g, d.from)), ' 付给 ', h('b', null, d.to === me ? '你' : nameOf(g, d.to))),
          money(d.a, base),
          h('button.small', { type: 'button', onclick: () => paymentForm(g.id, d) }, '已付')))),
        h('p.hint', null, g.meta.simplify
          ? (alt > list.length ? `已合并欠款，${alt} 次转账减到 ${list.length} 次。` : '这已经是最少的转账次数。')
          : (alt < list.length ? `现在按每笔账各付各的。合并欠款后只要 ${alt} 次。` : '按每笔账各付各的。'),
        alt !== list.length || !g.meta.simplify ? h('button.link', { type: 'button', onclick: () => store.commit(g.id, (x) => x.meta({ simplify: g.meta.simplify ? 0 : 1 })) }, g.meta.simplify ? '改为各付各的' : '合并欠款') : null),
        h('button.quiet', { type: 'button', onclick: () => copySettle(g, list) }, '复制结算清单'),
      ] : h('p.empty-line', null, liveTx(g).length ? '全部结清，谁也不欠谁。' : '记了账之后，这里会列出谁该付给谁。')));
}

async function copySettle(g, list) {
  const text = [`${g.meta.name} 结算`, ...list.map((d) => `${nameOf(g, d.from)} 付给 ${nameOf(g, d.to)} ${formatMoney(d.a, g.meta.cur)}`)].join('\n');
  toast((await copyText(text)) ? '结算清单已复制' : '复制失败，浏览器没有给剪贴板权限');
}

// --- 统计 ---

let range = 'all';
function statsTab(g, me) {
  const base = g.meta.cur;
  const now = new Date();
  const first = (y, m) => isoDate(new Date(y, m, 1));
  const last = (y, m) => isoDate(new Date(y, m + 1, 0));
  const Y = now.getFullYear();
  const M = now.getMonth();
  const RANGES = { all: ['全部时间', {}], month: ['本月', { from: first(Y, M), to: last(Y, M) }], prev: ['上月', { from: first(Y, M - 1), to: last(Y, M - 1) }], year: ['今年', { from: `${Y}-01-01`, to: `${Y}-12-31` }] };
  const s = stats(g, RANGES[range][1]);
  const pick = select(Object.entries(RANGES).map(([k, r]) => [k, r[0]]), range, (v) => { range = v; render(); }, { 'aria-label': '统计时间', class: 'range' });
  if (!s.count) return h('div.stats', null, pick, h('p.empty-line', null, '这段时间没有账单。'));
  const bars = (rows) => {
    const max = Math.max(...rows.map((r) => r[1]));
    return h('ul.hbars', null, rows.map(([label, v]) => h('li', null, h('span', null, label),
      h('span.track', { 'aria-hidden': 'true' }, h('i', { style: { width: `${(v / max) * 100}%` } })),
      money(v, base), h('span.share.num', null, `${Math.round((v / s.total) * 100)}%`))));
  };
  const cats = Object.entries(s.byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => [cat(k).name, v]);
  const months = Object.entries(s.byMonth).sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([k, v]) => [dayText(k + '-01').ym, v]);
  const who = Object.values(g.members).filter((m) => s.paid[m.id] || s.owed[m.id]).sort((a, b) => (s.owed[b.id] || 0) - (s.owed[a.id] || 0));
  return h('div.stats', null, pick,
    h('p.stat-line', null, `${s.count} 笔账，一共花了 `, money(s.total, base), me ? ['，其中你的部分是 ', money(s.owed[me] || 0, base)] : null, '。'),
    h('h2', null, '花在哪了'), bars(cats),
    months.length > 1 ? [h('h2', null, '每个月'), bars(months)] : null,
    h('h2', null, '每个人'),
    h('table', null, h('thead', null, h('tr', null, h('th', null, '成员'), h('th', null, '垫付'), h('th', null, '自己的部分'))),
      h('tbody', null, who.map((m) => h('tr', null, h('td', null, m.name), h('td', null, money(s.paid[m.id] || 0, base)), h('td', null, money(s.owed[m.id] || 0, base)))))),
    h('p.hint', null, '还款不算在花费里。'));
}

// --- 动态 ---

function logTab(g) {
  const ev = [];
  const w = (id) => (id ? nameOf(g, id) : '有人');
  for (const t of Object.values(g.tx)) {
    const what = t.k === 'p' ? `${nameOf(g, t.from)} 还给 ${nameOf(g, t.to)} 的 ${formatMoney(t.a, t.cur)}` : `${t.t}（${formatMoney(t.a, t.cur)}）`;
    const auto = t.id.length > 11;
    ev.push({ at: t.c, day: auto ? dayText(t.d).md : null, text: auto ? `自动记了一期 ${what}` : `${w(t.cb)} 记了 ${what}`, t, gone: t.del });
    if (t.del) ev.push({ at: t.u, text: `${w(t.ub)} 删除了 ${what}`, t, undo: true });
    else if (t.u > t.c + 1000 && t.ub) ev.push({ at: t.u, text: `${w(t.ub)} 修改了 ${what}`, t });
  }
  ev.sort((a, b) => b.at - a.at);
  if (!ev.length) return h('p.empty-line', null, '还没有动静。');
  return h('ul.log', null, ev.slice(0, 200).map((e) => {
    const d = new Date(e.at);
    return h('li', null, h('time', null, e.day || `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`),
      h('span', { class: e.gone ? 'gone' : '' }, e.text),
      e.undo ? h('button.small', { type: 'button', onclick: () => { restoreTx(g.id, e.t.id); toast('账单已恢复'); } }, '恢复') : null);
  }));
}

// ---------- 设置 ----------

function settingsSheet(id) {
  const { dlg } = sheet('群组设置', () => h('div.form'), {});
  const box = dlg.querySelector('.form');
  const draw = () => {
    const g = store.getGroup(id);
    if (!g) { dlg.close(); return; }
    const me = store.getMe(id);
    const net = balances(g);
    const hasTx = Object.keys(g.tx).length > 0;
    const name = h('input', { value: g.meta.name, maxLength: 60, onchange: () => { if (name.value.trim()) store.commit(id, (x) => x.meta({ name: name.value.trim() })); draw(); } });
    const code = select(CURRENCIES.map((c) => [c.code, `${c.code} ${c.name}`]), g.meta.cur, (v) => { store.commit(id, (x) => x.meta({ cur: v })); }, { disabled: hasTx });
    const err = h('p.error', { role: 'alert', hidden: true });
    const add = h('input', { placeholder: '新成员的名字', maxLength: 40, autocomplete: 'off', 'aria-label': '新成员的名字' });
    box.replaceChildren(
      h('div.two', null, field('群组名称', name), field('结算币种', code, hasTx ? h('p.hint', null, '有账单后不能改。外币可以在记账时单独选。') : null)),
      h('div.field', null, h('span.label', null, '颜色'),
        h('div.swatches', { role: 'radiogroup', 'aria-label': '颜色' }, NOTES.map((n, i) => h('label', { title: NOTE_NAMES[i] },
          h('input', { type: 'radio', name: 'note', checked: g.meta.note === i, 'aria-label': NOTE_NAMES[i], onchange: () => store.commit(id, (x) => x.meta({ note: i })) }),
          h('span', { class: 'note-' + n }))))),
      h('label.switch', null, h('input', { type: 'checkbox', checked: !!g.meta.simplify, onchange: (e) => store.commit(id, (x) => x.meta({ simplify: e.target.checked ? 1 : 0 })) }),
        h('span', null, h('b', null, '合并欠款'), h('small', null, '用最少的转账次数结清。你可能会付给没替你垫过钱的人，但每个人的总数不变。'))),
      h('div.field', null, h('span.label', null, '成员'),
        h('ul.people', null, members(g).map((m) => {
          const inp = h('input', {
            value: m.name, maxLength: 40, 'aria-label': `${m.name}的名字`, onchange: () => {
              const n = inp.value.trim();
              if (n && !members(g).some((o) => o.id !== m.id && o.name === n)) store.commit(id, (x) => x.member({ ...m, name: n }));
              else if (n) toast(`已经有一位 ${n} 了，换个名字区分一下。`);
              draw();
            },
          });
          return h('li', null, inp,
            m.id === me ? h('span.me', null, '你') : h('button.link', { type: 'button', onclick: () => { store.setMe(id, m.id); draw(); } }, '这是我'),
            h('button.icon-btn', {
              type: 'button', 'aria-label': `移除 ${m.name}`, onclick: () => {
                if (net[m.id]) { toast(`${m.name} 还有 ${formatMoney(Math.abs(net[m.id]), g.meta.cur)} 没结清，结清后才能移除。`); return; }
                store.commit(id, (x) => x.member({ ...m, del: 1 }));
                draw();
                toast(`已移除 ${m.name}`, { label: '撤销', run: () => { store.commit(id, (x) => x.member({ id: m.id, name: m.name, c: m.c })); draw(); } });
              },
            }, icon('x')));
        })),
        h('form.inline', { onsubmit: (e) => { e.preventDefault(); if (addMembers(id, add.value, (t) => { err.textContent = t; err.hidden = false; })) { draw(); box.querySelector('form.inline input').focus(); } } }, add, h('button.small', { type: 'submit' }, '添加')),
        err),
      h('div.field', null, h('span.label', null, '导出'),
        h('div.btn-row', null,
          h('button.quiet', { type: 'button', onclick: () => download(`${safeName(g)}.csv`, toCSV(store.getGroup(id)), 'text/csv;charset=utf-8') }, '表格 CSV'),
          h('button.quiet', { type: 'button', onclick: () => saveBackup(id) }, '备份文件'))),
      h('div.field', null, h('span.label', null, '移除'),
        h('p.hint', null, store.isCloud(id) ? '只从这台设备移除，群友那边不受影响。以后用分享链接还能再打开。' : '账目只存在这台设备上，移除后就找不回来了。需要的话先存一份备份文件。'),
        removeButton(id, () => { dlg.close(); go('#/'); })),
    );
  };
  draw();
}

function removeButton(id, done) {
  let armed = false;
  const b = h('button.danger', {
    type: 'button', onclick: () => {
      if (!armed) { armed = true; b.textContent = '再点一次，确定移除'; setTimeout(() => { armed = false; b.textContent = '从这台设备移除'; }, 4000); return; }
      const { name } = store.getGroup(id).meta;
      done(); store.removeLocal(id); toast(`已移除 ${name}`);
    },
  }, '从这台设备移除');
  return b;
}

const safeName = (g) => g.meta.name.replace(/[\\/:*?"<>|]/g, '_');
const saveBackup = (id) => { const g = store.getGroup(id); download(`${safeName(g)}.aa.json`, JSON.stringify(g, null, 1), 'application/json'); };

// ---------- 分享与导入 ----------

const here = () => location.href.split('#')[0];

function shareSheet(id) {
  sheet('分享群组', () => {
    const g = store.getGroup(id);
    const box = h('div.form');
    const linkRow = (link, note) => {
      const inp = h('input', { value: link, readOnly: true, 'aria-label': '分享链接', onfocus: () => inp.select() });
      return [note, h('div.inline', null, inp, h('button.primary', { type: 'button', onclick: async () => toast((await copyText(link)) ? '链接已复制' : '复制失败，请长按链接手动复制') }, '复制链接')),
        navigator.share ? h('button.quiet', { type: 'button', onclick: () => navigator.share({ title: g.meta.name, url: link }).catch(() => {}) }, '用其他应用发送') : null];
    };
    const backup = h('button.quiet', { type: 'button', onclick: () => saveBackup(id) }, '存成备份文件');
    const showCopy = async () => {
      const link = `${here()}#/import/${await packGroup(store.getGroup(id))}`;
      const long = link.length > 8000;
      box.replaceChildren(...[
        ...(long ? [h('p', null, '账单太多，放进链接会被聊天软件截断。请把备份文件发给群友，他们在首页点“导入文件”就能打开。')]
          : linkRow(link, h('p', null, '链接里带着这个群组现在的全部账目。群友打开后选好自己是谁，就有了一份一样的账本。'))),
        h('p.hint', null, '之后任何一方有改动，再发一次新链接，对方打开会自动合并，不会重复记账。拿到链接的人都能看到账目，只发给群友。'),
        backup,
      ].flat().filter(Boolean));
    };
    const showLive = async () => {
      box.replaceChildren(h('p', null, '正在上传群组…'));
      if (!store.isCloud(id) || store.syncStatus(id) !== 'ok') await store.enableCloud(id);
      if (store.syncStatus(id) !== 'ok') {
        box.replaceChildren(h('p.error', null, '连不上同步服务，群组还没传上去。检查网络后再试。'),
          h('div.btn-row', null, h('button.primary', { type: 'button', onclick: showLive }, '重试'), h('button.quiet', { type: 'button', onclick: showCopy }, '改发一份副本')));
        return;
      }
      box.replaceChildren(...linkRow(`${here()}#/join/${id}`, h('p', null, '群友打开这个链接，就能和你记同一本账，改动会实时出现在每个人那里。')).filter(Boolean),
        h('p.hint', null, '拿到链接的人都能查看和修改，只发给群友。'), backup);
    };
    (store.cloudReady ? showLive : showCopy)();
    return box;
  });
}

let busy = '';
async function importLink(data) {
  if (busy === data) return;
  busy = data;
  root.replaceChildren(h('main.loading', null, '正在打开账本…'));
  const g = await unpackGroup(data || '');
  busy = '';
  if (!g) { go('#/', true); toast('这个链接不完整，可能在转发时被截断了。请群友重新发一次。'); return; }
  finishImport(g);
}

function finishImport(g) {
  history.replaceState(null, '', `#/g/${g.id}`); // 先换掉地址，否则合并触发的重画会再导入一次
  const r = store.absorb(g);
  toast(r.isNew ? `已打开 ${g.meta.name}` : r.changed ? `已合并 ${r.changed} 处更新` : '已经是最新的了');
}

async function joinLink(id) {
  if (busy === id) return;
  busy = id;
  root.replaceChildren(h('main.loading', null, '正在打开账本…'));
  const r = await store.joinCloud(id);
  busy = '';
  if (r === 'ok') { go(`#/g/${id}`, true); return; }
  go('#/', true);
  toast({ offline: '连不上同步服务，检查网络后再打开一次链接。', missing: '没有找到这个群组，请群友重新发一次链接。', bad: '这个链接打不开，请群友重新发一次。' }[r]);
}

function importFile() {
  const inp = h('input', { type: 'file', accept: '.json,application/json' });
  inp.addEventListener('change', async () => {
    let g = null;
    try { g = cleanGroup(JSON.parse(await inp.files[0].text())); } catch { /* 下面统一提示 */ }
    if (g) finishImport(g); else toast('这不是 AA 账本的备份文件，请选 .aa.json 结尾的文件。');
  });
  inp.click();
}

// ---------- 示例 ----------

function addSample() {
  const now = Date.now();
  const day = (n) => isoDate(new Date(now - n * 864e5));
  const P = ['小陈', '小李', '小王', 'Alex'].map((name, i) => ({ id: newId('m', 8), name, c: now + i, u: now }));
  const [a, b, c, d] = P.map((p) => p.id);
  const all = { [a]: 1, [b]: 1, [c]: 1, [d]: 1 };
  const X = [
    [6, '机场快线', 'transit', 12280, 'JPY', b, 'eq', all], [6, '拉面', 'food', 4600, 'JPY', a, 'eq', all],
    [5, '酒店五晚', 'hotel', 86000, 'USD', a, 'sh', { [a]: 200, [b]: 100, [c]: 100, [d]: 100 }],
    [4, '美术馆门票', 'fun', 9600, 'JPY', c, 'eq', { [a]: 1, [b]: 1, [c]: 1 }],
    [3, '居酒屋', 'food', 21800, 'JPY', d, 'adj', { [a]: 0, [b]: 0, [c]: 3000, [d]: 0 }],
    [2, '便利店', 'grocery', 3240, 'JPY', b, 'eq', all], [1, '药妆店', 'shop', 14500, 'JPY', c, 'ex', { [b]: 9500, [c]: 5000 }],
  ];
  const id = newId('g', 24);
  const tx = {};
  X.forEach(([ago, t, k, amt, code, payer, m, s], i) => {
    const tid = newId('t');
    const at = now - ago * 864e5 + i * 6e4;
    tx[tid] = { id: tid, k: 'e', t, cat: k, a: amt, cur: code, r: code === 'USD' ? 1 : 0.0064, d: day(ago), pay: { [payer]: amt }, m, s, c: at, u: at, cb: payer };
  });
  const pid = newId('t');
  tx[pid] = { id: pid, k: 'p', from: d, to: a, a: 10000, cur: 'USD', r: 1, d: day(0), n: 'Zelle', c: now, u: now, cb: d };
  store.addGroup({ id, meta: { name: '东京六日（示例）', cur: 'USD', note: 0, simplify: 1, c: now, u: now }, members: Object.fromEntries(P.map((p) => [p.id, p])), tx }, a);
  go(`#/g/${id}`);
}

// ---------- 启动 ----------

store.load();
store.onChange(render);
addEventListener('hashchange', () => {
  const [page, id] = location.hash.replace(/^#\/?/, '').split('/');
  if (page === 'g' && store.getGroup(id)) store.markSeen(id);
  render();
  if (!/^#\/g\/\w+\/\w+/.test(location.hash)) scrollTo(0, 0);
});
wide.addEventListener('change', render);
render();
store.refreshAll();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

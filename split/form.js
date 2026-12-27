// 记一笔 / 还款
import {
  CURRENCIES, CATEGORIES, cur, cat, guessCategory, parseAmount, formatMoney, formatInput,
  splitExpense, apportion, toBase, members, isoDate, newId,
} from './core.js?v=5';
import { h, icon, iconBtn, tile, avatar, sheet, select, toast, dayText } from './ui.js?v=5';
import { getGroup, getMe, commit } from './store.js?v=5';

const today = () => isoDate(new Date());
const fmtRate = (r) => String(Number(r.toPrecision(6)));

/** 取某天的汇率；那天还没有数据就用最近一天的。 */
async function fetchRate(from, to, date) {
  const [f, t] = [from.toLowerCase(), to.toLowerCase()];
  const tags = date >= '2024-03-02' && date < today() ? [date, 'latest'] : ['latest'];
  for (const tag of tags) {
    for (const u of [
      `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${tag}/v1/currencies/${f}.json`,
      `https://${tag}.currency-api.pages.dev/v1/currencies/${f}.json`,
    ]) {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
        const rate = r.ok && (await r.json())?.[f]?.[t];
        if (rate > 0) return rate;
      } catch { /* 换下一个来源 */ }
    }
  }
  return null;
}

/** 当前成员，加上这笔账里出现过但已移除的人。 */
function peopleFor(g, ids = []) {
  const list = members(g);
  for (const id of ids) if (g.members[id]?.del) list.push(g.members[id]);
  return list;
}

function pickMember(title, people, me, value, onpick) {
  sheet(title, (close) => h('ul.rows', null, people.map((p) => h('li', null,
    h('button.row', { type: 'button', onclick: () => { close(); onpick(p.id); } },
      avatar(p), h('span.grow', null, p.id === me ? 'You' : p.name), p.id === value ? h('span.on', null, icon('check')) : null)))));
}

/** 日期按钮：显示「今天」或日期，点开系统日历。 */
function dateChip(value, onchange) {
  const text = h('span');
  const inp = h('input', { type: 'date', value, tabIndex: -1, 'aria-label': 'Date', onchange: () => { if (!inp.value) inp.value = value; paint(); onchange(inp.value); } });
  const paint = () => { text.textContent = inp.value === today() ? 'Today' : dayText(inp.value).md; };
  paint();
  return h('span.date-chip', null, h('button.chip', { type: 'button', onclick: () => { try { inp.showPicker(); } catch { inp.focus(); } } }, icon('calendar-blank'), text), inp);
}

const saveBtn = (id) => h('button.save', { type: 'submit', form: id }, 'Save');

export function expenseForm(gid, txId) {
  const g = getGroup(gid);
  const old = txId ? g.tx[txId] : null;
  const me = getMe(gid);
  const base = g.meta.cur;
  const id = old?.id || newId('t');
  const people = peopleFor(g, old ? [...Object.keys(old.pay), ...Object.keys(old.s)] : []);
  const nameOf = (pid) => (pid === me ? 'you' : g.members[pid].name);

  const st = {
    cur: old?.cur || base, d: old?.d || today(), cat: old?.cat || 'other', catSet: !!old,
    mode: old?.m || 'eq', on: {}, ex: {}, pct: {}, rateSet: !!old && old.cur !== base,
  };
  const payers = old ? Object.keys(old.pay).filter((k) => old.pay[k]) : [me || people[0].id];
  let payer = payers.length > 1 ? '*' : payers[0];
  for (const p of people) st.on[p.id] = old ? p.id in old.s : !p.del;
  // 旧版的「份数」「加减」换算成每人的金额来改
  if (old && ['sh', 'adj'].includes(old.m)) st.mode = 'ex';
  if (old && st.mode !== 'eq') {
    const src = st.mode === 'ex' ? splitExpense(old).owed : old.s;
    for (const [k, v] of Object.entries(src)) st[st.mode][k] = formatInput(v, st.mode === 'ex' ? old.cur : 'USD');
  }

  const amt = h('input.big', { id: 'amount', value: old ? formatInput(old.a, old.cur) : '', placeholder: '0', inputMode: 'decimal', autocomplete: 'off', 'aria-label': 'Amount', oninput: paint });
  const title = h('input', {
    value: old?.t || '', placeholder: 'Description', maxLength: 80, autocomplete: 'off', 'aria-label': 'Description', autofocus: !old,
    oninput: () => { if (!st.catSet) { st.cat = guessCategory(title.value); paint(); } },
  });
  const catBtn = h('button.tile-btn', { type: 'button', 'aria-label': 'Category', onclick: pickCat });
  const curText = h('span');
  const curBox = h('label.tile.cur', null, curText, select(CURRENCIES.map((c) => [c.code, `${c.code} ${c.name}`]), st.cur, (v) => { st.cur = v; st.rateSet = false; getRate(); paint(); }, { 'aria-label': 'Currency' }));
  const rate = h('input.num', { value: st.rateSet ? fmtRate(old.r) : '', inputMode: 'decimal', autocomplete: 'off', placeholder: 'Rate', 'aria-label': 'Exchange rate', oninput: () => { st.rateSet = true; paint(); } });
  const rateUnit = h('span');
  const conv = h('b.num');
  const rateRow = h('div.rate', null, rateUnit, rate, conv);
  const payBtn = h('button.pill', { type: 'button', onclick: () => pickMember('Who paid?', people, me, payer, (v) => { payer = v; paint(); }) });
  const splitBtn = h('button.pill', { type: 'button', onclick: pickSplit });
  const per = h('p.per');

  const read = () => {
    const r = st.cur === base ? 1 : Number(rate.value);
    return { a: parseAmount(amt.value, st.cur), r: r > 0 && Number.isFinite(r) ? r : 0 };
  };
  let ticket = 0;
  async function getRate() {
    if (st.cur === base || st.rateSet) return;
    const my = ++ticket;
    rate.value = '';
    const got = await fetchRate(st.cur, base, st.d);
    if (my !== ticket || st.rateSet) return;
    if (got) rate.value = fmtRate(got); else toast('No rate found. Enter it yourself.');
    paint();
  }

  function pickCat() {
    sheet('Category', (close) => h('div.grid', null, CATEGORIES.map((c) =>
      h('button', { type: 'button', 'aria-pressed': String(c.id === st.cat), onclick: () => { st.cat = c.id; st.catSet = true; paint(); close(); } },
        tile(c.icon, c.id, 'lg'), c.name))));
  }

  /** 读出当前的拆分。left 是还没分完的（最小单位，或百分比 × 100）。 */
  function readSplit() {
    const { a } = read();
    const s = {};
    for (const p of people) {
      if (st.mode === 'eq') { if (st.on[p.id]) s[p.id] = 1; continue; }
      const raw = (st[st.mode][p.id] || '').trim();
      const v = raw ? parseAmount(raw, st.mode === 'ex' ? st.cur : 'USD') : 0;
      if (v === null) return { bad: `Check the number for ${nameOf(p.id)}`, s };
      if (v) s[p.id] = v;
    }
    if (st.mode === 'eq') return { s, bad: Object.keys(s).length ? null : 'Pick at least one person' };
    const sum = Object.values(s).reduce((x, y) => x + y, 0);
    const left = (st.mode === 'pct' ? 10000 : a || 0) - sum;
    const show = (v) => (st.mode === 'pct' ? `${v / 100}%` : formatMoney(v, st.cur));
    return { s, left, bad: left ? (left > 0 ? `${show(left)} left` : `${show(-left)} over`) : null };
  }

  function pickSplit() {
    const MODES = [['eq', 'equals', 'Equally'], ['ex', 'currency-dollar', 'Amounts'], ['pct', 'percent', 'Percent']];
    sheet('Split', () => {
      const list = h('ul.rows');
      const foot = h('p.split-foot', { 'aria-live': 'polite' });
      const outs = {};
      const refresh = () => {
        const { a } = read();
        const sp = readSplit();
        const n = Object.keys(sp.s).length;
        const res = a && !sp.bad ? splitExpense({ id, a, m: st.mode, s: sp.s }).owed : {};
        for (const p of people) outs[p.id].textContent = st.mode !== 'ex' && res[p.id] ? formatMoney(res[p.id], st.cur) : '';
        foot.textContent = sp.bad && (a || st.mode !== 'ex') ? sp.bad : st.mode === 'eq' ? `${n} ${n === 1 ? 'person' : 'people'}` : '';
        foot.classList.toggle('neg', !!sp.bad);
        paint();
      };
      const draw = () => {
        list.replaceChildren(...people.map((p) => {
          const out = outs[p.id] = h('span.out.num');
          const input = st.mode === 'eq'
            ? h('input', { type: 'checkbox', checked: st.on[p.id], 'aria-label': p.name, onchange: (e) => { st.on[p.id] = e.target.checked; refresh(); } })
            : h('input.num', { value: st[st.mode][p.id] || '', placeholder: '0', inputMode: 'decimal', autocomplete: 'off', 'aria-label': p.name, oninput: (e) => { st[st.mode][p.id] = e.target.value; refresh(); } });
          return h('li', null, h('label.row', null, avatar(p), h('span.grow', null, p.id === me ? 'You' : p.name), out, input, st.mode === 'pct' ? '%' : null));
        }));
        refresh();
      };
      const tabs = h('div.seg', { role: 'radiogroup', 'aria-label': 'How to split' }, MODES.map(([v, ic, label]) =>
        h('label', null, h('input', { type: 'radio', name: 'mode', checked: v === st.mode, 'aria-label': label, onchange: () => { st.mode = v; draw(); } }), h('span', null, icon(ic), label))));
      draw();
      return h('div', null, tabs, list, foot);
    }, { actions: (close) => h('button.save', { type: 'button', onclick: close }, 'Done') });
  }

  function paint() {
    const { a, r } = read();
    catBtn.replaceChildren(tile(cat(st.cat).icon, st.cat, 'lg'));
    curText.textContent = cur(st.cur).sym.trim();
    rateRow.hidden = st.cur === base;
    rateUnit.textContent = `1 ${st.cur} =`;
    conv.textContent = a && r ? formatMoney(toBase(a, st.cur, base, r), base) : base;
    payBtn.textContent = payer === '*' ? `${payers.length} people` : nameOf(payer);
    const sp = readSplit();
    const n = Object.keys(sp.s).length;
    const everyone = n === people.filter((p) => !p.del).length;
    splitBtn.textContent = st.mode === 'eq' ? (everyone ? 'equally' : `equally (${n})`) : st.mode === 'ex' ? 'by amounts' : 'by percent';
    per.textContent = a && st.mode === 'eq' && n ? `${formatMoney(Math.round(a / n), st.cur)} each` : '';
  }

  function submit(e) {
    e.preventDefault();
    const { a, r } = read();
    if (!title.value.trim()) { toast('Enter a description'); return title.focus(); }
    if (!a) { toast(a === null && amt.value ? 'Check the amount' : 'Enter an amount'); return amt.focus(); }
    if (!r || toBase(a, st.cur, base, r) <= 0) { toast('Enter an exchange rate'); return rate.focus(); }
    const sp = readSplit();
    if (sp.bad) { pickSplit(); return toast(sp.bad); }
    const pay = payer === '*' ? apportion(a, old.pay, id) : { [payer]: a };
    commit(gid, (x) => x.tx({
      id, k: 'e', t: title.value.trim(), a, cur: st.cur, r, d: st.d, cat: st.cat, m: st.mode, s: sp.s, pay,
      n: old?.n, c: old?.c || Date.now(), cb: old ? old.cb : me,
    }));
    return closeForm();
  }

  const closeForm = sheet(old ? 'Edit expense' : 'Add expense', () => h('form.expense', { id: 'exp', noValidate: true, onsubmit: submit },
    h('div.line', null, catBtn, title),
    h('div.line', null, curBox, amt),
    rateRow,
    h('p.sentence', null, 'Paid by', payBtn, 'and split', splitBtn),
    per,
    dateChip(st.d, (d) => { st.d = d; getRate(); })), {
    full: true,
    actions: (close) => [old ? iconBtn('trash', 'Delete', () => { close(); removeTx(gid, id); }) : null, saveBtn('exp')],
  });
  paint();
}

export function removeTx(gid, id) {
  const t = getGroup(gid).tx[id];
  commit(gid, (x) => x.tx({ ...t, del: 1 }));
  toast('Deleted', { label: 'Undo', run: () => restoreTx(gid, id) });
}
export function restoreTx(gid, id) {
  const { del, ...t } = getGroup(gid).tx[id];
  commit(gid, (x) => x.tx(t));
}

export function paymentForm(gid, { txId, from, to, a } = {}) {
  const g = getGroup(gid);
  const old = txId ? g.tx[txId] : null;
  const me = getMe(gid);
  const people = peopleFor(g, old ? [old.from, old.to] : []);
  const code = old?.cur || g.meta.cur;
  let f = old?.from || from || me || people[0].id;
  let t = old?.to || to || people.find((p) => p.id !== f).id;
  let d = old?.d || today();
  const who = h('div.pay-who');
  const paint = () => {
    const side = (pid, title, set) => h('button', { type: 'button', onclick: () => pickMember(title, people, me, pid, set) },
      avatar(g.members[pid], 'xl'), h('span', null, pid === me ? 'You' : g.members[pid].name));
    who.replaceChildren(
      side(f, 'Who paid?', (v) => { if (v === t) t = f; f = v; paint(); }),
      h('span.arrow', { 'aria-label': 'paid' }, icon('arrow-right')),
      side(t, 'Who got paid?', (v) => { if (v === f) f = t; t = v; paint(); }));
  };
  paint();
  const init = old?.a || a;
  const amt = h('input.big', { value: init ? formatInput(init, code) : '', placeholder: '0', inputMode: 'decimal', autocomplete: 'off', 'aria-label': 'Amount' });
  const done = sheet('Payment', () => h('form.expense', {
    id: 'pay', noValidate: true, onsubmit: (e) => {
      e.preventDefault();
      const v = parseAmount(amt.value, code);
      if (!v) { toast('Enter an amount'); amt.focus(); return; }
      commit(gid, (x) => x.tx({ id: old?.id || newId('t'), k: 'p', a: v, cur: code, r: old?.r || 1, d, from: f, to: t, n: old?.n, c: old?.c || Date.now(), cb: old ? old.cb : me }));
      done();
    },
  }, who, h('div.line.center', null, h('span.tile.cur', null, cur(code).sym.trim()), amt), dateChip(d, (v) => { d = v; })), {
    full: true,
    actions: (close) => [old ? iconBtn('trash', 'Delete', () => { close(); removeTx(gid, old.id); }) : null, saveBtn('pay')],
  });
}

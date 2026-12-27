// 记一笔 / 记还款 的表单
import {
  CURRENCIES, CATEGORIES, cur, cat, guessCategory, parseAmount, formatMoney, formatInput,
  splitExpense, toBase, members, isoDate, newId, isRepeatHead,
} from './core.js';
import { h, sheet, field, select, toast, dayText } from './ui.js';
import { getGroup, getMe, commit } from './store.js';

const curOptions = (g) => {
  const used = [g.meta.cur, ...new Set(Object.values(g.tx).map((t) => t.cur))];
  const codes = [...new Set([...used, ...CURRENCIES.map((c) => c.code)])];
  return codes.map((c) => [c, `${c} ${cur(c).name}`]);
};
const signed = (text, code) => {
  const s = String(text).trim();
  const neg = /^[-−]/.test(s);
  const v = parseAmount(s.replace(/^[-−+]/, ''), code);
  return v === null ? null : neg ? -v : v;
};
const fmtRate = (r) => String(Number(r.toPrecision(6)));

/** 取某天的汇率。那天还没有数据时用最近一天的，并把实际日期带回来。 */
async function fetchRate(from, to, date) {
  const f = from.toLowerCase();
  const t = to.toLowerCase();
  const tags = date >= '2024-03-02' && date < isoDate(new Date()) ? [date, 'latest'] : ['latest'];
  for (const tag of tags) {
    for (const u of [
      `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${tag}/v1/currencies/${f}.json`,
      `https://${tag}.currency-api.pages.dev/v1/currencies/${f}.json`,
    ]) {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
        if (!r.ok) continue;
        const j = await r.json();
        const rate = j?.[f]?.[t];
        if (rate > 0) return { rate, date: String(j.date) };
      } catch { /* 换下一个来源 */ }
    }
  }
  return null;
}

/** 金额 + 币种 + 汇率 这一组，两个表单共用。 */
function amountBlock(g, init, onUpdate) {
  const base = g.meta.cur;
  const st = { cur: init.cur, touched: !!init.r && init.cur !== base, date: init.d };
  let ticket = 0;
  const amt = h('input.amount-input.num', {
    id: 'amount', value: init.a ? formatInput(init.a, init.cur) : '', placeholder: '0', inputMode: 'decimal',
    autocomplete: 'off', required: true, 'aria-label': '金额', oninput: () => update(),
  });
  const code = select(curOptions(g), init.cur, (v) => { st.cur = v; st.touched = false; getRate(); update(); }, { 'aria-label': '币种', class: 'cur-select' });
  const rate = h('input.num', {
    value: st.touched ? fmtRate(init.r) : '', inputMode: 'decimal', autocomplete: 'off', 'aria-label': '汇率',
    oninput: () => { st.touched = true; note.textContent = ''; update(); },
  });
  const unit = h('span');
  const conv = h('span.conv');
  const note = h('p.hint');
  const row = h('div.rate-row', null, h('div.rate-line', null, unit, rate, h('span', null, base), conv), note);

  async function getRate() {
    if (st.cur === base || st.touched) return;
    const my = ++ticket;
    rate.value = '';
    note.textContent = '正在查汇率…';
    const got = await fetchRate(st.cur, base, st.date);
    if (my !== ticket || st.touched) return;
    if (got) {
      rate.value = fmtRate(got.rate);
      const [, m, d] = got.date.split('-').map(Number);
      note.textContent = `${m}月${d}日的参考汇率，可以改成你实际付的。`;
    } else note.textContent = '没查到汇率，请手动填。';
    update();
  }
  const read = () => {
    const a = parseAmount(amt.value, st.cur);
    const r = st.cur === base ? 1 : Number(rate.value);
    return { a, cur: st.cur, r: Number.isFinite(r) && r > 0 ? r : 0 };
  };
  function update() {
    const v = read();
    row.hidden = st.cur === base;
    unit.textContent = `1 ${st.cur} =`;
    conv.textContent = v.a && v.r ? `合 ${formatMoney(toBase(v.a, v.cur, base, v.r), base)}` : '';
    onUpdate();
  }
  return {
    el: h('div', null, h('div.amount-row', null, code, amt), row),
    input: amt, read, start() { update(); getRate(); },
    setDate(d) { st.date = d; getRate(); },
    check() {
      const v = read();
      if (v.a === null) {
        return cur(st.cur).dec ? '金额要填数字，最多两位小数。' : `${cur(st.cur).name}没有小数，请填整数金额。`;
      }
      if (v.a <= 0) return '金额要大于 0。';
      if (!v.r) return '还缺汇率。';
      if (toBase(v.a, v.cur, base, v.r) <= 0) return `换算成${cur(base).name}后不到最小单位，记不进去。`;
      return null;
    },
  };
}

const MODES = [['eq', '平分'], ['ex', '金额'], ['pct', '百分比'], ['sh', '份数'], ['adj', '加减']];
const MODE_HINT = {
  eq: '勾选参与的人，平均分。', ex: '直接写每个人该付多少。', pct: '每个人占百分之几，加起来是 100%。',
  sh: '按份数分，比如情侣算 2 份、一个人算 1 份。', adj: '先平分，再给某个人多加或减去一点。减去写负数。',
};

export function expenseForm(gid, txId) {
  const g = getGroup(gid);
  const old = txId ? g.tx[txId] : null;
  const me = getMe(gid);
  const today = isoDate(new Date());
  const id = old?.id || newId('t');
  const init = old || { a: 0, cur: g.meta.cur, d: today, cat: 'other', m: 'eq' };
  const people = members(g);
  if (old) {
    const used = new Set([...Object.keys(old.pay), ...Object.keys(old.s)]);
    for (const m of Object.values(g.members)) if (m.del && used.has(m.id)) people.push(m);
  }
  const nameOf = (p) => (p.id === me ? `${p.name}（你）` : p.name);

  // 每种拆分方式各记各的输入，来回切换不会丢
  const vals = { ex: {}, pct: {}, sh: {}, adj: {} };
  const on = {};
  for (const p of people) {
    on[p.id] = old ? p.id in old.s : !p.del;
    vals.sh[p.id] = '1';
  }
  if (old && old.m !== 'eq') {
    for (const p of people) {
      const v = old.s[p.id];
      vals[old.m][p.id] = !v ? (old.m === 'sh' ? '0' : '')
        : old.m === 'ex' ? formatInput(v, old.cur)
          : old.m === 'adj' ? (v < 0 ? '-' : '') + formatInput(Math.abs(v), old.cur)
            : formatInput(v, 'USD');
    }
  }
  let mode = init.m;
  let catId = init.cat;
  let catTouched = !!old;
  const payIds = old ? Object.keys(old.pay).filter((k) => old.pay[k]) : [me || people[0].id];
  let multi = payIds.length > 1;
  let payer = payIds[0];
  const payVals = {};
  if (multi) for (const k of payIds) payVals[k] = formatInput(old.pay[k], old.cur);

  sheet(old ? '修改账单' : '记一笔', (close) => {
    const err = h('p.error', { role: 'alert', hidden: true });
    const splitBox = h('div.split-list');
    const splitNote = h('p.split-note', { 'aria-live': 'polite' });
    const splitHint = h('p.hint');
    const payBox = h('div');
    const payNote = h('p.split-note');
    const outs = {};

    const amount = amountBlock(g, init, () => refresh());
    const title = h('input', {
      value: old?.t || '', placeholder: '比如 火锅、12 月房租', maxLength: 80, autocomplete: 'off', required: true,
      oninput: () => { if (!catTouched) { catId = guessCategory(title.value); paintCats(); } },
    });

    const cats = h('div.cats', { role: 'radiogroup', 'aria-label': '类别' }, CATEGORIES.map((c) =>
      h('label.cat-pick', { title: c.name },
        h('input', { type: 'radio', name: 'cat', value: c.id, onchange: () => { catId = c.id; catTouched = true; paintCats(); } }),
        h('span.stamp', { 'aria-hidden': 'true' }, c.glyph), h('span.vh', null, c.name))));
    const catName = h('span.cat-name');
    function paintCats() {
      for (const i of cats.querySelectorAll('input')) i.checked = i.value === catId;
      catName.textContent = cat(catId).name;
    }

    // --- 谁付的 ---
    function drawPay() {
      const sel = select([...people.map((p) => [p.id, nameOf(p)]), ['*', '几个人一起付']], multi ? '*' : payer, (v) => {
        multi = v === '*';
        if (!multi) payer = v;
        else if (!Object.values(payVals).some(Boolean)) {
          const { a, cur: c } = amount.read();
          if (a) payVals[payer] = formatInput(a, c);
        }
        drawPay(); refresh();
      });
      payBox.replaceChildren(field('谁付的', sel));
      if (multi) {
        payBox.append(h('div.split-list', null, people.map((p) => h('label.split-row', null,
          h('span.who', null, nameOf(p)),
          h('input.num', {
            value: payVals[p.id] || '', placeholder: '0', inputMode: 'decimal', autocomplete: 'off',
            oninput: (e) => { payVals[p.id] = e.target.value; refresh(); },
          })))), payNote);
      }
    }

    // --- 怎么分 ---
    const seg = h('div.seg', { role: 'radiogroup', 'aria-label': '怎么分' }, MODES.map(([v, t]) =>
      h('label', null, h('input', { type: 'radio', name: 'mode', value: v, checked: v === mode, onchange: () => { mode = v; drawSplit(); refresh(); } }), h('span', null, t))));
    function drawSplit() {
      splitHint.textContent = MODE_HINT[mode];
      const checks = mode === 'eq' || mode === 'adj';
      splitBox.replaceChildren(...people.map((p) => {
        const out = outs[p.id] = h('span.out');
        const parts = [];
        if (checks) {
          parts.push(h('input', { type: 'checkbox', checked: on[p.id], 'aria-label': `${p.name}参与分摊`, onchange: (e) => { on[p.id] = e.target.checked; if (box) box.disabled = !on[p.id]; refresh(); } }));
        }
        parts.push(h('span.who', null, nameOf(p)), out);
        let box = null;
        if (mode !== 'eq') {
          box = h('input.num', {
            value: vals[mode][p.id] || '', placeholder: '0', inputMode: mode === 'adj' ? 'text' : 'decimal', autocomplete: 'off',
            disabled: checks && !on[p.id], 'aria-label': `${p.name}的${MODES.find((m) => m[0] === mode)[1]}`,
            oninput: (e) => { vals[mode][p.id] = e.target.value; refresh(); },
          });
          parts.push(h('span.unit-box', null, box, mode === 'pct' ? h('span.unit', null, '%') : mode === 'sh' ? h('span.unit', null, '份') : null));
        }
        return h('label.split-row', null, parts);
      }));
    }

    function readSplit() {
      const { a, cur: c } = amount.read();
      const s = {};
      for (const p of people) {
        if (mode === 'eq') { if (on[p.id]) s[p.id] = 1; continue; }
        if (mode === 'adj' && !on[p.id]) continue;
        const raw = (vals[mode][p.id] || '').trim();
        const v = raw === '' ? 0 : mode === 'adj' ? signed(raw, c) : parseAmount(raw, mode === 'ex' ? c : 'USD');
        if (v === null) return { bad: `${p.name}那一格不是有效的数字。` };
        if (v || mode === 'adj') s[p.id] = v;
      }
      return { m: mode, s, res: splitExpense({ id, a: a || 0, m: mode, s }) };
    }
    function readPay() {
      const { a, cur: c } = amount.read();
      if (!multi) return { pay: { [payer]: a || 0 }, left: 0 };
      const pay = {};
      let sum = 0;
      for (const p of people) {
        const raw = (payVals[p.id] || '').trim();
        const v = raw ? parseAmount(raw, c) : 0;
        if (v === null) return { bad: `${p.name}付的金额不是有效的数字。` };
        if (v) { pay[p.id] = v; sum += v; }
      }
      return { pay, left: (a || 0) - sum };
    }
    const leftText = (left, c) => (left > 0 ? `还差 ${formatMoney(left, c)}` : `多了 ${formatMoney(-left, c)}`);
    function splitMessage(sp, c) {
      if (sp.bad) return sp.bad;
      const { error, left } = sp.res;
      if (error !== 'sum') return error;
      return mode === 'pct' ? (left > 0 ? `还差 ${left / 100}%` : `多了 ${-left / 100}%`) : leftText(left, c);
    }

    function refresh() {
      if (!splitBox.children.length) return;
      const { a, cur: c } = amount.read();
      const sp = readSplit();
      for (const p of people) {
        const v = sp.res?.owed?.[p.id];
        outs[p.id].textContent = a && v && mode !== 'ex' ? formatMoney(v, c) : '';
      }
      const msg = a ? splitMessage(sp, c) : null;
      splitNote.textContent = msg || '';
      fill.hidden = !(mode === 'ex' && a && sp.res?.left > 0);
      const py = readPay();
      payNote.textContent = multi && a ? (py.bad || (py.left ? leftText(py.left, c) : '')) : '';
      err.hidden = true;
    }
    const fill = h('button.link', {
      type: 'button', hidden: true,
      onclick: () => {
        const { cur: c } = amount.read();
        const left = readSplit().res.left;
        const blank = people.filter((p) => !p.del && !(vals.ex[p.id] || '').trim());
        const to = blank.length ? blank : people.filter((p) => !p.del);
        const { owed } = splitExpense({ id, a: left, m: 'eq', s: Object.fromEntries(to.map((p) => [p.id, 1])) });
        for (const p of to) vals.ex[p.id] = formatInput((parseAmount(vals.ex[p.id] || '0', c) || 0) + (owed[p.id] || 0), c);
        drawSplit(); refresh();
      },
    }, '剩下的平分给没填的人');

    const date = h('input', { type: 'date', value: init.d, required: true, onchange: () => amount.setDate(date.value || today) });
    const canRepeat = !old || !old.rep || isRepeatHead(g, old);
    const rep = select([['', '不重复'], ['w', '每周'], ['b', '每两周'], ['m', '每月']], canRepeat ? old?.rep || '' : '');
    const memo = h('textarea', { value: old?.n || '', rows: 2, maxLength: 500 });

    function fail(text, el) { err.textContent = text; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); el?.focus(); }

    const form = h('form.form', {
      noValidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        const bad = amount.check();
        if (bad) return fail(bad, amount.input);
        if (!title.value.trim()) return fail('写一下这笔钱花在哪了。', title);
        const { a, cur: c, r } = amount.read();
        const py = readPay();
        if (py.bad || py.left) return fail(py.bad || `付款人的金额加起来和总额对不上，${leftText(py.left, c)}。`);
        const sp = readSplit();
        const msg = splitMessage(sp, c);
        if (msg) return fail(sp.res?.error === 'sum' ? `每个人的份加起来和总额对不上，${msg}。` : msg);
        if (!date.value) return fail('选一个日期。', date);
        const tx = {
          id, k: 'e', t: title.value.trim(), a, cur: c, r, d: date.value, cat: catId, m: sp.m, s: sp.s, pay: py.pay,
          n: memo.value.trim(), c: old?.c || Date.now(), cb: old ? old.cb : me,
        };
        if (rep.value) {
          tx.rep = rep.value;
          if (rep.value === 'm') tx.ra = old?.ra && old.d === date.value ? old.ra : Number(date.value.slice(8));
        }
        commit(gid, (x) => x.tx(tx));
        close();
        toast(old ? '账单已保存' : `已记下 ${tx.t}`);
        return undefined;
      },
    },
    amount.el,
    field('内容', title),
    h('div.field', null, h('div.label-row', null, h('span.label', null, '类别'), catName), cats),
    payBox,
    h('div.field', null, h('span.label', null, '怎么分'), seg, splitHint, splitBox, h('div.split-foot', null, splitNote, fill)),
    h('div.two', null, field('日期', date), canRepeat ? field('重复', rep) : null),
    field('备注', memo),
    old ? h('p.hint', null, history(g, old)) : null,
    err,
    h('div.form-foot', null,
      h('button.primary', { type: 'submit' }, '保存'),
      old ? h('button.danger', { type: 'button', onclick: () => { close(); removeTx(gid, old.id); } }, '删除') : null));
    paintCats(); drawPay(); drawSplit(); amount.start();
    if (!old) amount.input.autofocus = true; // 对话框打开时光标直接落在金额上
    return form;
  });
}

function history(g, t) {
  const who = (id) => g.members[id]?.name || '有人';
  const at = (ms) => dayText(isoDate(new Date(ms))).md;
  let s = t.id.length > 11 ? `${dayText(t.d).md}自动生成的重复账单` : `${who(t.cb)}在${at(t.c)}添加`;
  if (t.ub && t.u > t.c + 1000) s += `，${who(t.ub)}在${at(t.u)}最后修改`;
  return s + '。';
}

export function removeTx(gid, id) {
  const g = getGroup(gid);
  const t = g.tx[id];
  const stops = isRepeatHead(g, t);
  commit(gid, (x) => x.tx({ ...t, del: 1 }));
  toast(t.k === 'p' ? '还款记录已删除' : stops ? `已删除 ${t.t}，之后不再重复` : `已删除 ${t.t}`, { label: '撤销', run: () => restoreTx(gid, id) });
}
export function restoreTx(gid, id) {
  const { del, ...t } = getGroup(gid).tx[id];
  commit(gid, (x) => x.tx(t));
}

export function paymentForm(gid, { txId, from, to, a } = {}) {
  const g = getGroup(gid);
  const old = txId ? g.tx[txId] : null;
  const me = getMe(gid);
  const people = members(g);
  if (old) for (const k of [old.from, old.to]) if (g.members[k]?.del) people.push(g.members[k]);
  const opts = people.map((p) => [p.id, p.id === me ? `${p.name}（你）` : p.name]);
  const init = old || { a: a || 0, cur: g.meta.cur, d: isoDate(new Date()) };
  const f0 = old?.from || from || me || people[0].id;
  const t0 = old?.to || to || people.find((p) => p.id !== f0).id;

  sheet(old ? '修改还款' : '记还款', (close) => {
    const err = h('p.error', { role: 'alert', hidden: true });
    const amount = amountBlock(g, init, () => { err.hidden = true; });
    const fromSel = select(opts, f0, () => { err.hidden = true; });
    const toSel = select(opts, t0, () => { err.hidden = true; });
    const date = h('input', { type: 'date', value: init.d, required: true, onchange: () => amount.setDate(date.value || init.d) });
    const memo = h('input', { value: old?.n || '', maxLength: 200, placeholder: '比如 Zelle、微信、现金', autocomplete: 'off' });
    const fail = (t) => { err.textContent = t; err.hidden = false; };
    const form = h('form.form', {
      noValidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        const bad = amount.check();
        if (bad) return fail(bad);
        if (fromSel.value === toSel.value) return fail('付款人和收款人不能是同一个人。');
        if (!date.value) return fail('选一个日期。');
        const v = amount.read();
        commit(gid, (x) => x.tx({
          id: old?.id || newId('t'), k: 'p', ...v, d: date.value, from: fromSel.value, to: toSel.value,
          n: memo.value.trim(), c: old?.c || Date.now(), cb: old ? old.cb : me,
        }));
        close();
        toast(old ? '还款已保存' : `已记下 ${g.members[fromSel.value].name} 还给 ${g.members[toSel.value].name}`);
        return undefined;
      },
    },
    h('p.hint', null, '这里只记账，不会真的转钱。'),
    h('div.two', null, field('谁还', fromSel), field('还给谁', toSel)),
    amount.el,
    h('div.two', null, field('日期', date), field('备注', memo)),
    old ? h('p.hint', null, history(g, old)) : null,
    err,
    h('div.form-foot', null,
      h('button.primary', { type: 'submit' }, '保存'),
      old ? h('button.danger', { type: 'button', onclick: () => { close(); removeTx(gid, old.id); } }, '删除') : null));
    amount.start();
    return form;
  });
}

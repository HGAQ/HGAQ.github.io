// 从 Splitwise 导入：选导出的表格（或从别的 App 分享过来），核对，建成新群组；导过的就更新原来那个
import { h, icon, avatar, sheet, toast } from './ui.js?v=10';
import * as store from './store.js?v=10';
import { fetchRate, fmtRate } from './form.js?v=10';
import { findEvens } from './core.js?v=10';
import { readSplitwise, buildGroup, planUpdate, findSource } from './splitwise.js?v=10';

const some = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** onDone(id)：导入完成后去哪。 */
export function importSplitwise(onDone) {
  const file = h('input', { type: 'file', class: 'vh', tabIndex: -1, 'aria-label': 'Splitwise file' });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    const data = f.size < 2e7 ? readSplitwise(await f.text(), f.name) : null;
    if (!data) { toast("This isn't a Splitwise export"); return; }
    close();
    open(data, onDone);
  });
  const step = (name, title, text) => h('li', null, h('span.step', null, icon(name)), h('span', null, h('b', null, title), text));
  const close = sheet('Import from Splitwise', () => h('div.fields', null,
    h('p.muted', null, 'Export the group in Splitwise first:'),
    h('ul.steps', null,
      step('device-mobile', 'App', 'Open the group, swipe the top menu to the end, tap Export.'),
      step('desktop', 'Website', 'Open the group, click the gear, then Export as spreadsheet.')),
    h('button.primary.pick', { type: 'button', onclick: () => file.click() }, icon('file-csv'), 'Choose the file'), file));
}

/** 导过的文件更新原来的群组，新文件建新群组。 */
function open(data, onDone) {
  const plan = findSource(data, store.allGroups());
  if (!plan) review(data, onDone);
  else if (plan.fresh.length || plan.gone.length) update(data, plan, onDone);
  else { onDone(plan.g.id); toast(`${plan.g.meta.name} is up to date`); }
}

/** 从 Splitwise 直接分享过来的内容。分享的是这个 App 自己的群组链接时，返回链接里 # 后面的部分。 */
export async function importShared(onDone) {
  let got;
  try {
    const box = await caches.open('split-shared');
    got = await (await box.match('shared'))?.json();
    await box.delete('shared');
  } catch { /* 当作什么都没收到 */ }
  if (!got) return null;
  const link = /\/split\/(#\/(?:join|g|import)\/\S+)/.exec(got.note)?.[1];
  if (link && !got.text) return link;
  const data = readSplitwise(got.text || got.note, got.name);
  if (data) { open(data, onDone); return null; }
  importSplitwise(onDone);
  toast(got.text ? "This isn't a Splitwise export" : 'Share the exported file, not the link');
  return null;
}

const rateInputs = (foreign, base) => {
  const rates = Object.fromEntries(foreign.map((c) => [c, h('input.num', { inputMode: 'decimal', autocomplete: 'off', placeholder: 'Rate', 'aria-label': `Rate for ${c}` })]));
  for (const c of foreign) fetchRate(c, base, new Date().toISOString().slice(0, 10)).then((r) => { if (r && !rates[c].value) rates[c].value = fmtRate(r); });
  return {
    rows: foreign.map((c) => h('label.with-icon.rate-in', null, h('span', null, `1 ${c} =`), rates[c], h('span', null, base))),
    /** 有一个没填好就提示并返回 null */
    read() {
      const r = {};
      for (const c of foreign) {
        r[c] = Number(rates[c].value);
        if (!(r[c] > 0 && Number.isFinite(r[c]))) { toast(`Enter a rate for ${c}`); rates[c].focus(); return null; }
      }
      return r;
    },
  };
};
const line = (cls, ic, text) => h('li', { class: cls }, icon(ic), h('span', null, text));

function update(data, plan, onDone) {
  const { g, fresh, gone } = plan;
  const base = g.meta.cur;
  // 这个群组里用过的汇率接着用，没用过的币种才问
  const known = Object.fromEntries(Object.values(g.tx).filter((t) => t.k !== 's' && t.cur !== base).sort((a, b) => a.c - b.c).map((t) => [t.cur, t.r]));
  const rates = rateInputs([...new Set(fresh.map((t) => t.cur))].filter((c) => c !== base && !known[c]), base);
  const close = sheet(`Update ${g.meta.name}`, () => h('form.fields', {
    id: 'upd', noValidate: true, onsubmit: (e) => {
      e.preventDefault();
      const r = rates.read();
      if (!r) return;
      close();
      const p = planUpdate(store.getGroup(g.id), data, { ...known, ...r });
      store.commit(g.id, (x) => {
        p.extra.forEach(x.member);
        p.fresh.forEach(x.auto);
        p.gone.forEach((t) => x.auto({ ...t, del: 1 }));
        findEvens(x.g).forEach(x.auto);
      });
      onDone(g.id);
      toast(`Added ${some(p.fresh.length, 'bill')}`);
    },
  },
  rates.rows,
  h('ul.checks', null,
    line('pos', 'plus', some(fresh.length, 'new bill')),
    gone.length ? line('neg', 'trash', `${some(gone.length, 'bill')} changed or deleted in Splitwise`) : null,
    line('muted', 'check', `${some(plan.same, 'bill')} already here`)),
  h('button.textual', { type: 'button', onclick: () => { close(); review(data, onDone); } }, 'Import as a new group')),
  { actions: () => h('button.save', { type: 'submit', form: 'upd' }, 'Update') });
}

function review(data, onDone) {
  const base = data.currencies[0];
  const foreign = data.currencies.slice(1);
  let me = data.people.indexOf(store.myName());
  const name = h('input', { value: data.name, placeholder: 'Group name', maxLength: 60, autocomplete: 'off', 'aria-label': 'Group name' });
  const rates = rateInputs(foreign, base);
  const payments = data.rows.filter((r) => r.pay).length;
  const bills = data.rows.length - payments;
  const close = sheet('Import from Splitwise', () => h('form.fields', {
    id: 'imp', noValidate: true, onsubmit: (e) => {
      e.preventDefault();
      if (!name.value.trim()) { toast('Name the group'); name.focus(); return; }
      if (me < 0) { toast('Pick who you are'); return; }
      const r = rates.read();
      if (!r) return;
      const { group, ids } = buildGroup(data, { name: name.value.trim(), base, rates: r });
      store.setMyName(data.people[me]);
      store.addGroup(group, ids[me]);
      if (store.cloudReady) store.enableCloud(group.id);
      close();
      onDone(group.id);
      toast(`Imported ${some(bills, 'expense')}`);
    },
  },
  h('label.with-icon', null, icon('pencil-simple'), name),
  h('div.pick-me', { role: 'radiogroup', 'aria-label': 'Who are you?' }, h('p', null, 'Who are you?'), h('div', null, data.people.map((n, i) => h('label', null,
    h('input', { type: 'radio', name: 'me', checked: i === me, 'aria-label': n, onchange: () => { me = i; } }), avatar({ id: `i${i}`, name: n }, `xl a${i % 8}`), h('span', null, n))))),
  rates.rows,
  h('ul.checks', null,
    line('', 'receipt', [some(bills, 'expense'), payments ? `, ${some(payments, 'payment')}` : '']),
    data.matched ? line('pos', 'check-circle', 'Balances match Splitwise') : null,
    data.matched === false ? line('neg', 'warning', "Balances don't match Splitwise. Check after importing.") : null,
    data.bad ? line('neg', 'warning', `${some(data.bad, 'row')} can't be read${data.unknown.length ? ` (${data.unknown.join(', ')} isn't supported)` : ''}`) : null,
    data.zero ? line('muted', 'x', `${some(data.zero, 'row')} skipped, nobody owes anything`) : null)),
  { actions: () => h('button.save', { type: 'submit', form: 'imp' }, 'Import') });
}

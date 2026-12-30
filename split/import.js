// 从 Splitwise 导入：选导出的表格，核对，建成一个新群组
import { h, icon, avatar, sheet, toast } from './ui.js?v=9';
import * as store from './store.js?v=9';
import { fetchRate, fmtRate } from './form.js?v=9';
import { readSplitwise, buildGroup } from './splitwise.js?v=9';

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
    review(data, onDone);
  });
  const step = (name, title, text) => h('li', null, h('span.step', null, icon(name)), h('span', null, h('b', null, title), text));
  const close = sheet('Import from Splitwise', () => h('div.fields', null,
    h('p.muted', null, 'Export the group in Splitwise first:'),
    h('ul.steps', null,
      step('device-mobile', 'App', 'Open the group, swipe the top menu to the end, tap Export.'),
      step('desktop', 'Website', 'Open the group, click the gear, then Export as spreadsheet.')),
    h('button.primary.pick', { type: 'button', onclick: () => file.click() }, icon('file-csv'), 'Choose the file'), file));
}

function review(data, onDone) {
  const base = data.currencies[0];
  const foreign = data.currencies.slice(1);
  let me = data.people.indexOf(store.myName());
  const name = h('input', { value: data.name, placeholder: 'Group name', maxLength: 60, autocomplete: 'off', 'aria-label': 'Group name' });
  const rates = Object.fromEntries(foreign.map((c) => [c, h('input.num', { inputMode: 'decimal', autocomplete: 'off', placeholder: 'Rate', 'aria-label': `Rate for ${c}` })]));
  for (const c of foreign) fetchRate(c, base, new Date().toISOString().slice(0, 10)).then((r) => { if (r && !rates[c].value) rates[c].value = fmtRate(r); });
  const payments = data.rows.filter((r) => r.pay).length;
  const bills = data.rows.length - payments;
  const line = (cls, ic, text) => h('li', { class: cls }, icon(ic), h('span', null, text));
  const close = sheet('Import from Splitwise', () => h('form.fields', {
    id: 'imp', noValidate: true, onsubmit: (e) => {
      e.preventDefault();
      if (!name.value.trim()) { toast('Name the group'); name.focus(); return; }
      if (me < 0) { toast('Pick who you are'); return; }
      const r = {};
      for (const c of foreign) {
        r[c] = Number(rates[c].value);
        if (!(r[c] > 0 && Number.isFinite(r[c]))) { toast(`Enter a rate for ${c}`); rates[c].focus(); return; }
      }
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
  foreign.map((c) => h('label.with-icon.rate-in', null, h('span', null, `1 ${c} =`), rates[c], h('span', null, base))),
  h('ul.checks', null,
    line('', 'receipt', [some(bills, 'expense'), payments ? `, ${some(payments, 'payment')}` : '']),
    data.matched ? line('pos', 'check-circle', 'Balances match Splitwise') : null,
    data.matched === false ? line('neg', 'warning', "Balances don't match Splitwise. Check after importing.") : null,
    data.bad ? line('neg', 'warning', `${some(data.bad, 'row')} can't be read${data.unknown.length ? ` (${data.unknown.join(', ')} isn't supported)` : ''}`) : null,
    data.zero ? line('muted', 'x', `${some(data.zero, 'row')} skipped, nobody owes anything`) : null)),
  { actions: () => h('button.save', { type: 'submit', form: 'imp' }, 'Import') });
}

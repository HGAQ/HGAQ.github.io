// 登录、建账号、改密码的面板
import { h, icon, iconBtn, sheet, toast } from './ui.js?v=11';
import * as acc from './account.js?v=11';

const OFFLINE = "You're offline. Try again later.";

/** 密码框，右边的眼睛可以显示出来核对。 */
function passField(props) {
  const inp = h('input', { type: 'password', name: 'password', maxLength: 200, 'aria-label': 'Password', placeholder: 'Password', ...props });
  const eye = iconBtn('eye', 'Show password', () => {
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    eye.replaceChildren(icon(show ? 'eye-slash' : 'eye'));
    eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });
  return { inp, row: h('div.with-icon', null, icon('lock-simple'), inp, eye) };
}

/** 算密码要一小会儿，期间按钮转圈、不能再按。 */
async function during(btn, run) {
  const label = [...btn.childNodes];
  btn.disabled = true;
  btn.replaceChildren(h('span.spin.small', { role: 'status', 'aria-label': 'Working' }));
  try { return await run(); } finally { btn.disabled = false; btn.replaceChildren(...label); }
}

/** 出错的原因写在按钮上方，不用会挡住输入框的提示条。 */
function errorLine() {
  const el = h('p.hint.neg', { role: 'alert', hidden: true });
  return { el, show(text) { el.hidden = !text; el.replaceChildren(...(text ? [icon('warning'), text] : [])); } };
}

const warn = () => h('p.hint', null, icon('warning'), "A forgotten password can't be reset by email. Save it in your phone.");

export function accountSheet(redraw, creating = false) {
  if (acc.account()) { signedIn(redraw); return; }
  let make = creating;
  const user = h('input', { name: 'username', maxLength: 40, autocomplete: 'username', autocapitalize: 'none', spellcheck: false, placeholder: 'Username', 'aria-label': 'Username' });
  const pass = passField();
  const btn = h('button.primary.pick', { type: 'submit' });
  const hint = warn();
  const err = errorLine();
  const paint = () => {
    pass.inp.autocomplete = make ? 'new-password' : 'current-password';
    btn.textContent = make ? 'Create account' : 'Sign in';
    hint.hidden = !make;
    err.show('');
  };
  paint();
  const tab = (v, text) => h('label', null, h('input', { type: 'radio', name: 'mode', checked: make === v, 'aria-label': text, onchange: () => { make = v; paint(); } }), h('span', null, text));
  const close = sheet('Account', () => h('form.fields', {
    noValidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const [u, p] = [user.value, pass.inp.value];
      const bad = make ? acc.weak(u, p) : !u.trim() ? 'Enter a username' : !p ? 'Enter your password' : null;
      err.show(bad);
      if (bad) { (u.trim() ? pass.inp : user).focus(); return; }
      const r = await during(btn, () => (make ? acc.signUp(u, p) : acc.signIn(u, p)));
      if (r === 'ok') { close(); redraw(); toast(make ? 'Account created' : 'Signed in'); return; }
      err.show(r === 'offline' ? OFFLINE : 'Wrong username or password');
    },
  },
  h('div.seg.flat', { role: 'radiogroup', 'aria-label': 'Account' }, tab(false, 'Sign in'), tab(true, 'Create account')),
  h('div.with-icon', null, icon('user-circle'), user), pass.row, err.el, hint, btn));
}

function signedIn(redraw) {
  const a = acc.account();
  const n = acc.savedCount();
  const close = sheet('Account', () => h('div.fields', null,
    h('div.who-am-i', null, h('span.avatar.xl', { class: 'a3', 'aria-hidden': 'true' }, [...a.user][0].toUpperCase()), h('b', null, a.user),
      h('span.muted', null, `${n} group${n === 1 ? '' : 's'} saved`)),
    h('button.wide', { type: 'button', onclick: () => { close(); newPassword(redraw); } }, icon('key'), 'Change password'),
    h('button.wide.neg', {
      type: 'button', onclick: async (e) => {
        const b = e.currentTarget;
        if (!b.dataset.sure) { b.dataset.sure = 1; b.lastChild.data = 'Removes groups from this device. Tap again.'; return; }
        if (await during(b, acc.signOut)) { close(); redraw(); toast('Signed out'); } else toast(OFFLINE);
      },
    }, icon('sign-out'), 'Sign out')));
}

function newPassword(redraw) {
  const a = acc.account();
  const pass = passField({ autocomplete: 'new-password', placeholder: 'New password', 'aria-label': 'New password', autofocus: true });
  const btn = h('button.primary.pick', { type: 'submit' }, 'Change password');
  const err = errorLine();
  const close = sheet('Change password', () => h('form.fields', {
    noValidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const bad = acc.weak(a.user, pass.inp.value);
      err.show(bad);
      if (bad) { pass.inp.focus(); return; }
      const r = await during(btn, () => acc.changePassword(pass.inp.value));
      if (r !== 'ok') { err.show(OFFLINE); return; }
      close(); redraw();
      toast('Password changed. Sign in again on your other devices.');
    },
  }, h('input', { type: 'text', name: 'username', autocomplete: 'username', value: a.user, hidden: true }), pass.row, err.el, warn(), btn));
}

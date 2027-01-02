// 小工具：建节点、图标、头像、提示条、面板。
// 所有来自用户的文字都走 textContent，不拼 HTML。
import { formatMoney } from './core.js?v=11';
import { ICONS } from './icons.js?v=11';

const SVG = 'http://www.w3.org/2000/svg';

export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k in el && !['list', 'form', 'type', 'role'].includes(k) && !k.startsWith('aria')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

/** 建 SVG 节点，用法同 h。 */
export function svg(tag, props, ...kids) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, typeof v === 'number' ? +v.toFixed(2) : v);
  }
  el.append(...kids.flat(2));
  return el;
}

export function icon(name) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 256 256');
  s.setAttribute('class', 'icon');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', ICONS[name]);
  s.append(p);
  return s;
}

/** 只有图标的按钮，label 给读屏和悬停提示用。 */
export const iconBtn = (name, label, onclick, props) =>
  h('button.icon-btn', { type: 'button', 'aria-label': label, title: label, onclick, ...props }, icon(name));

/** 彩色方块图标：类别、群组类型。 */
export const tile = (iconName, color, cls = '') => h('span.tile', { class: `c-${color} ${cls}` }, icon(iconName));

const colors = new Map();
/** 按加入的先后分头像颜色，八个人以内不会重样。 */
export function assignColors(g) {
  Object.values(g.members).sort((a, b) => a.c - b.c || (a.id < b.id ? -1 : 1)).forEach((m, i) => colors.set(m.id, i % 8));
}
export const colorOf = (id) => colors.get(id) || 0;
/** 名字首字的圆头像。 */
export function avatar(m, cls = '') {
  return h('span.avatar', { class: `a${colorOf(m.id)} ${cls}`, 'aria-hidden': 'true' }, [...(m.name || '?')][0].toUpperCase());
}

export const money = (minor, code, cls = '') => h('span.num', { class: cls }, formatMoney(minor, code));

const toasts = document.getElementById('toasts');
export function toast(text, action) {
  const el = h('div.toast', null, h('span', null, text));
  const close = () => el.remove();
  if (action) el.append(h('button', { type: 'button', onclick: () => { close(); action.run(); } }, action.label));
  // 面板打开时页面其余部分点不到，提示条要放进面板里
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(toasts);
  toasts.replaceChildren(el);
  setTimeout(close, action ? 7000 : 2600);
}

/** 打开一个面板。build(close) 返回内容；actions(close) 返回标题栏右边的按钮。 */
export function sheet(title, build, { full = false, actions, onclose } = {}) {
  const dlg = h('dialog.sheet', { class: full ? 'full' : '', 'aria-label': title });
  let closed = false;
  const gone = () => {
    if (closed) return;
    closed = true;
    if (dlg.contains(toasts)) { toasts.replaceChildren(); document.body.append(toasts); }
    dlg.remove();
    onclose?.();
  };
  const close = () => { dlg.close(); gone(); };
  dlg.addEventListener('close', gone); // 按 Esc 或手机返回键关掉时
  // 点面板外面的暗处关掉；填表的整屏面板除外，免得误触丢内容
  if (!full) dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  const body = build(close, dlg);
  dlg.append(h('header', null, iconBtn('x', 'Close', close), h('h2', null, title), h('span.right', null, actions?.(close))), body);
  document.body.append(dlg);
  dlg.showModal();
  return close;
}

export function select(options, value, onchange, props) {
  const el = h('select', { onchange: (e) => onchange?.(e.target.value), ...props },
    options.map(([v, t]) => h('option', { value: v }, t)));
  el.value = value;
  return el;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 往下走旧办法 */ }
  const ta = h('textarea', { value: text, class: 'offscreen' });
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

export function dayText(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const name = (month) => new Date(y, m - 1, d).toLocaleDateString('en-US', { month });
  return { m: name('short'), d: String(d), md: `${name('short')} ${d}`, full: `${name('short')} ${d}, ${y}`, ym: y === new Date().getFullYear() ? name('long') : `${name('long')} ${y}` };
}

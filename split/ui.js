// 小工具：建节点、提示条、对话框、钞票花纹。
// 所有来自用户的文字都走 textContent，不拼 HTML。
import { formatPlain, cur, hash } from './core.js';

const SVG = 'http://www.w3.org/2000/svg';

export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k in el && !['list', 'form', 'type', 'role'].includes(k) && !k.startsWith('aria')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

/** 金额：数字用 Besley，货币符号小一号。sign 为真时正数带加号。 */
export function money(minor, code, { sign = false, cls = '' } = {}) {
  const s = minor < 0 ? '−' : sign && minor > 0 ? '+' : '';
  return h('span.num', { class: cls }, s, h('span.sym', null, cur(code).sym), formatPlain(Math.abs(minor), code));
}

const toasts = document.getElementById('toasts');
export function toast(text, action) {
  const el = h('div.toast', null, h('span', null, text));
  const close = () => el.remove();
  if (action) el.append(h('button', { type: 'button', onclick: () => { close(); action.run(); } }, action.label));
  // 对话框打开时页面其余部分点不到，提示条要放进对话框里
  (document.querySelector('dialog[open]') || document.body).append(toasts);
  toasts.replaceChildren(el);
  setTimeout(close, action ? 8000 : 3500);
}

/** 打开一个对话框。build(close) 返回内容节点。 */
export function sheet(title, build, { wide = false } = {}) {
  const dlg = h('dialog.sheet', { class: wide ? 'wide' : '' });
  dlg.setAttribute('aria-label', title);
  const close = () => { dlg.close(); };
  dlg.addEventListener('close', () => {
    if (dlg.contains(toasts)) document.body.append(toasts);
    dlg.remove();
  });
  dlg.append(
    h('header.sheet-head', null,
      h('h2', null, title),
      h('button.icon-btn', { type: 'button', 'aria-label': '关闭', onclick: close }, icon('x'))),
  );
  dlg.append(build(close, dlg));
  document.body.append(dlg);
  dlg.showModal();
  return { dlg, close };
}

export function field(label, control, hint) {
  const id = control.id || (control.id = 'f' + Math.random().toString(36).slice(2, 9));
  return h('div.field', null, h('label', { htmlFor: id }, label), control, hint || null);
}

export function select(options, value, onchange, props) {
  const el = h('select', { onchange: (e) => onchange?.(e.target.value), ...props },
    options.map(([v, t]) => h('option', { value: v }, t)));
  el.value = value;
  return el;
}

const PATHS = {
  x: 'M5 5l10 10M15 5L5 15',
  back: 'M12.5 4.5L7 10l5.5 5.5',
  plus: 'M10 4v12M4 10h12',
  gear: 'M4 6h7M15 6h1M4 14h1M9 14h7M13 4v4M7 12v4',
  share: 'M10 12.5V3.5M6.5 6.5L10 3l3.5 3.5M4.5 10v6h11v-6',
};
export function icon(name) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 20 20');
  s.setAttribute('class', 'icon');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', PATHS[name]);
  s.append(p);
  return s;
}

/** 钞票上的扭索花纹。花瓣数、起伏和相位由群组编号决定，每个群组的都不一样。 */
export function rosette(seed) {
  const n = hash(seed);
  const petals = 6 + (n % 8);
  const inner = 3 + ((n >>> 4) % 5);
  const amp = 0.1 + ((n >>> 8) % 10) / 100;
  const twist = 0.25 + ((n >>> 12) % 10) / 14;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '-100 -100 200 200');
  svg.setAttribute('class', 'rosette');
  svg.setAttribute('aria-hidden', 'true');
  const ring = (R, k, a, phase) => {
    let d = '';
    const steps = 240;
    for (let i = 0; i < steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const r = R * (1 + a * Math.cos(k * t + phase));
      d += (i ? 'L' : 'M') + (r * Math.cos(t)).toFixed(1) + ' ' + (r * Math.sin(t)).toFixed(1);
    }
    return d + 'Z';
  };
  let d = '';
  for (let i = 0; i < 9; i++) d += ring(62 + i * 3, petals, amp, i * twist) + ring(62 + i * 3, petals, amp, -i * twist);
  for (let i = 0; i < 7; i++) d += ring(20 + i * 4, inner, 0.22, i * twist * 1.4);
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', d);
  svg.append(p);
  return svg;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 往下走旧办法 */ }
  const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
  (document.querySelector('dialog[open]') || document.body).append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

export function download(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

const WEEK = '日一二三四五六';
export function dayText(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { md: `${m}月${d}日`, week: '周' + WEEK[new Date(y, m - 1, d).getDay()], ym: `${y}年${m}月`, day: d };
}

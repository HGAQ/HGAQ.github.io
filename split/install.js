// 装成手机 App：浏览器肯弹安装框就直接弹，不肯就按浏览器一步步教
import { h, icon, iconBtn, sheet, copyText, toast } from './ui.js?v=11';
import * as store from './store.js?v=11';

const ua = navigator.userAgent;
export const isApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const android = /android/i.test(ua);
const inside = /MicroMessenger|QQ\/|Weibo|DingTalk|Lark|FBAN|FBAV|Instagram|Line\/|; wv\)/i.test(ua); // 聊天软件里打开的，装不了
let ask = null;
let has = false; // 已经装过了
let changed = () => {};
let onAsk = null;

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e; has = false; onAsk?.(); changed(); });
addEventListener('appinstalled', () => { ask = null; has = true; changed(); });
navigator.getInstalledRelatedApps?.().then((list) => { if (list.length) { has = true; changed(); } }).catch(() => {});

export const onInstallChange = (fn) => { changed = fn; };
export const canInstall = () => !isApp && !has && (!!ask || iOS || android);

/** 页面顶上的提示条，关掉后不再出现（首页底部还留着入口）。 */
export const installBar = () => (canInstall() && !store.barHidden()
  ? h('div.install-bar', null, h('img', { src: 'icon.svg', alt: '', width: 36, height: 36 }), h('span.grow', null, 'Get the Split app'),
    h('button.small-btn', { type: 'button', onclick: install }, 'Install'), iconBtn('x', 'Hide', store.hideBar))
  : null);

export async function install() {
  if (!ask) { guide(); return; }
  const e = ask;
  ask = null;
  await e.prompt();
  changed();
}

const LAST = ['plus-square', 'Tap Add to Home Screen'];
function steps() {
  if (inside) return [['dots-three', 'Tap the menu in the corner'], ['globe', `Open this page in ${iOS ? 'Safari' : 'Chrome'}`], ['download-simple', 'Tap Install there']];
  if (iOS) {
    if (/CriOS|FxiOS|EdgiOS/.test(ua)) return [['export', 'Tap Share next to the address'], LAST, ['check', 'Tap Add']];
    return [['dots-three', 'Tap ⋯ if you see it'], ['export', 'Tap Share'], LAST, ['check', 'Tap Add']];
  }
  if (/SamsungBrowser/.test(ua)) return [['list', 'Tap the menu at the bottom right'], ['plus-square', 'Tap Add page to, then Home screen'], ['check', 'Tap Add']];
  return [['dots-three-vertical', 'Tap the menu at the top right'], ['plus-square', 'Tap Add to Home screen'], ['check', 'Tap Install']];
}

function guide() {
  if (iOS && !inside) carryGroups();
  const body = h('div.fields');
  const close = sheet('Install app', () => body, { onclose: () => { onAsk = null; } });
  const draw = () => body.replaceChildren(
    ask ? h('button.primary.pick', { type: 'button', onclick: () => { close(); install(); } }, icon('download-simple'), 'Install')
      : h('ol.steps', null, steps().map(([name, text]) => h('li', null, h('span.step', null, icon(name)), h('b', null, text)))),
    inside ? h('button.wide', { type: 'button', onclick: async () => toast((await copyText(location.href)) ? 'Link copied' : location.href) }, icon('copy'), 'Copy link') : '');
  onAsk = draw; // 看步骤的时候浏览器同意弹框了，就换成按钮
  draw();
}

/**
 * iPhone 上装好的 App 和浏览器不共用存储，打开会是空的。所以先把群组编号放进地址，
 * 再去掉 manifest（它会让 App 总从空白首页打开），这样添加的就是带着群组的地址。
 */
function carryGroups() {
  const ids = store.allGroups().filter((g) => store.isCloud(g.id)).map((g) => `${g.id}~${store.getMe(g.id) || ''}`);
  if (!ids.length) return;
  history.replaceState(null, '', `#/all/${ids.join(',')}`);
  document.querySelector('link[rel=manifest]')?.remove();
}

/** 装好的 App 第一次打开 #/all/…：把群组都加进来。没网就留到下次。 */
export async function moveIn(list) {
  if (!isApp || store.hasMoved()) return;
  let ok = true;
  for (const item of list.split(',')) {
    const [, id, me] = /^(g[0-9a-z]+)~?(m[0-9a-z]+)?/.exec(item) || [];
    if (!id) continue;
    const r = await store.joinCloud(id);
    if (r === 'offline') ok = false;
    if (r === 'ok' && me) { store.setMe(id, me); if (!store.myName()) store.setMyName(store.getGroup(id).members[me]?.name || ''); }
  }
  if (ok) store.setMoved();
}
if (isApp) navigator.storage?.persist?.().catch(() => {}); // 请浏览器别在空间不够时清掉账本

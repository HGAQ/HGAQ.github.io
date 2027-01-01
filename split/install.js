// 装成手机 App：安卓直接弹安装框，iPhone 只能由用户自己从分享菜单添加
import { h, icon, sheet } from './ui.js?v=10';
import * as store from './store.js?v=10';

export const isApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let ask = null;
let changed = () => {};

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e; changed(); });
addEventListener('appinstalled', () => { ask = null; changed(); });
export const onInstallChange = (fn) => { changed = fn; };
export const canInstall = () => !isApp && (!!ask || iOS);

export async function install() {
  if (!ask) { onPhone(); return; }
  const e = ask;
  ask = null;
  await e.prompt();
  changed();
}

/**
 * iPhone 上装好的 App 和浏览器不共用存储，打开会是空的。所以先把群组编号放进地址，
 * 再去掉 manifest（它会让 App 总从空白首页打开），这样添加的就是带着群组的地址。
 */
function onPhone() {
  const ids = store.allGroups().filter((g) => store.isCloud(g.id)).map((g) => `${g.id}~${store.getMe(g.id) || ''}`);
  if (ids.length) {
    history.replaceState(null, '', `#/all/${ids.join(',')}`);
    document.querySelector('link[rel=manifest]')?.remove();
  }
  const step = (name, text) => h('li', null, h('span.step', null, icon(name)), h('b', null, text));
  sheet('Install app', () => h('div.fields', null, h('ul.steps', null,
    step('export', 'Tap Share in your browser'),
    step('plus-square', 'Choose Add to Home Screen'))));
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

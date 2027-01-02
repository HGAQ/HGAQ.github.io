// 账号：用户名 + 密码，换手机或清了浏览器以后，登录就能找回所有群组。
// 没有登录服务器。用户名和密码在本机算出两样东西：一个存放位置（a 开头的编号）和一把加密钥匙；
// 云端那个位置上只有加密后的群组清单，密码不会离开设备，所以忘了也没法用邮箱找回。
// 已登录的设备可以直接设新密码，旧密码随之作废。
import * as store from './store.js?v=11';

const KEY = 'aa:acct';
const ROUNDS = 600000;
const enc = new TextEncoder();
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const readLocal = () => {
  try { const a = JSON.parse(localStorage.getItem(KEY)); return a && a.id && a.key && a.g ? a : null; } catch { return null; }
};
const writeLocal = (a) => { try { if (a) localStorage.setItem(KEY, JSON.stringify(a)); else localStorage.removeItem(KEY); } catch { /* 存不下时首页会另外提示 */ } };

let acct = readLocal(); // { user, id, key, g: { 群组编号: { m: 我是谁, u: 时间, x: 已退出 } } }
let tell = () => {};
/** 账号在别处改了密码、这里被迫退出时通知界面。 */
export const onSignedOut = (fn) => { tell = fn; };
export const account = () => acct;
export const savedCount = () => Object.values(acct?.g || {}).filter((e) => !e.x).length;

const cleanUser = (s) => s.normalize('NFKC').trim().toLowerCase();

/** 新密码太容易猜时，说明哪里不行。云端没法限制别人试密码，只能靠密码本身够强。 */
export function weak(user, pass) {
  if ([...cleanUser(user)].length < 2) return 'Enter a username';
  if (pass.length < 8 || /^\d+$/.test(pass) || new Set(pass).size < 4) return 'Use at least 8 characters, not just numbers';
  if (pass.toLowerCase().includes(cleanUser(user))) return "Don't put your username in the password";
  return null;
}

async function derive(user, pass) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`hgaq-split-1:${cleanUser(user)}`), iterations: ROUNDS }, base, 256);
  const hk = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveBits']);
  const part = (info, bits) => crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: enc.encode(info) }, hk, bits);
  const id = [...new Uint8Array(await part('place', 160))].map((x) => x.toString(16).padStart(2, '0')).join('');
  return { id: `a${id}`, key: b64(await part('key', 256)) };
}

const aes = (key) => crypto.subtle.importKey('raw', unb64(key), 'AES-GCM', false, ['encrypt', 'decrypt']);

/** 取回并解开。没有这个账号时返回 null，连不上时抛错。 */
async function fetchBox({ id, key }) {
  const meta = await store.cloudGet(id);
  if (!meta?.box) return null;
  const raw = unb64(meta.box);
  const data = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await aes(key), raw.slice(12))));
  const g = {};
  for (const [gid, e] of Object.entries(data.g || {})) if (/^g[0-9a-z]{8,40}$/.test(gid) && e?.u > 0) g[gid] = e.x ? { u: e.u, x: 1 } : { u: e.u, ...(e.m ? { m: String(e.m) } : {}) };
  return { u: meta.u, g, dead: !!data.dead, name: typeof data.name === 'string' ? data.name : '' };
}
async function putBox({ id, key }, data, after = 0) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(key), enc.encode(JSON.stringify(data))));
  await store.cloudPut(id, { u: Math.max(Date.now(), after + 1), box: b64(new Uint8Array([...iv, ...body])) });
}

const canon = (g) => JSON.stringify(Object.keys(g).sort().map((k) => [k, g[k].u, g[k].m || '', g[k].x || 0]));
function merge(a, b) {
  const out = { ...a };
  for (const [id, e] of Object.entries(b)) if (!out[id] || e.u > out[id].u || (e.u === out[id].u && canon({ id: e }) > canon({ id: out[id] }))) out[id] = e;
  return out;
}

function note(id, gone) {
  if (!acct) return;
  const u = Math.max(Date.now(), (acct.g[id]?.u || 0) + 1);
  const m = store.getMe(id);
  acct.g[id] = gone ? { u, x: 1 } : { u, ...(m ? { m } : {}) };
  writeLocal(acct);
  kick();
}
let timer;
const kick = () => { clearTimeout(timer); timer = setTimeout(sync, 500); };

/** 把云端的清单用到本机：没有的群组加进来，别处退出了的也在这里退出。 */
async function apply(g) {
  await Promise.all(Object.entries(g).map(async ([id, e]) => {
    const here = store.getGroup(id);
    if (e.x) { if (here) store.removeLocal(id, true); return; }
    if (!here) {
      if (e.m) store.setMe(id, e.m, true); // 先记好我是谁，群组一出现就能直接用
      if ((await store.joinCloud(id, true)) !== 'ok') return;
    }
    const now = acct?.g[id]; // 等待期间自己又改过的，以自己的为准
    if (now?.m && !now.x && store.getMe(id) !== now.m) store.setMe(id, now.m, true);
  }));
}

let job = null;
/** 和云端对一遍清单。返回是否成功；同时只跑一个。 */
export function sync() {
  if (!acct) return Promise.resolve(false);
  if (job) { job.again = true; return job.p; }
  const me = job = { again: false };
  me.p = (async () => {
    try {
      do {
        me.again = false;
        const a = acct;
        const box = await fetchBox(a);
        if (acct !== a) return false;
        if (box?.dead) { acct = null; writeLocal(null); tell(); return false; }
        a.g = merge(a.g, box?.g || {});
        writeLocal(a);
        await apply(a.g);
        if (acct !== a) return false;
        if (store.myName() === '' && box?.name) store.setMyName(box.name);
        if (!box || canon(a.g) !== canon(box.g)) await putBox(a, { g: a.g, name: store.myName() }, box?.u);
      } while (me.again && acct);
      return true;
    } catch { return false; } finally { job = null; }
  })();
  return me.p;
}

async function start(user, place, box) {
  const a = { user: user.trim(), ...place, g: {} };
  // 这台设备上原有的群组也收进账号；只存在本机的先传上去
  await Promise.all(store.allGroups().map(async ({ id }) => {
    if (!store.isCloud(id)) await store.enableCloud(id);
    const m = store.getMe(id);
    if (!box?.g[id] || box.g[id].x) a.g[id] = { u: Date.now(), ...(m ? { m } : {}) };
  }));
  acct = a;
  writeLocal(a);
  if (await sync()) return 'ok';
  acct = null;
  writeLocal(null);
  return 'offline';
}

/** 'ok' | 'none'（用户名或密码不对）| 'offline' */
export async function signIn(user, pass) {
  const place = await derive(user, pass);
  let box;
  try { box = await fetchBox(place); } catch { return 'offline'; }
  return box && !box.dead ? start(user, place, box) : 'none';
}
/** 同样的用户名和密码已经建过时，就当作登录。 */
export async function signUp(user, pass) {
  const place = await derive(user, pass);
  let box;
  try { box = await fetchBox(place); } catch { return 'offline'; }
  return start(user, place, box && !box.dead ? box : null);
}

/** 清单搬到新密码对应的位置，旧位置标成作废，其他设备下次打开时会要求重新登录。 */
export async function changePassword(pass) {
  const old = acct;
  if (!(await sync()) || acct !== old) return 'offline';
  const place = await derive(old.user, pass);
  if (place.id === old.id) return 'ok';
  try {
    const was = await fetchBox(place);
    await putBox(place, { g: old.g, name: store.myName() }, was?.u);
    acct = { ...old, ...place };
    writeLocal(acct);
    const last = await fetchBox(old);
    await putBox(old, { g: {}, dead: 1 }, last?.u);
    return 'ok';
  } catch { return acct === old ? 'offline' : 'ok'; }
}

/** 退出登录：确认都传上去了，再把账号里的群组从这台设备上拿掉。 */
export async function signOut() {
  if (!(await sync())) return !acct;
  const ids = Object.keys(acct.g).filter((id) => !acct.g[id].x && store.getGroup(id));
  await Promise.all(ids.map((id) => store.reconcile(id)));
  if (ids.some((id) => store.syncStatus(id) !== 'ok')) return false;
  acct = null;
  writeLocal(null);
  ids.forEach((id) => store.removeLocal(id, true));
  store.setMyName('');
  return true;
}

store.onMembership(note);
addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
addEventListener('storage', (e) => { if (e.key === KEY) acct = readLocal(); }); // 另一个标签页登录或退出了

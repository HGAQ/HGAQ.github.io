// 本机存储与云端同步。界面只和这里打交道，不直接碰 localStorage 或网络。
import { SYNC_URL } from './config.js?v=11';
import {
  cleanGroup, cleanTx, cleanMember, mergeGroup, diffPaths, same, isId,
} from './core.js?v=11';

const KEY = 'aa:g:';
const groups = new Map();
const listeners = new Set();
let prefs = { me: {}, cloud: {}, seen: {}, fold: {}, name: '', moved: 0, nobar: 0 };
let broken = false;

const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
function write(k, v) {
  try {
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v));
    broken = false;
  } catch { broken = true; }
}

export const onChange = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());
/** 浏览器拒绝写入（隐私模式、空间满）时为 true，界面据此提醒。 */
export const storageBroken = () => broken;

export function load() {
  const p = read('aa:prefs');
  if (p && typeof p === 'object') prefs = { me: p.me || {}, cloud: p.cloud || {}, seen: p.seen || {}, fold: p.fold || {}, name: typeof p.name === 'string' ? p.name : '', moved: p.moved || 0, nobar: p.nobar || 0 };
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith(KEY)) continue;
      const g = cleanGroup(read(k));
      if (g) groups.set(g.id, g);
    }
  } catch { broken = true; }
}

export const allGroups = () =>
  [...groups.values()].sort((a, b) => (prefs.seen[b.id] || b.meta.c) - (prefs.seen[a.id] || a.meta.c));
export const getGroup = (id) => groups.get(id);
export const getMe = (id) => {
  const m = prefs.me[id];
  return groups.get(id)?.members[m] && !groups.get(id).members[m].del ? m : null;
};
const savePrefs = () => write('aa:prefs', prefs);
/** 加入、退出群组或换了「我是谁」时通知账号（account.js）。fn(群组编号, 是否退出)。下面几处的 quiet 表示这是账号自己同步来的，不用再通知。 */
let membership = () => {};
export const onMembership = (fn) => { membership = fn; };
export function setMe(id, mid, quiet) { prefs.me[id] = mid; savePrefs(); if (!quiet) membership(id); emit(); }
/** 上次用的名字，下次建群或加入时自动填上。 */
export const myName = () => prefs.name;
export function setMyName(n) { prefs.name = n; savePrefs(); }
/** 平账下面那段旧账是否收起来了。 */
export const isFolded = (id) => !!prefs.fold[id];
export function setFolded(id, v) { if (v) prefs.fold[id] = 1; else delete prefs.fold[id]; savePrefs(); emit(); }
/** iPhone 上装好的 App 第一次打开时，把浏览器里的群组带过来；只带一次。 */
export const hasMoved = () => !!prefs.moved;
export function setMoved() { prefs.moved = 1; savePrefs(); }
/** 顶上的安装提示条关掉了。 */
export const barHidden = () => !!prefs.nobar;
export function hideBar() { prefs.nobar = 1; savePrefs(); emit(); }
export function markSeen(id) { prefs.seen[id] = Date.now(); savePrefs(); }

/** 改群组的唯一入口。fn 拿到一份副本，改完后自动盖时间戳、保存、上传。 */
export function commit(id, fn) {
  const old = groups.get(id);
  const g = structuredClone(old);
  const stamp = (prev) => Math.max(Date.now(), (prev?.u || 0) + 1);
  fn({
    g,
    meta(patch) { g.meta = { ...g.meta, ...patch, u: stamp(old.meta) }; },
    member(m) { g.members[m.id] = cleanMember({ ...m, u: stamp(old.members[m.id]) }); },
    tx(t) {
      const next = cleanTx({ x: old.tx[t.id]?.x, ...t, ub: prefs.me[id], u: stamp(old.tx[t.id]) });
      if (!next) throw new Error('bad tx');
      g.tx[t.id] = next;
    },
    /** 导入或自动识别出来的记录，不算是谁改的。 */
    auto(t) {
      const next = cleanTx({ ...t, u: stamp(old.tx[t.id]) });
      if (next) g.tx[t.id] = next;
    },
  });
  put(g);
  push(id, old);
  emit();
}

function put(g) { groups.set(g.id, g); write(KEY + g.id, g); }

export function addGroup(g, me) {
  put(cleanGroup(g));
  if (me) prefs.me[g.id] = me;
  prefs.seen[g.id] = Date.now();
  savePrefs();
  membership(g.id);
  emit();
}

/** 合并一份从链接、文件来的群组。返回新增或更新的记录数。 */
export function absorb(incoming) {
  const old = groups.get(incoming.id);
  const merged = mergeGroup(old, incoming);
  const n = Object.keys(diffPaths(merged, old)).length;
  put(merged);
  prefs.seen[merged.id] = Date.now();
  savePrefs();
  if (old) push(merged.id, old); else membership(merged.id);
  emit();
  return { isNew: !old, changed: n };
}

/** 刚在这个浏览器里退出的群组；页面还停在它的地址上时，不要又自动加回来。 */
const left = new Set();
export const hasLeft = (id) => left.has(id);
export const forgetLeft = () => left.clear();

export function removeLocal(id, quiet) {
  left.add(id);
  groups.delete(id);
  write(KEY + id, null);
  for (const k of ['me', 'cloud', 'seen']) delete prefs[k][id];
  savePrefs();
  if (live?.id === id) unwatch();
  if (!quiet) membership(id, true);
  emit();
}


// 同一浏览器开了两个标签页时互相跟上
addEventListener('storage', (e) => {
  if (e.key === 'aa:prefs') { const p = read(e.key); if (p) prefs = { ...prefs, ...p }; emit(); return; }
  if (!e.key?.startsWith(KEY)) return;
  const id = e.key.slice(KEY.length);
  if (e.newValue === null) { groups.delete(id); left.add(id); }
  else { const g = cleanGroup(read(e.key)); if (g) groups.set(id, mergeGroup(groups.get(id), g)); }
  emit();
});

// ---------- 云端 ----------

const base = SYNC_URL.replace(/\/+$/, '');
export const cloudReady = /^https?:\/\//.test(base);
export const isCloud = (id) => cloudReady && !!prefs.cloud[id];
const status = new Map(); // id → 'ok' | 'busy' | 'off'
export const syncStatus = (id) => status.get(id) || 'busy';
const setStatus = (id, s) => { if (status.get(id) !== s) { status.set(id, s); emit(); } };
const url = (id) => `${base}/splits/${id}.json`;

async function pull(id) {
  const r = await fetch(url(id), { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const data = await r.json();
  return data ? cleanGroup({ ...data, id }) : null;
}

async function patch(id, paths) {
  const r = await fetch(url(id), { method: 'PATCH', body: JSON.stringify(paths) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}

/** 账号的加密清单，放在 a 开头的编号下面，和群组用同一套数据库规则。 */
export async function cloudGet(id) {
  const r = await fetch(`${base}/splits/${id}/meta.json`, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
export const cloudPut = (id, meta) => patch(id, { meta });

const running = new Map();
/** 拉下来、合并、把本机更新的部分传上去。同一群组同时只跑一个，期间的新请求合成下一次。 */
export function reconcile(id) {
  const cur = running.get(id);
  if (cur) { cur.again = true; return cur.p; }
  const job = { again: false };
  job.p = (async () => {
    try {
      do {
        job.again = false;
        const remote = await pull(id);
        if (!prefs.cloud[id]) break; // 等待期间被移除了
        const local = groups.get(id);
        if (!local && !remote) break;
        const merged = mergeGroup(local, remote);
        if (!local || !same(local, merged)) { put(merged); emit(); }
        const paths = diffPaths(groups.get(id), remote);
        if (Object.keys(paths).length) await patch(id, paths);
      } while (job.again && groups.has(id));
      setStatus(id, 'ok');
    } catch { setStatus(id, 'off'); } finally { running.delete(id); }
  })();
  running.set(id, job);
  return job.p;
}

function push(id) { if (isCloud(id)) reconcile(id); }

export async function enableCloud(id) {
  prefs.cloud[id] = 1;
  savePrefs();
  await reconcile(id);
  if (syncStatus(id) === 'ok') watch(id);
  return syncStatus(id) === 'ok';
}

/** 打开 #/join/<id>：先从云端取，取不到时用本机已有的。quiet：不算刚看过，首页排序不变。 */
export async function joinCloud(id, quiet) {
  if (!cloudReady || !isId('g', id)) return 'bad';
  const had = prefs.cloud[id];
  const here = groups.has(id);
  left.delete(id);
  prefs.cloud[id] = 1;
  await reconcile(id);
  if (groups.has(id)) { if (!quiet) prefs.seen[id] = Date.now(); savePrefs(); if (!here && !quiet) membership(id); return 'ok'; }
  if (!had) delete prefs.cloud[id];
  return syncStatus(id) === 'off' ? 'offline' : 'missing';
}

let live = null;
export function watch(id) {
  if (live?.id === id) return;
  unwatch();
  if (!isCloud(id)) return;
  let timer;
  const kick = () => { clearTimeout(timer); timer = setTimeout(() => reconcile(id), 120); };
  const es = new EventSource(url(id));
  es.addEventListener('put', kick);
  es.addEventListener('patch', kick);
  es.onerror = () => {
    if (es.readyState === 2 && live?.id === id) live = null; // 浏览器放弃重连了，下次重画时重新建立
    setStatus(id, 'off');
  };
  es.onopen = kick;
  live = { id, stop() { clearTimeout(timer); es.close(); } };
}
export function unwatch() { live?.stop(); live = null; }

export function refreshAll() { for (const id of groups.keys()) if (isCloud(id)) reconcile(id); }
if (cloudReady) {
  addEventListener('online', refreshAll);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAll(); });
  setInterval(() => { for (const [id, s] of status) if (s === 'off' && isCloud(id)) reconcile(id); }, 30000);
}

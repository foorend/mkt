// MKT IN SEOUL 계정·서버 동기화. index.html과 cloud.test.mjs가 같이 쓴다. 화면 코드는 여기 두지 않는다.
// 서버(Cloudflare Worker)가 없는 정적 배포에서는 detect()가 available:false를 돌려주고 화면은 예전처럼 이 기기 저장소만 쓴다.
// 로그인한 계정의 매장 데이터는 메모리와 서버에만 둔다. 공용 기기에서 다른 매장 기록과 섞이지 않게 브라우저 저장소에 쓰지 않는다.
import { normDate, normPost, postKey, sortLatest, SEED_STATUS } from './dash.js';

export class ApiError extends Error {
  constructor(message, status = 0, json = false, code = '') { super(message); this.status = status; this.json = json; this.code = code; }
}

const MSG = { 0: '서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요.', 401: '로그인이 필요합니다.', 409: '다른 곳에서 먼저 바뀌었습니다.', 429: '요청이 많습니다. 잠시 뒤 다시 시도하세요.' };

// ---------- API ----------
export function client(fetchFn = (...a) => globalThis.fetch(...a)) {
  async function req(method, path, body) {
    const headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let res;
    try { res = await fetchFn(path, { method, credentials: 'same-origin', cache: 'no-store', headers, body: body === undefined ? undefined : JSON.stringify(body) }); }
    catch { throw new ApiError(MSG[0], 0); }
    let j = null;
    try { j = await res.json(); } catch { /* JSON이 아니면 서버(Worker)가 없는 정적 배포 */ }
    const isObj = !!j && typeof j === 'object' && !Array.isArray(j);
    if (!res.ok || !isObj) throw new ApiError((isObj && typeof j.error === 'string' && j.error) || MSG[res.status] || `서버 오류(${res.status})`, res.status, isObj);
    return j;
  }
  return {
    me: () => req('GET', '/api/me'),
    signup: f => req('POST', '/api/signup', f),
    login: f => req('POST', '/api/login', f),
    logout: () => req('POST', '/api/logout', {}),
    load: () => req('GET', '/api/data'),
    save: (data, version) => req('PUT', '/api/data', { data, version }),
    connections: () => req('GET', '/api/connections'),
    igStart: () => req('POST', '/api/instagram/start', {}),
    igDisconnect: () => req('POST', '/api/instagram/disconnect', {}),
  };
}

export const validUser = u => u && typeof u === 'object' && typeof u.id === 'string' && u.id
  ? { id: u.id, email: String(u.email ?? ''), store: String(u.store ?? ''), query: String(u.query ?? '') } : null;

// 서버가 있으면 /api/me가 JSON을 준다. 404 HTML·연결 실패면 정적 배포로 본다.
export async function detect(api) {
  try { return { available: true, user: validUser((await api.me()).user) }; }
  catch (e) { return { available: !!e.json && e.status !== 404, user: null, error: e.json ? e.message : '' }; }
}

export function checkSignup({ email, password, store, query } = {}, signup = true) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email ?? '').trim())) return '이메일 주소를 확인하세요.';
  if (String(password ?? '').length < 8) return '비밀번호는 8자 이상이어야 합니다.';
  if (!signup) return '';
  if (!String(store ?? '').trim()) return '매장 이름을 적어 주세요.';
  if (!String(query ?? '').trim()) return '수집에 쓸 검색어를 적어 주세요. 예: 유미분김밥 당산';
  if (String(store).trim().length > 40 || String(query).trim().length > 60) return '매장 이름은 40자, 검색어는 60자까지 적을 수 있습니다.';
  return '';
}

// ---------- 계정 데이터 ----------
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const arr = a => Array.isArray(a) ? a : [];
const nonneg = v => { const n = +v; return Number.isFinite(n) && n >= 0 ? n : 0; };
export const emptyData = (owner = '') => ({ v: 1, owner, sales: [], posts: [], seeding: {}, store: '', basics: [], license: '' });

export function normSale(d) {
  const date = isObj(d) && normDate(d.date), amount = isObj(d) ? +d.amount : NaN;
  if (!date || !(amount >= 0)) return null;
  const s = { date, amount, orders: nonneg(d.orders), adNaver: nonneg(d.adNaver), adMeta: nonneg(d.adMeta) };
  return { ...s, ad: !!d.ad || s.adNaver + s.adMeta > 0 };
}
const byKey = (list, key) => [...new Map(list.map(x => [key(x), x])).values()];
export function normData(d, owner = '') {
  const o = isObj(d) ? d : {};
  const seeding = Object.fromEntries(Object.entries(isObj(o.seeding) ? o.seeding : {})
    .filter(([k, v]) => k && isObj(v) && SEED_STATUS.includes(v.status) && typeof v.at === 'string').map(([k, v]) => [k, { status: v.status, at: v.at }]));
  return { v: 1, owner: owner || String(o.owner ?? ''),
    sales: byKey(arr(o.sales).map(normSale).filter(Boolean), d => d.date).sort((a, b) => a.date < b.date ? 1 : -1),
    posts: sortLatest(byKey(arr(o.posts).map(normPost).filter(Boolean), postKey)), seeding,
    store: String(o.store ?? '').slice(0, 60), basics: [...new Set(arr(o.basics).filter(i => Number.isInteger(i) && i >= 0 && i < 8))],
    license: typeof o.license === 'string' ? o.license.trim() : '' };
}
// 저장된 데이터에 다른 계정 표시가 있으면 쓰지 않는다(공용 기기·탭 전환으로 섞이는 것 방지).
export const foreign = (d, userId) => isObj(d) && typeof d.owner === 'string' && d.owner !== '' && d.owner !== userId;

// 서버 posts 표의 행({channel,url,data}) 또는 게시물 객체를 받아 화면용으로 맞춘다.
export function normServerPosts(list) {
  const out = arr(list).map(r => {
    if (!isObj(r)) return null;
    if (!('data' in r)) return normPost(r);
    let p = r.data;
    if (typeof p === 'string') { try { p = JSON.parse(p); } catch { return null; } }
    return isObj(p) ? normPost({ ...p, channel: p.channel ?? r.channel, url: p.url ?? r.url }) : null;
  }).filter(Boolean);
  return sortLatest(byKey(out, postKey));
}

// ---------- 3방향 병합: 마지막으로 맞춘 서버 값(base), 이 화면(local), 지금 서버(remote) ----------
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function mergeMap(base, local, remote) {
  const out = new Map(remote);
  for (const [k, v] of local) if (!base.has(k) || !same(base.get(k), v)) out.set(k, v);        // 여기서 더하거나 고친 것
  for (const [k, v] of base) if (!local.has(k) && out.has(k) && same(v, remote.get(k))) out.delete(k); // 여기서 지운 것
  return out;
}
const toMap = (l, key) => new Map(l.map(x => [key(x), x]));
export function merge3(base, local, remote) {
  const scalar = k => same(local[k], base[k]) ? remote[k] : local[k];
  return { v: 1, owner: remote.owner || local.owner,
    sales: [...mergeMap(toMap(base.sales, d => d.date), toMap(local.sales, d => d.date), toMap(remote.sales, d => d.date)).values()].sort((a, b) => a.date < b.date ? 1 : -1),
    posts: sortLatest([...mergeMap(toMap(base.posts, postKey), toMap(local.posts, postKey), toMap(remote.posts, postKey)).values()]),
    seeding: Object.fromEntries(mergeMap(new Map(Object.entries(base.seeding)), new Map(Object.entries(local.seeding)), new Map(Object.entries(remote.seeding)))),
    store: scalar('store'), basics: scalar('basics'), license: scalar('license') };
}

// ---------- 동기화 ----------
// 저장 전마다 /api/me로 지금 로그인한 계정이 불러온 계정과 같은지 확인한다. 다르면 저장하지 않는다.
export function createSync({ api, userId, delay = 800, onState = () => {}, onMerged = () => {}, onError = () => {}, timer = { set: setTimeout, clear: clearTimeout } }) {
  let base = emptyData(userId), data = emptyData(userId), version = null, dirty = false, t = null, saving = null, stopped = false;
  const clone = d => JSON.parse(JSON.stringify(d));
  async function sameUser() {
    const id = validUser((await api.me()).user)?.id;
    if (id !== userId) { stopped = true; throw new ApiError('로그인한 계정이 바뀌어 저장을 멈췄습니다. 다시 로그인하세요.', 401, true, 'account'); }
  }
  async function fetchRemote() {
    const r = await api.load();
    if (foreign(r.data, userId)) { stopped = true; throw new ApiError('다른 계정의 데이터가 와서 쓰지 않았습니다. 다시 로그인하세요.', 401, true, 'account'); }
    return { data: normData(r.data, userId), version: r.version ?? null, posts: normServerPosts(r.posts) };
  }
  async function run() {
    for (let i = 0; i < 3; i++) {
      await sameUser();
      const snap = clone(data); dirty = false;
      try { version = (await api.save(snap, version)).version ?? version; base = snap; onState(dirty ? 'pending' : 'saved'); return true; }
      catch (e) {
        dirty = true;
        if (e.status !== 409) throw e;
        const r = await fetchRemote();
        data = merge3(base, data, r.data); base = r.data; version = r.version;
        onMerged(r.posts);
      }
    }
    throw new ApiError('다른 기기에서 계속 바뀌고 있어 저장하지 못했습니다. 잠시 뒤 다시 저장하세요.', 409, true);
  }
  async function flush() {
    if (t) { timer.clear(t); t = null; }
    while (saving) await saving.catch(() => {});
    if (!dirty || stopped) return !dirty;
    onState('saving');
    saving = run();
    try { return await saving; } catch (e) { onState(stopped ? 'stopped' : 'error'); throw e; } finally { saving = null; }
  }
  return {
    get data() { return data; },
    get dirty() { return dirty; },
    get version() { return version; },
    async load() { const r = await fetchRemote(); base = r.data; data = clone(r.data); version = r.version; dirty = false; return r; },
    change(fn) {
      if (stopped) throw new ApiError('저장이 멈춘 상태입니다. 다시 로그인하세요.', 401, true, 'account');
      fn(data); dirty = true; onState('pending');
      if (t) timer.clear(t);
      t = timer.set(() => { t = null; flush().catch(onError); }, delay);
    },
    flush,
    stop() { stopped = true; if (t) timer.clear(t); t = null; },
  };
}

// ---------- 서버(운영자) PRO 승인 ----------
// 로그인한 계정의 PRO는 서버 subscriptions 표의 승인 기간으로만 연다. 브라우저 이용권 문자열은 로그인하지 않은 이 기기 전용이다.
// 응답이 없거나 만료일을 읽을 수 없거나 기간이 지났으면 닫고, 닫힌 이유(none·expired·revoked·scheduled·unknown)를 돌려준다.
export function serverAccess(c, now = Date.now()) {
  const exp = c?.pro?.active === true ? Date.parse(c.pro.expiresAt) : NaN;
  if (!(exp > now)) return { ok: false, status: c?.pro ? (c.pro.active ? 'expired' : c.pro.status || 'none') : 'unknown', source: 'server' };
  return { ok: true, status: 'active', source: 'server', expMs: exp, payload: { exp: exp / 1000 }, daysLeft: Math.ceil((exp - now) / 864e5) };
}
// 연결 상태를 받은 뒤 /api/me로 같은 계정인지 다시 본다. 그사이 다른 창에서 계정이 바뀌었으면 남의 승인으로 열지 않는다.
export async function connectionsFor(api, userId) {
  const c = await api.connections();
  if (validUser((await api.me()).user)?.id !== userId) throw new ApiError('로그인한 계정이 바뀌었습니다. 다시 로그인하세요.', 401, true, 'account');
  return isObj(c) ? c : null;
}

// ---------- 표시 ----------
// lastSync: ISO 문자열, 초 또는 밀리초. 한국 시간으로.
export function syncText(v) {
  if (v == null || v === '') return '아직 수집 전';
  const ms = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v);
  if (!Number.isFinite(ms)) return '아직 수집 전';
  const d = new Date(ms + 9 * 3600e3).toISOString();
  return `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 ${d.slice(11, 16)}`;
}
export const countChannels = posts => ({ Instagram: posts.filter(p => p.channel === 'Instagram').length, YouTube: posts.filter(p => p.channel === 'YouTube').length });
// 인스타그램 연결 콜백이 붙여 보낸 결과(?instagram=connected|error 또는 ?ig=…)를 읽고 주소에서 지울 값을 돌려준다.
export function callbackResult(search) {
  const q = new URLSearchParams(search), k = ['instagram', 'ig'].find(x => q.has(x));
  if (!k) return null;
  const v = q.get(k) || '', ok = /^(connected|ok|success|1|true)$/i.test(v);
  ['instagram', 'ig', 'error', 'reason', 'message'].forEach(x => q.delete(x));
  const rest = q.toString();
  return { ok, code: v, message: ok ? '인스타그램을 연결했습니다. 다음 수집부터 반영됩니다.' : IG_FAIL[v] || IG_FAIL.error, search: rest ? '?' + rest : '' };
}
const IG_FAIL = {
  denied: '인스타그램에서 권한 허용을 취소해 연결하지 않았습니다.',
  permission: '필요한 권한이 허용되지 않았습니다. 다시 연결하면서 모든 권한을 허용해 주세요.',
  not_professional: '비즈니스 또는 크리에이터 계정만 연결할 수 있습니다. 인스타그램 설정에서 프로페셔널 계정으로 바꾼 뒤 다시 시도하세요.',
  not_pro: 'PRO 승인 기간인 계정만 인스타그램을 연결할 수 있습니다. 구독 신청 뒤 운영자 승인이 끝나면 다시 시도하세요.',
  invalid: '연결 요청이 만료됐거나 다른 계정의 요청입니다. 로그인한 상태에서 다시 시도하세요.',
  login: '로그인이 풀려 연결하지 못했습니다. 로그인한 뒤 다시 시도하세요.',
  unavailable: '인스타그램 연결은 아직 준비 중입니다.',
  error: '인스타그램 연결을 마치지 못했습니다. 잠시 뒤 다시 시도하세요.',
};
// 서버가 승인한 자동 수집 권한(PRO 기간). c.pro가 없는 예전 서버 응답은 승인 안 됨으로 본다.
export const proOn = c => !!c?.pro?.active;
export function proText(c) {
  const p = c?.pro, until = p?.expiresAt ? syncText(p.expiresAt) : '';
  if (!p) return '자동 수집 권한을 확인하지 못함';
  if (p.active) return `자동 수집 PRO 승인됨(${until}까지)`;
  return { expired: `PRO 기간이 ${until}에 끝나 자동 수집을 멈춤 · 이미 모은 게시물과 매출 기록은 그대로 둡니다`,
    revoked: 'PRO 승인이 중지되어 자동 수집을 멈춤 · 이미 모은 게시물과 매출 기록은 그대로 둡니다',
    scheduled: 'PRO 승인 기간이 아직 시작되지 않음' }[p.status] || '무료 회원 · 자동 수집(YouTube·Instagram)은 PRO 승인 뒤 켜집니다';
}
// ---------- 채널별 수집 상태. c: /api/connections 응답 ----------
// '수집 대상'과 '수집 성공'을 나눠 보인다. 성공한 적이 없으면 수집 중이라고 쓰지 않는다.
const lastOk = iso => iso ? ` · 마지막 성공 ${syncText(iso)}` : '';
// youtubeStatus가 없는 예전 서버 응답은 대상 여부만 안다.
export const ytState = c => !c ? 'unknown' : c.youtubeStatus || (c.youtube ? 'waiting' : 'off');
export function ytText(c, query = '') {
  const q = String(query).trim() ? `'${String(query).trim()}' 검색` : '검색';
  return {
    unknown: '확인 못 함',
    ok: `${q}으로 공개 영상 수집${lastOk(c?.youtubeLastAt)}`,
    waiting: `${q} 첫 수집 대기 중 · 서버가 하루 안에 매장 순서대로 수집합니다`,
    deferred: `오늘 할당량이 차서 다음 날로 미룸${lastOk(c?.youtubeLastAt) || ' · 아직 성공한 적 없음'}`,
    failed: `최근 수집 실패 · 다음 날 다시 시도${lastOk(c?.youtubeLastAt) || ' · 아직 성공한 적 없음'}`,
    unconfigured: '수집 준비 중(운영자 설정 전)',
    off: proOn(c) ? '검색어가 없어 수집하지 않음' : '수집 안 함 · PRO 승인 뒤 켜짐',
  }[ytState(c)];
}
export function igState(c) {
  if (!c) return 'unknown';
  if (c.instagramStatus === 'expired') return 'expired';
  if (c.instagram && !proOn(c)) return 'paused';
  if (c.instagram && c.instagramStatus === 'tags_unavailable') return 'unsupported';
  if (c.instagram && c.instagramFailed) return 'failed';
  if (c.instagram) return c.instagramLastAt ? 'ok' : 'waiting';
  if (!(c.instagramReady ?? c.configured)) return 'unready';
  return proOn(c) ? 'off' : 'needs_pro';
}
export function igText(c) {
  const name = `@${String(c?.instagramUsername || '매장 계정').replace(/^@/, '')}`;
  return {
    unknown: '확인 못 함',
    expired: `연결 기간이 끝남${c?.instagramExpiresAt ? `(${syncText(c.instagramExpiresAt)})` : ''} · ${proOn(c) ? '다시 연결해 주세요' : 'PRO 승인 뒤 다시 연결할 수 있음'}${lastOk(c?.instagramLastAt)}`,
    paused: `${name} 연결됨 · PRO 기간이 아니라 수집하지 않음`,
    unsupported: `${name} 연결됨 · 인스타그램 API가 태그된 게시물 읽기를 허용하지 않아 수집하지 못함(다시 연결해도 같을 수 있음)${lastOk(c?.instagramLastAt)}`,
    failed: `${name} 연결됨 · 최근 수집 실패, 자동으로 다시 시도${lastOk(c?.instagramLastAt) || ' · 아직 성공한 적 없음'}`,
    ok: `${name} 연결됨 · 매장이 태그된 게시물 수집${lastOk(c?.instagramLastAt)}`,
    waiting: `${name} 연결됨 · 첫 수집 대기 중`,
    unready: '연결 준비 중(운영자 설정 전)',
    off: '연결 안 됨',
    needs_pro: '연결 안 됨 · PRO 승인 뒤 연결할 수 있음',
  }[igState(c)];
}
// 바이럴 구역 위 짧은 표시
export function connBadges(c) {
  const yt = { ok: `수집됨 ${c?.youtubeLastAt ? syncText(c.youtubeLastAt) : ''}`.trim(), waiting: '첫 수집 대기', deferred: '할당량으로 미룸', failed: '수집 실패', unconfigured: '준비 중', off: '수집 안 함', unknown: '확인 못 함' }[ytState(c)];
  const ig = { ok: `수집됨 ${c?.instagramLastAt ? syncText(c.instagramLastAt) : ''}`.trim(), waiting: '연결됨 · 첫 수집 대기', failed: '수집 실패', unsupported: '태그 게시물 미지원', paused: '연결됨 · 수집 멈춤',
    expired: '연결 만료', unready: '준비 중', off: '연결 안 됨', needs_pro: '연결 안 됨', unknown: '확인 못 함' }[igState(c)];
  return { youtube: `YouTube ${yt}`, instagram: `Instagram ${ig}` };
}

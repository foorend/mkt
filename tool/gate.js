// PRO 도구(record.html·keyword.html) 잠금. 서버의 로그인(/api/me)·브랜드(/api/team)·PRO 승인(/api/connections)으로만 연다.
// 이 기기에 남은 예전 이용권·기록은 읽지도 지우지도 않는다. 기록은 createSync로 브랜드 서버 저장소에만 둔다.
// 페이지에는 #gate(#gateMsg, #retry), #app, #subNote, #save가 있어야 한다.
import * as C from './cloud.js?v=brand1';
import { PRICE } from '../subscription/access.js';

const LOGIN = 'MKT IN SEOUL에서 로그인한 뒤 쓸 수 있습니다.';
const PRO = `PRO 월 구독(월 ${PRICE.toLocaleString('ko-KR')}원) 이용 기간에만 열립니다.`;
const SAVE = { pending: '저장 대기', saving: '저장 중', saved: '저장됨', error: '저장 실패 · 다시 저장', stopped: '저장 멈춤' };

// 세 응답이 모두 확인돼야 ok. 확인 자체를 못 하면(연결 실패·서버 오류) 던진다.
export async function verify(api, now = Date.now()) {
  let user;
  try { user = C.validUser((await api.me()).user); }
  catch (e) { if (e.status && !e.json) throw new C.ApiError('로그인 서버가 연결된 주소에서만 쓸 수 있습니다.', e.status); throw e; }
  if (!user) return { ok: false, message: LOGIN };
  const { team } = await C.teamFor(api, user.id);
  if (!team) throw new C.ApiError('브랜드 정보를 확인하지 못했습니다. 잠시 뒤 다시 시도하세요.', 502);
  const sub = C.serverAccess(await C.connectionsFor(api, user.id), now);
  return { ok: sub.ok && team.active, message: PRO, user, team, sub };
}

export async function gate(onOpen, { onChange = () => {}, api = C.client() } = {}) {
  const $ = id => document.getElementById(id);
  let sync = null, seen = null, closed = false, busy = false;
  const lock = msg => { $('gate').hidden = false; $('gateMsg').textContent = msg; };
  // 연 뒤에 닫을 때는 화면에 남은 매장 기록까지 지운다. 다시 열려면 새로 확인한다.
  function close(msg) {
    if (closed) return;
    closed = true;
    const lost = sync.dirty;
    sync.stop(); $('app').remove(); $('save').hidden = true; $('subNote').textContent = '';
    lock(msg + (lost ? ' 마지막 변경은 저장하지 못했습니다.' : ''));
  }
  // 저장하지 않은 변경은 닫기 전에 저장해 본다. 계정·브랜드가 바뀌었으면 createSync가 거부한다.
  async function shut(msg) { $('app').hidden = true; await sync.flush().catch(() => {}); close(msg); }
  const fail = e => { if (e.code || e.status === 401) close(e.message); }; // 그 밖의 오류는 #save에 '저장 실패'로 남고 다음 확인 때 다시 저장
  const showSave = st => { if (closed) return; $('save').hidden = false; $('save').textContent = SAVE[st]; $('save').disabled = st !== 'error'; };

  async function open(v) {
    const s = C.createSync({ api, userId: v.user.id, brandId: v.team.brand, onState: showSave, onError: fail, onMerged: () => { if (!closed) onChange(s); } });
    await s.load();
    sync = s; seen = v;
    $('gate').hidden = true; $('app').hidden = false;
    $('subNote').textContent = `${v.team.brandName || '내 브랜드'} 기록 · PRO ${C.syncText(v.sub.expMs)}까지`;
    onOpen(s);
  }
  async function check() {
    if (closed || busy) return;
    busy = true;
    try {
      const v = await verify(api);
      if (!sync) return v.ok ? await open(v) : lock(v.message);
      if (closed) return;
      if (v.user && (v.user.id !== seen.user.id || v.team.brand !== seen.team.brand)) return await shut('로그인한 계정이나 팀이 바뀌어 닫았습니다.');
      if (!v.ok) return await shut(v.message);
      seen = v;
      if (sync.dirty) await sync.flush();
      if ((await sync.pull())?.changed && !closed) onChange(sync);
    } catch (e) {
      if (!sync) return lock(e.message);
      fail(e);
      if (!closed && Date.now() >= seen.sub.expMs) await shut(PRO); // 서버에 닿지 않아도 승인 기간이 지나면 닫는다
    } finally { busy = false; }
  }

  $('retry').onclick = () => closed ? location.reload() : check();
  $('save').onclick = () => sync?.flush().catch(fail);
  const visible = () => document.visibilityState === 'visible';
  setInterval(() => { if (sync && (visible() || Date.now() >= seen.sub.expMs)) check(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (visible()) check(); });
  window.addEventListener('pageshow', e => { if (e.persisted) check(); });
  window.addEventListener('beforeunload', e => { if (!closed && sync?.dirty) { sync.flush().catch(() => {}); e.preventDefault(); e.returnValue = ''; } });
  if ('BroadcastChannel' in window) new BroadcastChannel('mkt-auth').onmessage = check; // index.html의 로그인·로그아웃 알림
  await check();
}

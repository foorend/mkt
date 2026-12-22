// 실행: node --test tool/
// 계정·동기화(cloud.js)와 같은 이름 계정 분리(dash.js). 네트워크는 가짜 fetch로만, 테스트 키는 메모리에서만 만든다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from './cloud.js';
import * as D from './dash.js';

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const html = status => ({ ok: status < 300, status, json: async () => { throw new SyntaxError('html'); } });

// 가짜 서버: /api/me, /api/data(버전 충돌 409), 호출 기록
function fakeServer({ user = { id: 'u1', email: 'shop@example.com', store: '당산점', query: '유미분김밥 당산' }, brandId = user.id, data = null, version = 1, posts = [] } = {}) {
  const s = { user, brandId, data, version, posts, calls: [], puts: 0 };
  s.fetch = async (path, init = {}) => {
    s.calls.push(`${init.method} ${path}`);
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (path === '/api/me') return json(200, { user: s.user });
    if (path === '/api/data' && init.method === 'GET') return s.user ? json(200, { brandId: s.brandId, data: s.data, version: s.version, posts: s.posts }) : json(401, { error: '로그인이 필요합니다.' });
    if (path === '/api/data' && init.method === 'PUT') {
      s.puts++;
      if (!body.brandId) return json(400, { error: 'brandId가 필요합니다.' });
      if (body.brandId !== s.brandId || body.version !== s.version) return json(409, { error: 'conflict' });
      s.data = body.data; s.version++; return json(200, { version: s.version });
    }
    return json(404, { error: 'not found' });
  };
  return s;
}
const noTimer = { set: () => 0, clear: () => {} };

test('API 요청: 같은 출처 쿠키, JSON 본문, 실패는 {error} 문구', async () => {
  const seen = [];
  const api = C.client(async (path, init) => { seen.push([path, init]); return path === '/api/login' ? json(401, { error: '이메일이나 비밀번호가 맞지 않습니다.' }) : json(200, { ok: true }); });
  await api.save({ v: 1 }, 3, 'b1');
  assert.equal(seen[0][0], '/api/data'); assert.equal(seen[0][1].method, 'PUT'); assert.equal(seen[0][1].credentials, 'same-origin');
  assert.deepEqual(JSON.parse(seen[0][1].body), { brandId: 'b1', data: { v: 1 }, version: 3 });
  assert.equal(seen[0][1].headers['content-type'], 'application/json');
  await assert.rejects(api.login({ email: 'a@b.co', password: 'x' }), e => e.status === 401 && e.json && /비밀번호가 맞지/.test(e.message));
  await api.me(); assert.equal(seen.at(-1)[1].body, undefined);
});

test('서버 감지: 정적 배포(404 HTML·연결 실패)는 로그인 화면을 숨긴다', async () => {
  assert.deepEqual(await C.detect(C.client(async () => html(404))), { available: false, user: null, error: '' });
  assert.equal((await C.detect(C.client(async () => { throw new TypeError('offline'); }))).available, false);
  assert.deepEqual(await C.detect(C.client(async () => json(200, { user: null }))), { available: true, user: null });
  const r = await C.detect(C.client(async () => json(200, { user: { id: 'u1', email: 'a@b.co', store: 's', query: 'q', extra: 1 } })));
  assert.deepEqual(r.user, { id: 'u1', email: 'a@b.co', store: 's', query: 'q' });
  assert.equal(C.validUser({ id: '' }), null);
});

test('가입 입력 확인', () => {
  const ok = { email: 'a@b.co', password: '12345678', store: '당산점', query: '유미분김밥 당산' };
  assert.equal(C.checkSignup(ok), '');
  assert.match(C.checkSignup({ ...ok, email: 'a@b' }), /이메일/);
  assert.match(C.checkSignup({ ...ok, password: '1234567' }), /8자/);
  assert.match(C.checkSignup({ ...ok, query: ' ' }), /검색어/);
  assert.equal(C.checkSignup({ email: 'a@b.co', password: '12345678' }, false), ''); // 로그인은 매장·검색어 불필요
});

test('인스타그램·유튜브의 같은 이름 계정은 따로 센다', () => {
  const p = (channel, account, likes, title = 't') => ({ date: '2026-12-10', channel, account, kind: '자연', title, tags: ['#a'], likes, comments: 0, url: '' });
  const posts = [p('Instagram', '@same', 10), p('YouTube', '@same', 100), p('Instagram', '@same', 5, 'u')];
  const accs = D.topAccounts(posts);
  assert.equal(accs.length, 2);
  assert.deepEqual(accs.map(a => [a.channel, a.count, a.reactions]), [['Instagram', 2, 15], ['YouTube', 1, 100]]);
  // 링크 없는 게시물도 채널이 다르면 합치지 않는다
  assert.equal(D.mergePosts([p('Instagram', '@same', 1)], [p('YouTube', '@same', 2)]).length, 2);
  assert.notEqual(D.accountKey(posts[0]), D.accountKey(posts[1]));
  // 시딩 후보: 다른 채널의 같은 이름은 후보도, 제외 대상도 아님
  const c = D.similarAccounts([...posts, p('YouTube', '@other', 1)], posts[1]);
  assert.deepEqual(c.map(x => x.account), ['@other']);
});

test('서버 수집 게시물 정리: 행·문자열 JSON, 잘못된 값과 위험한 링크는 버림, 중복 합침', () => {
  const rows = [
    { user_id: 'u1', channel: 'YouTube', url: 'https://www.youtube.com/watch?v=1', data: JSON.stringify({ date: '2026-12-15', channel: 'YouTube', account: '예시 먹방', title: '당산 김밥 #광고', likes: '40', comments: 3, views: 1200 }) },
    { channel: 'Instagram', url: 'javascript:alert(1)', data: { date: '2026-12-16', account: '@ex', title: '점심', tags: ['#당산맛집', 'bad tag', 3], likes: -1 } },
    { data: '{not json' }, { date: '2026-12-16', channel: 'TikTok', account: 'x' }, null,
    { date: '2026-12-15', channel: 'YouTube', account: '예시 먹방', title: '다시', url: 'https://www.youtube.com/watch?v=1', kind: '자연' }];
  const out = C.normServerPosts(rows);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map(p => p.date), ['2026-12-16', '2026-12-15']);
  assert.equal(out[0].channel, 'Instagram'); assert.equal(out[0].url, ''); assert.deepEqual(out[0].tags, ['#당산맛집']); assert.equal(out[0].likes, 0);
  assert.equal(out[1].account, '@예시 먹방'); assert.equal(out[1].kind, '자연'); assert.equal(out[1].title, '다시');
  assert.equal(D.normPost({ date: '2026-12-15', channel: 'YouTube', account: 'a', title: '#협찬 후기' }).kind, '협찬');
  assert.equal(C.normServerPosts('x').length, 0);
});

test('계정 데이터 정리와 다른 계정 데이터 거부', () => {
  const d = C.normData({ owner: 'u1', sales: [{ date: '2026-12-01', amount: '1000', adNaver: 5 }, { date: 'bad', amount: 1 }, { date: '2026-12-02', amount: -1 }],
    seeding: { 'Instagram:@a': { status: '연락함', at: '2026-12-01T00:00:00Z' }, x: { status: '모름', at: '' } }, basics: [1, 1, 9, 'a'], license: ' t ', store: '당산점' }, 'u1');
  assert.deepEqual(d.sales, [{ date: '2026-12-01', amount: 1000, orders: 0, adNaver: 5, adMeta: 0, ad: true }]);
  assert.deepEqual(Object.keys(d.seeding), ['Instagram:@a']); assert.deepEqual(d.basics, [1]); assert.equal(d.license, 't');
  assert.deepEqual(C.normData(null, 'u2'), C.emptyData('u2'));
  assert.equal(C.foreign({ owner: 'u2' }, 'u1'), true); assert.equal(C.foreign({ owner: 'u1' }, 'u1'), false); assert.equal(C.foreign(null, 'u1'), false);
});

test('3방향 병합: 여기서 고친 것과 다른 기기에서 고친 것을 모두 살리고, 여기서 지운 것은 지움', () => {
  const s = (date, amount) => ({ date, amount, orders: 0, adNaver: 0, adMeta: 0, ad: false });
  const base = { ...C.emptyData('u1'), sales: [s('2026-12-01', 1), s('2026-12-02', 2)], seeding: { a: { status: '후보', at: '1' }, b: { status: '후보', at: '1' } }, store: 'A' };
  const local = { ...base, sales: [s('2026-12-01', 10), s('2026-12-02', 2), s('2026-12-03', 3)], seeding: { b: base.seeding.b } };
  const remote = { ...base, sales: [s('2026-12-01', 1), s('2026-12-02', 20), s('2026-12-04', 4)], store: 'B', license: 'L' };
  const m = C.merge3(base, local, remote);
  assert.deepEqual(m.sales.map(d => [d.date, d.amount]), [['2026-12-04', 4], ['2026-12-03', 3], ['2026-12-02', 20], ['2026-12-01', 10]]);
  assert.deepEqual(Object.keys(m.seeding), ['b']);
  assert.equal(m.store, 'B'); assert.equal(m.license, 'L');
  assert.equal(C.merge3(base, { ...local, store: 'C' }, remote).store, 'C');
});

test('동기화: 불러오기·저장·충돌(409) 뒤 병합 재저장', async () => {
  const srv = fakeServer({ data: { owner: 'u1', sales: [{ date: '2026-12-01', amount: 1 }] }, version: 5, posts: [{ date: '2026-12-10', channel: 'Instagram', account: 'a', url: 'https://x.test/1' }] });
  const states = [], merged = [];
  const sync = C.createSync({ api: C.client(srv.fetch), userId: 'u1', timer: noTimer, onState: s => states.push(s), onMerged: p => merged.push(p) });
  const r = await sync.load();
  assert.equal(r.posts.length, 1); assert.equal(sync.data.sales.length, 1); assert.equal(sync.version, 5);
  sync.change(d => { d.sales = D.mergeSales(d.sales, [{ date: '2026-12-02', amount: 2 }]); });
  assert.equal(sync.dirty, true);
  assert.equal(await sync.flush(), true);
  assert.equal(srv.version, 6); assert.equal(srv.data.owner, 'u1'); assert.equal(srv.data.sales.length, 2); assert.equal(sync.dirty, false);
  assert.deepEqual(srv.calls.slice(-2), ['GET /api/me', 'PUT /api/data']); // 저장 전에 계정 확인
  // 다른 기기가 먼저 저장 → 409 → 서버 값과 합쳐서 다시 저장
  srv.data = { ...srv.data, sales: [...srv.data.sales, { date: '2026-12-03', amount: 3 }] }; srv.version = 7;
  sync.change(d => { d.store = '당산점'; });
  await sync.flush();
  assert.deepEqual(srv.data.sales.map(d => d.date).sort(), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.equal(srv.data.store, '당산점'); assert.equal(srv.version, 8); assert.equal(merged.length, 1);
  assert.ok(states.includes('saving') && states.at(-1) === 'saved');
});

test('공용 기기: 다른 계정으로 바뀌면 저장하지 않고 멈춤, 남의 데이터는 불러오지 않음', async () => {
  const srv = fakeServer({ data: { owner: 'u1' } });
  const sync = C.createSync({ api: C.client(srv.fetch), userId: 'u1', timer: noTimer });
  await sync.load();
  sync.change(d => { d.store = '당산점'; });
  srv.user = { id: 'u2', email: 'other@example.com' }; // 다른 창에서 다른 매장이 로그인
  await assert.rejects(sync.flush(), e => e.code === 'account');
  assert.equal(srv.puts, 0);
  assert.throws(() => sync.change(() => {}), e => e.code === 'account');
  const other = C.createSync({ api: C.client(fakeServer({ data: { owner: 'u9' } }).fetch), userId: 'u1', timer: noTimer });
  await assert.rejects(other.load(), e => e.code === 'brand');
  assert.deepEqual(other.data.sales, []);
});

test('동기화: 연속 변경은 마지막 값까지 저장, 실패하면 다시 저장할 수 있게 남김', async () => {
  const srv = fakeServer({ data: null, version: 0 });
  let fail = true; const f = srv.fetch;
  srv.fetch = async (p, i) => i.method === 'PUT' && fail ? json(500, { error: '잠시 문제가 있습니다' }) : f(p, i);
  const sync = C.createSync({ api: C.client((...a) => srv.fetch(...a)), userId: 'u1', timer: noTimer });
  await sync.load();
  sync.change(d => { d.basics = [1]; });
  await assert.rejects(sync.flush(), /잠시 문제/);
  assert.equal(sync.dirty, true);
  fail = false; sync.change(d => { d.basics = [1, 2]; });
  await sync.flush();
  assert.deepEqual(srv.data.basics, [1, 2]); assert.equal(sync.dirty, false);
});

test('표시: 마지막 수집 시각(한국 시간), 채널 수, 인스타그램 연결 결과 주소 정리', () => {
  assert.equal(C.syncText('2026-12-16T00:10:00Z'), '12월 16일 09:10');
  assert.equal(C.syncText(Date.parse('2026-12-16T00:10:00Z') / 1000), '12월 16일 09:10');
  assert.equal(C.syncText(null), '아직 수집 전'); assert.equal(C.syncText('x'), '아직 수집 전');
  assert.deepEqual(C.countChannels([{ channel: 'Instagram' }, { channel: 'YouTube' }, { channel: 'YouTube' }]), { Instagram: 1, YouTube: 2 });
  const ok = C.callbackResult('?instagram=connected&utm=1');
  assert.equal(ok.ok, true); assert.equal(ok.search, '?utm=1');
  const bad = C.callbackResult('?ig=error&error=denied');
  assert.equal(bad.ok, false); assert.equal(bad.search, ''); assert.match(bad.message, /마치지 못했습니다/);
  assert.equal(C.callbackResult('?x=1'), null);
  // Worker 콜백 결과 코드별 안내
  assert.match(C.callbackResult('?instagram=not_professional').message, /비즈니스 또는 크리에이터/);
  assert.match(C.callbackResult('?instagram=denied').message, /취소/);
  assert.match(C.callbackResult('?instagram=모름').message, /마치지 못했습니다/);
  assert.equal(C.igText(null), '확인 못 함');
  const PRO = { active: true, status: 'active', expiresAt: '2027-01-16T15:00:00.000Z' };
  assert.equal(C.igText({ pro: PRO, instagram: true, instagramUsername: 'shop', instagramStatus: 'ok' }), '@shop 연결됨 · 첫 수집 대기 중', '성공 전엔 수집한다고 쓰지 않음');
  assert.equal(C.igText({ pro: PRO, instagram: true, instagramUsername: 'shop', instagramStatus: 'ok', instagramLastAt: '2026-12-16T00:10:00Z' }), '@shop 연결됨 · 매장이 태그된 게시물 수집 · 마지막 성공 12월 16일 09:10');
  assert.match(C.igText({ pro: PRO, instagram: true, instagramStatus: 'tags_unavailable' }), /태그된 게시물 읽기를 허용하지 않아/);
  assert.match(C.igText({ instagram: false, instagramStatus: 'expired', configured: true }), /기간이 끝남/);
  assert.equal(C.igText({ instagram: false, configured: false }), '연결 준비 중(운영자 설정 전)');
});

test('채널별 수집 상태: 성공 전 대기·성공일·실패·할당량·만료·미지원을 구분', () => {
  const PRO = { active: true, status: 'active', expiresAt: '2027-01-16T15:00:00.000Z' }, at = '2026-12-16T00:10:00Z';
  const yt = (youtubeStatus, extra = {}) => C.ytText({ pro: PRO, youtube: true, youtubeStatus, ...extra }, '유미분김밥 당산');
  assert.match(yt('waiting'), /^'유미분김밥 당산' 검색 첫 수집 대기 중/);
  assert.doesNotMatch(yt('waiting'), /수집 중|수집됨/);
  assert.equal(yt('ok', { youtubeLastAt: at }), "'유미분김밥 당산' 검색으로 공개 영상 수집 · 마지막 성공 12월 16일 09:10");
  assert.equal(yt('failed'), '최근 수집 실패 · 다음 날 다시 시도 · 아직 성공한 적 없음');
  assert.equal(yt('failed', { youtubeLastAt: at }), '최근 수집 실패 · 다음 날 다시 시도 · 마지막 성공 12월 16일 09:10');
  assert.match(yt('deferred'), /할당량/);
  assert.match(yt('unconfigured'), /운영자 설정 전/);
  assert.match(C.ytText({ pro: { active: false, status: 'none' }, youtube: false, youtubeStatus: 'off' }), /PRO 승인 뒤/);
  assert.equal(C.ytState({ youtube: true }), 'waiting', '예전 서버 응답은 대상이어도 대기로');
  assert.equal(C.ytText(null), '확인 못 함');
  const ig = extra => C.igState({ pro: PRO, instagram: true, instagramStatus: 'ok', ...extra });
  assert.equal(ig({ instagramFailed: true }), 'failed');
  assert.equal(ig({ instagramLastAt: at }), 'ok');
  assert.equal(ig({ instagramStatus: 'tags_unavailable' }), 'unsupported');
  assert.equal(C.igState({ pro: PRO, instagram: false, instagramStatus: 'expired' }), 'expired');
  assert.match(C.igText({ pro: { active: false, status: 'expired' }, instagram: false, instagramStatus: 'expired', instagramExpiresAt: at }), /12월 16일 09:10\) · PRO 승인 뒤 다시 연결/);
  assert.equal(C.igState({ pro: PRO, instagram: false, instagramReady: false, configured: false }), 'unready');
  assert.equal(C.igState({ pro: PRO, instagram: false, instagramReady: true, configured: false }), 'off', '유튜브 키가 없어도 인스타그램 설정은 따로');
  const b = C.connBadges({ pro: PRO, youtube: true, youtubeStatus: 'waiting', instagram: true, instagramStatus: 'tags_unavailable' });
  assert.deepEqual(b, { youtube: 'YouTube 첫 수집 대기', instagram: 'Instagram 태그 게시물 미지원' });
  assert.equal(C.connBadges({ pro: PRO, youtubeStatus: 'ok', youtubeLastAt: at }).youtube, 'YouTube 수집됨 12월 16일 09:10');
});

test('서버 PRO 승인 상태 표시: 연결돼 있어도 기간 밖이면 수집 안 함', () => {
  const pro = (status, active = false) => ({ pro: { active, status, expiresAt: status === 'none' ? null : '2027-01-16T15:00:00.000Z' } });
  assert.equal(C.proOn(pro('active', true)), true);
  assert.equal(C.proOn({}), false, 'pro가 없는 응답은 승인 안 됨');
  assert.equal(C.proText(pro('active', true)), '자동 수집 PRO 승인됨(1월 17일 00:00까지)');
  assert.match(C.proText(pro('none')), /^무료 회원/);
  assert.match(C.proText(pro('expired')), /1월 17일 00:00에 끝나 자동 수집을 멈춤 · 이미 모은 게시물과 매출 기록은 그대로/);
  assert.match(C.proText(pro('revoked')), /중지/);
  assert.match(C.proText(pro('scheduled')), /시작되지 않음/);
  assert.match(C.proText(null), /확인하지 못함/);
  assert.match(C.igText({ ...pro('expired'), instagram: true, instagramUsername: 'shop', instagramStatus: 'ok' }), /^@shop 연결됨 · PRO 기간이 아니라 수집하지 않음/);
  assert.equal(C.igText({ ...pro('none'), instagram: false, configured: true }), '연결 안 됨 · PRO 승인 뒤 연결할 수 있음');
  assert.equal(C.igText({ ...pro('active', true), instagram: false, configured: true }), '연결 안 됨');
  assert.match(C.callbackResult('?instagram=not_pro').message, /PRO 승인 기간/);
});

// 화면 연결(정적 점검). 실제 브라우저 동작은 Worker에서 따로 확인한다.
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), cloud = readFileSync(new URL('./cloud.js', import.meta.url), 'utf8');
test('화면: 로그인 UI는 서버 감지 뒤에만, 계정 데이터는 이 기기 저장소에 쓰지 않음', () => {
  assert.match(index, /<span id="authBox" class="who" hidden>/);
  assert.match(index, /auth = await C\.detect\(api\)/);
  assert.doesNotMatch(cloud, /localStorage|sessionStorage|document\.cookie/);
  for (const re of [/const writeSales = sales => sync\.change/, /const writePosts = posts => sync\.change/,
    /const saveStore = v => \{ if \(cloudOn\(\)\) return sync\.change/, /if \(cloudOn\(\)\) sync\.change\(d => \{ d\.basics/, /if \(s\.mine\) \{ sync\.change\(d => put\(d\.seeding\)\)/])
    assert.match(index, re);
  // PRO는 서버 승인으로만 연다. 로그아웃 상태는 언제나 예시이고 이 기기 이용권을 읽지 않는다
  assert.match(index, /sub = !auth\.user \? \{ ok: false, status: 'none' \} : sync \? C\.serverAccess\(conns\) : \{ ok: false, status: 'unknown', source: 'server' \};/);
  assert.match(index, /const mine = \(\) => mode === 'mine' && sub\.ok && cloudOn\(\);/);
  assert.match(index, /import \{ PRICE, EARLY_PRICE \} from '\.\/subscription\/access\.js';/);
  assert.doesNotMatch(index, /\baccess\(|statusInfo|mkt-record|mkt-posts|mkt-seeding/);
  // 브랜드가 바뀌면 세션을 닫고, 직접 다시 로그인할 때까지 자동으로 열지 않는다
  assert.match(index, /if \(e\.code === 'brand'\) \{\s*endSession\(\); needLogin = true;[\s\S]{0,160}showModal\(\)/);
  assert.match(index, /if \(!auth\.available \|\| needLogin\) return;/);
  assert.match(index, /brandId: ti\.team\?\.brand \?\? null/);
  assert.doesNotMatch(index, /accountAccess|accountRegister|pickAccess|d\.license = /, '계정에 이용권 문자열을 넣어 여는 길 없음');
  assert.doesNotMatch(index, /id="codeDlg"|id="codeIn"|register\(/, '이용권 넣는 화면 없음');
  assert.doesNotMatch(index, /검색 수집 중/, '대상 여부만으로 수집 중이라고 쓰지 않음');
  assert.match(index, /C\.ytText\(c, auth\.user\.query\)/); assert.match(index, /C\.connBadges\(conns\)/);
  assert.match(index, /function endSession[\s\S]*?sub = \{ ok: false, status: 'none' \}; clearTimeout\(subTimer\)/); // 로그아웃·계정 변경 때 PRO 비움
  assert.match(index, /async function refreshConns[\s\S]*?C\.connectionsFor\(api, id\)[\s\S]*?if \(auth\.user\?\.id !== id\) return;\s*conns = c;/);
  assert.match(index, /function endSession[\s\S]*?sync\?\.stop\(\); sync = null; auth\.user = null; collected = \[\]/);
  assert.match(index, /id="collect"[\s\S]*?id="igBtn"[\s\S]*?id="collectList"/);
  assert.match(index, /api\.igDisconnect\(\)/); assert.match(index, /<input id="aPass" type="password"/);
  assert.match(index, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
});

test('서버 PRO 승인: 승인 기간만 열리고, 만료·해지·응답 없음은 잠금(이유 표시)', () => {
  const NOW = Date.parse('2027-01-10T00:00:00Z'), exp = '2027-01-16T15:00:00.000Z';
  const on = C.serverAccess({ pro: { active: true, status: 'active', expiresAt: exp } }, NOW);
  assert.equal(on.ok, true); assert.equal(on.source, 'server'); assert.equal(on.expMs, Date.parse(exp)); assert.equal(on.daysLeft, 7);
  const st = (c, now = NOW) => { const r = C.serverAccess(c, now); assert.equal(r.ok, false); return r.status; };
  assert.equal(st({ pro: { active: true, expiresAt: exp } }, Date.parse(exp)), 'expired', '만료 시각이 지나면 잠금');
  assert.equal(st({ pro: { active: false, status: 'revoked', expiresAt: exp } }), 'revoked');
  assert.equal(st({ pro: { active: false, status: 'expired', expiresAt: exp } }), 'expired');
  assert.equal(st({ pro: { active: false, status: 'none', expiresAt: null } }), 'none');
  assert.equal(st({ pro: { active: true, expiresAt: null } }), 'expired', '만료일을 모르면 열지 않음');
  assert.equal(st({ pro: { active: 'true', expiresAt: exp } }), 'expired');
  assert.equal(st({}), 'unknown'); assert.equal(st(null), 'unknown');
});

test('서버 PRO 승인 받기: 그사이 계정이 바뀌면 버리고, 네트워크 실패는 오류로 넘김', async () => {
  const PRO = { pro: { active: true, status: 'active', expiresAt: '2027-01-16T15:00:00.000Z' } };
  let user = { id: 'u1' };
  const api = C.client(async path => path === '/api/me' ? json(200, { user }) : path === '/api/connections' ? json(200, PRO) : json(404, {}));
  assert.deepEqual(await C.connectionsFor(api, 'u1'), PRO);
  user = { id: 'u2' };
  await assert.rejects(C.connectionsFor(api, 'u1'), e => e.code === 'account');
  await assert.rejects(C.connectionsFor(C.client(async () => { throw new TypeError('offline'); }), 'u1'), e => e.status === 0);
  await assert.rejects(C.connectionsFor(C.client(async () => html(502)), 'u1'), e => e.status === 502);
});

// ---------- 팀(브랜드 공유) ----------
test('팀 API: 같은 출처 경로와 본문', async () => {
  const seen = [];
  const api = C.client(async (path, init) => { seen.push([init.method, path, init.body && JSON.parse(init.body)]); return json(200, { code: 'ABCD1234' }); });
  await api.team(); await api.teamInvite('a@b.co'); await api.teamJoin('ABCD1234'); await api.teamRemove('a@b.co'); await api.teamLeave();
  assert.deepEqual(seen, [['GET', '/api/team', undefined], ['POST', '/api/team/invite', { email: 'a@b.co' }], ['POST', '/api/team/join', { code: 'ABCD1234' }],
    ['POST', '/api/team/remove', { email: 'a@b.co' }], ['POST', '/api/team/leave', {}]]);
});

test('팀 응답 정리: 모양이 다르면 null, 이메일만 남기고 중복 제거', () => {
  assert.deepEqual(C.normTeam({ owner: true, brand: 'b1', brandName: ' 유미분김밥 ', active: true, members: [{ email: 'A@b.co' }, { email: 'a@b.co' }, { email: 'bad' }, null, { id: 1 }] }),
    { owner: true, active: true, brand: 'b1', brandName: '유미분김밥', members: [{ email: 'a@b.co' }] });
  assert.equal(C.normTeam({ owner: false, brand: 'b1', active: false, members: [] }).brandName, '', '표시명이 없어도 ID를 이름으로 쓰지 않음');
  for (const bad of [null, [], {}, { owner: 'true', brand: 'b', members: [], active: true }, { owner: true, brand: 1, members: [], active: true }, { owner: true, brand: '', members: [], active: true }, { owner: true, brand: 'b', members: {}, active: true }, { owner: true, brand: 'b', members: [] }])
    assert.equal(C.normTeam(bad), null);
});

test('팀 API 미배포 안전 처리: 404·HTML·모양 다름은 준비 중, 연결 실패·서버 오류는 오류, 계정 바뀌면 거부', async () => {
  let user = { id: 'u1' }, teamRes = () => json(404, { error: 'not found' });
  const api = C.client(async path => path === '/api/me' ? json(200, { user }) : path === '/api/team' ? teamRes() : json(404, {}));
  assert.deepEqual(await C.teamFor(api, 'u1'), { available: false, team: null });
  teamRes = () => html(404); assert.deepEqual(await C.teamFor(api, 'u1'), { available: false, team: null });
  teamRes = () => html(200); assert.deepEqual(await C.teamFor(api, 'u1'), { available: false, team: null }, '정적 배포가 index.html을 돌려줘도 준비 중');
  teamRes = () => json(200, { ok: true }); assert.deepEqual(await C.teamFor(api, 'u1'), { available: false, team: null });
  teamRes = () => json(500, { error: '잠시 뒤' }); await assert.rejects(C.teamFor(api, 'u1'), e => e.status === 500);
  teamRes = () => { throw new TypeError('offline'); }; await assert.rejects(C.teamFor(api, 'u1'), e => e.status === 0);
  const T = { owner: false, brand: 'owner1', brandName: '당산점', members: [], active: true };
  teamRes = () => json(200, T); assert.deepEqual(await C.teamFor(api, 'u1'), { available: true, team: T });
  user = { id: 'u2' }; await assert.rejects(C.teamFor(api, 'u1'), e => e.code === 'account');
});

test('팀원 판정은 owner로만: 미결제 브랜드 직원도 팀원', () => {
  const t = (active, owner) => ({ available: true, team: { owner, active, brand: 'b', brandName: '', members: [] } });
  assert.equal(C.isMember(t(true, false)), true); assert.equal(C.isMember(t(false, false)), true);
  assert.equal(C.isMember(t(true, true)), false); assert.equal(C.isMember(t(false, true)), false);
  assert.equal(C.isMember({ available: false, team: null }), false); assert.equal(C.isMember(null), false);
  assert.equal(C.validCode('ABCD-1234'), true); assert.equal(C.validCode('a b'), false); assert.equal(C.validCode(''), false); assert.equal(C.validCode(12345), false);
});

test('브랜드 고정: 바뀐 brandId가 오면 저장도 병합도 하지 않고 멈춤', async () => {
  const mk = async (extra = {}) => {
    const srv = fakeServer({ data: { owner: 'u1', store: '내 매장' } }), states = [], merged = [];
    const sync = C.createSync({ api: C.client(srv.fetch), userId: 'u1', timer: noTimer, onState: s => states.push(s), onMerged: p => merged.push(p), ...extra });
    await sync.load(); assert.equal(sync.brandId, 'u1');
    sync.change(d => { d.basics = [1]; });
    srv.brandId = 'owner1'; srv.data = { owner: 'owner1', store: '남의 매장' }; // 같은 계정이 다른 창에서 팀에 들어감(버전 숫자는 같음)
    return { srv, sync, states, merged };
  };
  const a = await mk();
  await assert.rejects(a.sync.flush(), e => e.code === 'brand' && e.status === 401 && /다시 로그인/.test(e.message));
  assert.equal(a.srv.puts, 1); assert.deepEqual(a.srv.data, { owner: 'owner1', store: '남의 매장' }, '새 브랜드 기록은 그대로');
  assert.equal(a.merged.length, 0); assert.equal(a.sync.data.store, '내 매장'); assert.equal(a.states.at(-1), 'stopped');
  assert.throws(() => a.sync.change(() => {})); assert.equal(await a.sync.flush(), false); assert.equal(a.srv.puts, 1);
  const b = await mk();
  await assert.rejects(b.sync.pull(), e => e.code === 'brand');
  assert.equal(b.sync.data.store, '내 매장'); assert.equal(await b.sync.flush(), false); assert.equal(b.srv.puts, 0);
  // 팀 정보에서 받은 ID와 처음부터 다르거나, brandId가 없는 응답이면 열지 않음
  await assert.rejects(C.createSync({ api: C.client(fakeServer().fetch), userId: 'u1', brandId: 'owner1', timer: noTimer }).load(), e => e.code === 'brand');
  await assert.rejects(C.createSync({ api: C.client(fakeServer({ brandId: null }).fetch), userId: 'u1', timer: noTimer }).load(), e => e.code === 'nobrand');
});

test('팀(브랜드) 데이터: 직원이 소유자 브랜드를 열고 저장, 불러오기 전 계정 확인', async () => {
  const srv = fakeServer({ brandId: 'owner1', data: { owner: 'owner1', sales: [{ date: '2026-12-01', amount: 1 }] }, version: 2 });
  const sync = C.createSync({ api: C.client(srv.fetch), userId: 'u1', brandId: 'owner1', timer: noTimer });
  await sync.load();
  assert.equal(srv.calls[0], 'GET /api/me'); assert.equal(sync.data.owner, 'owner1');
  sync.change(d => { d.store = '당산점'; }); await sync.flush();
  assert.equal(srv.data.owner, 'owner1', '팀원이 저장해도 소유자 표시를 바꾸지 않음');
  srv.user = { id: 'u2' };
  const other = C.createSync({ api: C.client(srv.fetch), userId: 'u1', brandId: 'owner1', timer: noTimer });
  await assert.rejects(other.load(), e => e.code === 'account');
});

test('자동 동기화(pull): 서버 변경을 받아 저장 전 변경과 합치고, 바뀐 게 없으면 changed:false', async () => {
  const srv = fakeServer({ data: { owner: 'u1', sales: [{ date: '2026-12-01', amount: 1 }] }, version: 3 });
  const sync = C.createSync({ api: C.client(srv.fetch), userId: 'u1', timer: noTimer });
  await sync.load();
  assert.equal((await sync.pull()).changed, false);
  srv.data = { ...srv.data, sales: [...srv.data.sales, { date: '2026-12-02', amount: 2 }] }; srv.version = 4; // 팀원·다른 기기가 저장
  sync.change(d => { d.store = '여기서 고침'; });
  const r = await sync.pull();
  assert.equal(r.changed, true); assert.equal(sync.version, 4);
  assert.deepEqual(sync.data.sales.map(d => d.date), ['2026-12-02', '2026-12-01']); assert.equal(sync.data.store, '여기서 고침');
  await sync.flush();
  assert.equal(srv.version, 5); assert.equal(srv.data.store, '여기서 고침'); assert.equal(srv.data.sales.length, 2);
  sync.stop(); assert.equal(await sync.pull(), null);
});

// ---------- PRO 도구(record.html·keyword.html): 재고·검색어 서버 저장과 서버 잠금 ----------
const KW = { name: '당산점', areas: '당산', type: '분식', menus: '김밥', situations: ['점심'] };
test('재고·검색어 필드: 정리해도 남고, 잘못된 값만 버림', () => {
  const d = C.normData({ items: [{ name: ' 원두 ', unit: 'kg' }, { name: '' }, null],
    counts: [{ date: '2026-12-01', item: '원두', left: '2.5', inbound: -1 }, { date: '2026-12-01', item: '원두', left: 3 }, { date: 'x', item: '원두', left: 1 }, { date: '2026-12-02', item: '원두' }],
    keyword: { ...KW, extra: 1 } }, 'u1');
  assert.deepEqual(d.items, [{ name: '원두', unit: 'kg' }]);
  assert.deepEqual(d.counts, [{ date: '2026-12-01', item: '원두', left: 3, inbound: 0 }]);
  assert.deepEqual(d.keyword, KW);
  assert.deepEqual(C.normData(d, 'u1'), d);
});

test('동기화: 재고·검색어와 대시보드 기록이 서로를 지우지 않음(409 병합·삭제 포함)', async () => {
  const post = { date: '2026-12-10', channel: 'Instagram', account: '@a', title: 't', url: 'https://x.test/1' };
  const srv = fakeServer({ data: { owner: 'u1', store: '당산점', basics: [1], posts: [post], sales: [{ date: '2026-12-01', amount: 1, adNaver: 500 }], seeding: { 'Instagram:@a': { status: '후보', at: '1' } } } });
  const mk = async () => { const s = C.createSync({ api: C.client(srv.fetch), userId: 'u1', timer: noTimer }); await s.load(); return s; };
  const tool = await mk(), dash = await mk();
  tool.change(d => {
    d.items.push({ unit: 'kg', name: '원두' }, { name: '우유', unit: '팩' }); d.counts.push({ item: '원두', date: '2026-12-01', left: 3 }); d.keyword = KW;
    d.sales.push({ ...d.sales[0], date: '2026-12-01', amount: 9, orders: 2, ad: false });
  });
  await tool.flush();
  dash.change(d => { d.store = '새 이름'; }); await dash.flush(); // 옛 버전 → 409 → 병합
  assert.equal(srv.data.store, '새 이름'); assert.equal(srv.data.items.length, 2); assert.equal(srv.data.counts.length, 1); assert.deepEqual(srv.data.keyword, KW);
  assert.equal(srv.data.posts.length, 1); assert.deepEqual(srv.data.basics, [1]); assert.equal(Object.keys(srv.data.seeding).length, 1);
  assert.equal(srv.data.sales.length, 1); assert.equal(srv.data.sales[0].amount, 9); assert.equal(srv.data.sales[0].adNaver, 500);
  tool.change(d => { d.items = d.items.filter(i => i.name !== '원두'); d.counts = []; }); await tool.flush(); // 여기서 지운 것도 병합 뒤 되살아나지 않음
  assert.deepEqual(srv.data.items.map(i => i.name), ['우유']); assert.deepEqual(srv.data.counts, []); assert.equal(srv.data.store, '새 이름');
});

// gate.js를 가짜 화면에서 돌린다
async function runGate({ pro = true, active = true, user = { id: 'u1' }, brand = 'owner1' } = {}) {
  const srv = fakeServer({ user, brandId: brand, data: { owner: brand, sales: [] } });
  Object.assign(srv, { pro, active, down: false });
  const els = {}, el = id => els[id] ??= { hidden: true, textContent: '', removed: false, remove() { this.removed = true; } };
  let tick; const opened = [], changed = [];
  globalThis.document = { getElementById: el, visibilityState: 'visible', addEventListener() {} };
  globalThis.window = { addEventListener() {} };
  const api = C.client(async (path, init) => {
    if (srv.down) throw new TypeError('offline');
    if (path === '/api/team') return json(200, { owner: false, brand: srv.brandId, brandName: '당산점', members: [], active: srv.active });
    if (path === '/api/connections') return json(200, { pro: srv.pro ? { active: true, status: 'active', expiresAt: '2099-01-01T00:00:00Z' } : { active: false, status: 'expired' } });
    return srv.fetch(path, init);
  });
  const { gate } = await import('./gate.js'), real = globalThis.setInterval;
  globalThis.setInterval = f => { tick = f; };
  try { await gate(s => opened.push(s), { api, onChange: () => changed.push(1) }); } finally { globalThis.setInterval = real; }
  return { srv, el, opened, changed, tick: async () => { tick(); await new Promise(r => setTimeout(r, 20)); } };
}

test('gate: 비로그인·PRO 아님·팀 비활성은 기록을 받기 전에 잠금', async () => {
  for (const [o, msg] of [[{ user: null, brand: 'b' }, /로그인/], [{ pro: false }, /PRO 월 구독\(월 200,000원\)/], [{ active: false }, /PRO 월 구독/]]) {
    const g = await runGate(o);
    assert.equal(g.opened.length, 0); assert.equal(g.el('gate').hidden, false); assert.equal(g.el('app').hidden, true);
    assert.match(g.el('gateMsg').textContent, msg); assert.ok(!g.srv.calls.includes('GET /api/data'));
  }
});

test('gate: 다른 기기 변경 반영, 일시 연결 실패는 유지, PRO 상실은 저장하고 닫음', async () => {
  const g = await runGate();
  assert.equal(g.opened.length, 1); assert.equal(g.el('app').hidden, false); assert.equal(g.el('gate').hidden, true);
  g.srv.data = { ...g.srv.data, store: '새 이름' }; g.srv.version++;
  await g.tick(); assert.equal(g.changed.length, 1); assert.equal(g.opened[0].data.store, '새 이름');
  g.srv.down = true; await g.tick(); assert.equal(g.el('app').removed, false); g.srv.down = false;
  g.opened[0].change(d => { d.keyword = KW; }); g.srv.pro = false;
  await g.tick();
  assert.equal(g.el('app').removed, true); assert.equal(g.el('gate').hidden, false); assert.deepEqual(g.srv.data.keyword, KW);
  assert.throws(() => g.opened[0].change(() => {}));
});

test('gate: 팀·계정이 바뀌거나 로그아웃하면 닫고 새 브랜드에 저장하지 않음', async () => {
  for (const move of [s => { s.brandId = 'u1'; s.data = { owner: 'u1' }; }, s => { s.user = { id: 'u2' }; }, s => { s.user = null; }]) {
    const g = await runGate();
    g.opened[0].change(d => { d.keyword = KW; }); move(g.srv);
    await g.tick();
    assert.equal(g.el('app').removed, true); assert.equal(g.srv.data.keyword, undefined);
    assert.match(g.el('gateMsg').textContent, /저장하지 못했습니다/);
  }
});

test('PRO 도구 화면: 이용권 입력·기기 저장 없음, 캐시 버전, 로그인 안내', () => {
  const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(read('./gate.js'), /'\.\/cloud\.js\?v=brand1'/);
  assert.doesNotMatch(read('./gate.js'), /localStorage|register\(|LEGACY_KEY/);
  for (const f of ['./record.html', './keyword.html']) {
    const p = read(f);
    assert.match(p, /'\.\/gate\.js\?v=brand1'/); assert.match(p, /href="\.\.\/#loginBtn"/);
    assert.doesNotMatch(p, /setItem|removeItem|id="code"|이용권/);
    for (const id of ['gate', 'gateMsg', 'retry', 'app', 'subNote', 'save']) assert.match(p, new RegExp(`id="${id}"`));
  }
  assert.doesNotMatch(read('./keyword.html'), /localStorage/);
});

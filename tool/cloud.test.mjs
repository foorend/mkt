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
function fakeServer({ user = { id: 'u1', email: 'shop@example.com', store: '당산점', query: '유미분김밥 당산' }, data = null, version = 1, posts = [] } = {}) {
  const s = { user, data, version, posts, calls: [], puts: 0 };
  s.fetch = async (path, init = {}) => {
    s.calls.push(`${init.method} ${path}`);
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (path === '/api/me') return json(200, { user: s.user });
    if (path === '/api/data' && init.method === 'GET') return s.user ? json(200, { data: s.data, version: s.version, posts: s.posts }) : json(401, { error: '로그인이 필요합니다.' });
    if (path === '/api/data' && init.method === 'PUT') {
      s.puts++;
      if (body.version !== s.version) return json(409, { error: 'conflict' });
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
  await api.save({ v: 1 }, 3);
  assert.equal(seen[0][0], '/api/data'); assert.equal(seen[0][1].method, 'PUT'); assert.equal(seen[0][1].credentials, 'same-origin');
  assert.deepEqual(JSON.parse(seen[0][1].body), { data: { v: 1 }, version: 3 });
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
  await assert.rejects(other.load(), e => e.code === 'account');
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
  for (const re of [/const writeSales = sales => \{ if \(cloudOn\(\)\) return sync\.change/, /const writePosts = posts => cloudOn\(\) \? sync\.change/,
    /const saveStore = v => \{ if \(cloudOn\(\)\) return sync\.change/, /if \(cloudOn\(\)\) sync\.change\(d => \{ d\.basics/, /if \(s\.cloud\) \{ sync\.change\(d => put\(d\.seeding\)\)/])
    assert.match(index, re);
  // 로그인하면 서버 PRO 승인으로만 연다. 로그인하지 않은 로컬 전용은 이 기기 이용권 그대로
  assert.match(index, /const r = u \? \(sync \? C\.serverAccess\(conns\) : \{ ok: false, status: 'unknown', source: 'server' \}\) : await access\(localStorage\)/);
  assert.doesNotMatch(index, /accountAccess|accountRegister|pickAccess|d\.license = /, '계정에 이용권 문자열을 넣어 여는 길 없음');
  assert.match(index, /if \(auth\.user\) \{ \$\('codeMsg'\)\.textContent = '로그인한 계정은 운영자가 서버에서 PRO를 승인하면 켜집니다/);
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

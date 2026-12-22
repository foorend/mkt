// 실행: node --test tool/
// 화면 문구·연결 점검(정적). 브라우저 동작은 별도로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as CLOUD from './cloud.js';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const index = read('../index.html'), gate = read('./gate.js');
const pages = [index, read('./record.html'), read('./keyword.html')];

test('PRO는 월 200,000원, 사전 신청자 첫 달만 100,000원, 1회 결제·과장 문구 없음', () => {
  assert.match(index, /PRO 월 200,000원 구독으로/);
  assert.match(index, /<b>월 200,000원<\/b>/);
  assert.match(index, /첫 달만 100,000원\(50%\)이고, 2개월차부터 월 200,000원/);
  // 예전 PRO 가격(월 100,000원)이 정가로 남아 있지 않다
  for (const p of pages) assert.doesNotMatch(p, /월 100,000원|구독\(100,000원\)/);
  for (const p of pages) assert.doesNotMatch(p, /1회|한 번 결제|한 번에|평생|영구|최저가|최고의|무조건|파격|선착순|마감 임박/);
});

const early = index.match(/<section class="sec" id="early" hidden>[\s\S]*?<\/section>/)?.[0] || '';

test('#early 사전 신청 폼: 이메일만, 선택 동의 미체크, 목적·90일 파기·철회·결제 없음 안내', () => {
  assert.ok(early, '#early 구역이 있어야 함');
  const inputs = early.match(/<input[^>]*>/g);
  assert.equal(inputs.length, 2);
  assert.match(inputs[0], /id="eEmail" type="email"/);
  assert.match(inputs[1], /type="checkbox" id="eAgree">/); // checked·required 속성 없음
  assert.doesNotMatch(early, /checked|<textarea|<select|전화|가게 이름/);
  assert.match(early, /\[선택\] 개인정보 수집·이용 동의/);
  assert.match(early, /푸렌드\(FOOREND\)가 PRO 출시 안내와 첫 달 할인 신청 확인에만/);
  assert.match(early, /신청일부터 90일 안에 파기/);
  assert.match(early, /철회: alex@foodtrend\.news/);
  assert.match(early, /신청만으로 결제되거나 자동 구독이 시작되지 않습니다/);
  assert.match(early, /첫 달 100,000원\(50%\)이고, 2개월차부터 월 200,000원/);
});

test('PRO 구역: 메일 신청 폼·이용권 없이 브랜드당 월 200,000원 결제, 사전 신청 할인·#early 링크·네이버 폼은 그대로', () => {
  const proSec = index.match(/<section class="sec" id="pro">[\s\S]*?<\/section>/)[0];
  assert.match(proSec, /브랜드 하나당 · 카드 자동결제/);
  assert.match(proSec, /사전 신청한 분은 첫 달만 100,000원\(50%\)이고, 2개월차부터 월 200,000원/);
  assert.match(proSec, /<a class="btn sm" href="#early" id="toEarly">/);
  assert.match(proSec, /id="teamCard"/); assert.match(proSec, /id="billBox" hidden/);
  assert.doesNotMatch(index, /id="proAsk"|id="pName"|id="pAgree"|PRO 구독 신청 보내기/, 'PRO 메일 신청 폼 없음');
  assert.doesNotMatch(index, /id="codeDlg"|id="codeIn"|id="openCode"|data-open-code|이용권 넣기|PRO 코드 열기/, '기기 이용권 넣는 화면 없음');
  assert.doesNotMatch(script, /\bregister\(|PRO_PLAN/);
  assert.match(index, /<form id="ask">/);
});

// 사전 신청 스크립트를 가짜 DOM·fetch로 돌려 본다
// 요소의 hidden 초기값은 index.html 태그에 hidden 속성이 있는지로 정한다
const tagOf = (id, html = index) => html.match(new RegExp(`<[a-z]+\\b[^>]*\\bid="${id}"[^>]*>`))?.[0];
const hiddenAtLoad = (id, html = index) => /\shidden(?=[\s>])/.test(tagOf(id, html) || '');
function runEarly(fetchImpl, { email = 'a@b.co', agree = true, hash = '' } = {}) {
  const block = index.match(/\/\/ 출시 알림 사전 신청\(#early\)[\s\S]*?(?=\n\/\/ 기본기)/)[0];
  const el = {}, on = {}, mails = [], toasts = [], calls = [];
  const mk = id => el[id] ??= { id, hidden: hiddenAtLoad(id), value: '', textContent: '', checked: false, disabled: false,
    addEventListener: (t, f) => { on[id + ':' + t] = f; }, focus() {}, scrollIntoView() {}, reset() { el.eEmail.value = ''; el.eAgree.checked = false; }, checkValidity: () => /^[^@\s]+@[^@\s]+$/.test(el.eEmail.value) };
  // 페이지에 처음부터 있는 요소는 스크립트가 건드리기 전에도 존재한다
  for (const id of ['early', 'earlyForm', 'earlyMsg', 'earlyMail', 'earlyMailBtn', 'earlySend']) { assert.ok(tagOf(id), `#${id} 요소가 있어야 함`); mk(id); }
  mk('eEmail').value = email; mk('eAgree').checked = agree;
  const f = new Function('$', 'fetch', 'mail', 'toast', 'won', 'PRICE', 'EARLY_PRICE', 'location', 'addEventListener', 'document', 'setTimeout', block);
  f(mk, (...a) => { calls.push(a); return fetchImpl(...a); }, (s, b) => mails.push([s, b]), t => toasts.push(t), n => n.toLocaleString('ko-KR'), 200000, 100000,
    { hash }, () => {}, { addEventListener() {} }, () => {});
  const submit = () => on['earlyForm:submit']({ preventDefault() {} });
  return { el, mk, calls, mails, toasts, submit, mailBtn: () => on['earlyMailBtn:click']() };
}
const res = (status, body) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => body === undefined ? Promise.reject(new Error('no json')) : Promise.resolve(body) });

test('사전 신청: POST /api/early {email, consent:true}에 ok:true일 때만 접수 표시', async () => {
  const r = runEarly(() => res(200, { ok: true }));
  await r.submit();
  assert.equal(r.calls.length, 1);
  const [url, opt] = r.calls[0];
  assert.equal(url, '/api/early'); assert.equal(opt.method, 'POST');
  assert.deepEqual(JSON.parse(opt.body), { email: 'a@b.co', consent: true });
  assert.match(r.el.earlyMsg.textContent, /접수됐습니다/); assert.equal(r.el.earlyMail.hidden, true);
  assert.equal(r.mails.length, 0);
});

test('사전 신청: 서버 없음·오류·ok 아님이면 접수 표시 없이 메일 대안을 보여 줌', async () => {
  for (const impl of [() => Promise.reject(new TypeError('net')), () => res(404, undefined), () => res(500, { ok: true }), () => res(200, {}), () => res(200, '<html>'), () => res(200, { ok: 'yes' })]) {
    const r = runEarly(impl);
    await r.submit();
    assert.doesNotMatch(r.el.earlyMsg.textContent, /접수됐습니다/);
    assert.match(r.el.earlyMsg.textContent, /접수되지 않았습니다/);
    assert.equal(r.el.earlyMail.hidden, false);
    assert.equal(r.mails.length, 0); // 메일 앱은 사용자가 버튼을 눌러야 열린다
    r.mailBtn();
    assert.equal(r.mails.length, 1);
    assert.match(r.mails[0][0], /사전 신청 \(첫 달 100,000원, 2개월차부터 월 200,000원\)/);
    assert.match(r.mails[0][1], /이메일: a@b\.co/); assert.match(r.mails[0][1], /90일/);
  }
});

test('사전 신청: 동의 없거나 이메일이 틀리면 보내지 않음', async () => {
  for (const o of [{ agree: false }, { email: '' }, { email: 'nope' }]) {
    const r = runEarly(() => res(200, { ok: true }), o);
    await r.submit(); r.mailBtn();
    assert.equal(r.calls.length, 0); assert.equal(r.mails.length, 0);
    assert.doesNotMatch(r.el.earlyMsg.textContent, /접수됐습니다/);
  }
});

test('사전 신청 구역은 #early 주소에서 열림', () => {
  assert.equal(hiddenAtLoad('early'), true); assert.equal(hiddenAtLoad('earlyMail'), true); assert.equal(hiddenAtLoad('earlyForm'), false);
  assert.equal(runEarly(() => res(200, { ok: true })).el.early.hidden, true);
  assert.equal(runEarly(() => res(200, { ok: true }), { hash: '#early' }).el.early.hidden, false);
});

// drawBill을 가짜 DOM으로 돌린다. teamInfo로 팀원 여부를 바꾼다.
function runBill(b, teamInfo = null) {
  const draw = script.match(/function drawBill\(\) \{[\s\S]*?\n\}/)[0];
  const el = {}; const $ = id => el[id] ??= { hidden: true, textContent: '' };
  new Function('$', 'auth', 'bill', 'BILL_TEXT', 'C', 'won', 'PRICE', 'teamInfo', 'drawStart', [line('const billTest'), draw, 'drawBill();'].join('\n'))(
    $, { user: { id: 'u' } }, { enabled: true, uid: 'u', state: { status: 'none' }, ...b }, {}, { ...CLOUD, syncText: x => x }, n => n.toLocaleString('ko-KR'), 200000, teamInfo, () => {});
  return el;
}
test('결제 버튼: 서버 amount를 쓰고, 없거나 이상하면 정가 200,000원(사전 신청 할인은 서버 금액으로)', () => {
  const run = b => runBill(b).billStart.textContent;
  assert.equal(run({}), '카드 등록하고 월 200,000원 자동결제');
  assert.equal(run({ amount: null }), '카드 등록하고 월 200,000원 자동결제');
  assert.equal(run({ amount: '100000' }), '카드 등록하고 월 200,000원 자동결제');
  assert.equal(run({ amount: 0 }), '카드 등록하고 월 200,000원 자동결제');
  // 할인은 첫 달뿐이라 다음 달부터의 정가를 버튼과 금액 줄에 함께 적는다
  const first = '첫 달 100,000원, 다음 달부터 월 200,000원';
  for (const b of [{ amount: 100000 }, { amount: 100000, regularAmount: 200000 }, { amount: 100000, regularAmount: '이상' }]) {
    const el = runBill(b);
    assert.equal(el.billStart.textContent, `카드 등록하고 ${first} 자동결제`); assert.equal(el.billPrice.textContent, first);
  }
  assert.equal(runBill({ amount: 200000, regularAmount: 200000 }).billPrice.textContent, '월 200,000원');
  const active = runBill({ amount: 100000, state: { status: 'active' } });
  assert.equal(active.billPrice.textContent, ''); assert.equal(active.billStart.hidden, true); assert.equal(active.billCancel.hidden, false);
});

// 결제 스크립트 전체(billReq~goPay)를 가짜 DOM·서버·토스로 돌린다. api: { 'GET /api/billing': [상태, 본문] }, 없는 경로는 404, 'net'이면 연결 실패
function runPay({ user = { id: 'u', store: '당산점' }, available = true, teamInfo = null, api = {}, agree = true } = {}) {
  const from = (a, b) => { const i = script.indexOf(a), j = script.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return script.slice(i, j); };
  const el = {}, on = {}, calls = [], confirms = [], toss = [], toasts = [];
  const $ = id => el[id] ??= { hidden: hiddenAtLoad(id), textContent: '', value: '', disabled: false, readOnly: false, focus() {}, scrollIntoView() {}, showModal() { this.opened = true; }, addEventListener: (t, f) => { on[id + ':' + t] = f; } };
  const fetch = async (path, { method }) => {
    calls.push(`${method} ${path}`);
    const r = api[`${method} ${path}`] ?? [404, { error: '없음' }];
    if (r === 'net') throw new TypeError('net');
    return { ok: r[0] < 300, status: r[0], json: async () => r[1] };
  };
  const TossPayments = key => ({ payment: o => ({ requestBillingAuth: async a => { toss.push({ key, ...o, ...a }); } }) });
  const x = new Function('$', 'C', 'auth', 'teamInfo', 'fetch', 'confirm', 'window', 'toast', 'won', 'PRICE', 'EARLY_PRICE',
    ["let bill = null, wantPay = false, sync = null, conns = null, sub = { ok: false, status: 'none', source: 'server' };",
      "const brandName = () => auth.user?.store || '', showModeNote = () => {}, setAuthTab = () => {};",
      line('const payOff'), from('const SERVER_LOCK', '// 계정 데이터(sync)를'), from('async function billReq', '// ---------- 팀 (GET'),
      'return { refreshBill, goPay, startText };'].join('\n'))(
    $, CLOUD, { available, user }, teamInfo, fetch, t => { confirms.push(t); return agree; }, { TossPayments }, t => toasts.push(t), n => n.toLocaleString('ko-KR'), 200000, 100000);
  return { ...x, el, $, calls, confirms, toss, toasts, submit: () => on['startForm:submit']({ preventDefault() {} }) };
}
const BILL = { enabled: true, mode: 'live', amount: 100000, regularAmount: 200000, state: { status: 'none' } };
const START = { mode: 'live', amount: 100000, clientKey: 'ck', customerKey: 'cust', successUrl: '/s', failUrl: '/f' };

test('결제: 첫 달·정가 금액을 확인하고 동의한 뒤에만 카드 등록 창으로 감', async () => {
  const r = runPay({ api: { 'GET /api/billing': [200, BILL], 'POST /api/billing/start': [200, START] } });
  await r.goPay();
  assert.equal(r.confirms.length, 1);
  assert.match(r.confirms[0], /첫 달 100,000원, 다음 달부터 월 200,000원/); assert.match(r.confirms[0], /30일마다 자동결제/); assert.match(r.confirms[0], /동의/);
  assert.doesNotMatch(r.confirms[0], /테스트/);
  assert.deepEqual(r.calls, ['GET /api/billing', 'POST /api/billing/start']);
  assert.equal(r.toss.length, 1); assert.equal(r.toss[0].key, 'ck'); assert.equal(r.toss[0].customerKey, 'cust'); assert.equal(r.toss[0].method, 'CARD');

  const no = runPay({ agree: false, api: { 'GET /api/billing': [200, BILL], 'POST /api/billing/start': [200, START] } });
  await no.goPay();
  assert.deepEqual(no.calls, ['GET /api/billing'], '동의하지 않으면 결제 시작 요청도 없음'); assert.equal(no.toss.length, 0);
  assert.match(no.el.payNote.textContent, /결제되지 않았습니다/); assert.equal(no.el.payNote.hidden, false);

  const trial = runPay({ api: { 'GET /api/billing': [200, { ...BILL, mode: 'test' }], 'POST /api/billing/start': [200, { ...START, mode: 'test' }] } });
  await trial.goPay();
  assert.match(trial.confirms[0], /^\[테스트 결제 · 실제 돈이 나가지 않습니다\]/);
});

test('결제: 동의한 뒤 금액·모드가 달라지면 카드 등록 창을 열지 않음', async () => {
  for (const [s, msg] of [[{ ...START, amount: 200000 }, /금액이 바뀌었습니다/], [{ ...START, mode: 'test' }, /모드가 바뀌었습니다/]]) {
    const r = runPay({ api: { 'GET /api/billing': [200, BILL], 'POST /api/billing/start': [200, s] } });
    await r.goPay();
    assert.equal(r.toss.length, 0); assert.match(r.toasts[0], msg);
    assert.equal(r.el.billStart.disabled, false, '다시 누를 수 있음');
  }
});

test('결제 API 404는 미설정으로 표시하고 결제를 시작하지 않음', async () => {
  const r = runPay();
  await r.refreshBill();
  assert.equal(r.el.payHero.hidden, false); assert.equal(r.el.payTag.hidden, false); assert.equal(r.el.billBox.hidden, true);
  assert.equal(r.el.startBtn.textContent, 'PRO 시작 · 준비 중');
  assert.match(r.el.payStep.textContent, /결제 준비 중/); assert.match(r.el.subDetail.textContent, /카드 결제는 아직 준비 중입니다/);
  await r.goPay();
  assert.match(r.el.payNote.textContent, /준비 중입니다\(운영자 결제 설정 전\)\. 결제되지 않았고 PRO도 열리지 않았습니다/);
  assert.match(r.el.payNote.textContent, /첫 달만 100,000원이고, 다음 달부터 월 200,000원/);
  assert.equal(r.confirms.length, 0); assert.equal(r.toss.length, 0); assert.doesNotMatch(r.calls.join(), /POST/);

  const guest = runPay({ user: null });
  await guest.refreshBill();
  assert.equal(guest.el.startBtn.textContent, 'PRO 시작 · 결제 준비 중'); assert.match(guest.startText(), /월 200,000원이며, 지금은 카드 결제 준비 중/);
  guest.$('brandIn').value = '당산점'; await guest.submit();
  assert.equal(guest.el.authDlg.opened, true); assert.match(guest.el.authMsg.textContent, /브랜드 가입만 되고, 결제되지 않습니다/);
  // 처음 화면(스크립트 실행 전)에는 준비 중이라고 단정하지 않는다
  assert.equal(hiddenAtLoad('payHero'), true); assert.equal(hiddenAtLoad('payTag'), true);
});

test('결제 서버 일시 오류는 미설정으로 단정하지 않고, 서버 없는 주소는 준비 중', async () => {
  for (const b of [[500, { error: '오류' }], [200, null], 'net']) {
    const r = runPay({ api: { 'GET /api/billing': b } });
    await r.goPay();
    assert.equal(r.el.payTag.hidden, true); assert.equal(r.confirms.length, 0);
    assert.match(r.el.payNote.textContent, /응답을 받지 못했습니다\. 결제되지 않았습니다/);
  }
  const off = runPay({ available: false, user: null });
  await off.refreshBill(); await off.submit();
  assert.equal(off.calls.length, 0); assert.equal(off.el.payTag.hidden, false); assert.equal(off.el.startBtn.textContent, 'PRO 시작 · 준비 중');
  assert.match(off.el.payNote.textContent, /서버가 아직 연결되지 않아 결제할 수 없습니다\. 결제되지 않았습니다/);
});

test('결제 모드: 서버 mode(live·test)대로 표시하고, 모르면 어느 쪽이라고도 쓰지 않음', () => {
  const t = runBill({ mode: 'test' });
  assert.equal(t.billBox.hidden, false); assert.equal(t.billTag.hidden, false); assert.equal(t.billTag.textContent, '테스트'); assert.match(t.billNote.textContent, /^토스페이먼츠 테스트 결제라 실제 돈이 나가지 않습니다/);
  const live = runBill({ mode: 'live' });
  assert.equal(live.billTag.hidden, false); assert.equal(live.billTag.textContent, '실결제'); assert.match(live.billNote.textContent, /^등록한 카드로 실제 결제됩니다/); assert.doesNotMatch(live.billNote.textContent, /테스트/);
  const none = runBill({});
  assert.equal(none.billTag.hidden, true); assert.doesNotMatch(none.billNote.textContent, /테스트|실제/);
  assert.match(index, /id="billTag" hidden><\/span>/, '테스트 문구를 HTML에 고정하지 않음');
  assert.match(script, /billTest\(bill\) \? 'PRO 시작 · 테스트 결제'/);
  // 화면이 안내한 모드와 결제 시작 응답의 모드가 다르면 결제창을 열지 않는다
  assert.match(script, /'\/api\/billing\/start', \{\}\);\n    if \(s\.mode !== bill\?\.mode\) throw/);
});

test('팀원은 결제하지 않음: 결제 상자 숨김, 결제 시작·상단 버튼 막힘', () => {
  const member = { available: true, team: { owner: false, active: true, brand: 'b', members: [] } };
  assert.equal(runBill({}, member).billBox.hidden, true);
  assert.equal(runBill({}, { ...member, team: { ...member.team, active: false } }).billBox.hidden, true, '미결제 브랜드 직원도 결제 불가');
  assert.equal(runBill({}, { ...member, team: { ...member.team, owner: true } }).billBox.hidden, false);
  assert.match(script, /async function startBilling\(\) \{\n  if \(!auth\.user \|\| C\.isMember\(teamInfo\)\) return;/);
  assert.match(script, /async function goPay\(\) \{\n  if \(!auth\.user\) return;\n  if \(C\.isMember\(teamInfo\)\) return payMsg\('팀원은 결제할 수 없습니다/);
  assert.match(script, /\$\('startBtn'\)\.disabled = !!u && \(sub\.ok \|\| member\);/);
});

test('대행은 네이버 플레이스 월 20만원·광고비 별도·2~3일 회신, 메타 대행 없음', () => {
  assert.match(index, /월 200,000원/); assert.match(index, /광고비 별도/); assert.match(index, /2~3일/);
  assert.doesNotMatch(index, /메타 광고 대행|value="meta"/);
  assert.match(index, /id="ask"/); // 하단 문의 폼 유지
});

test('승인 시안 파일과 예전 공용 코드에 의존하지 않음', () => {
  for (const p of pages) assert.doesNotMatch(p, /reference\.html/);
  assert.doesNotMatch(gate, /[0-9a-f]{64}/);
  assert.doesNotMatch(gate, /setItem\('mkt-pro'/);
});

// ---------- 도구 페이지(매출·재고, 검색어): 서버 PRO로만 열림 ----------
const TOOLS = { 'record.html': pages[1], 'keyword.html': pages[2] };
test('도구 페이지에 기기 이용권 입력·검증이 없고 PRO 안내로 이어짐', () => {
  // 가격 표시용 PRICE 말고는 구독(기기 이용권) 코드를 가져오지 않고, 브라우저 저장소도 쓰지 않는다
  assert.deepEqual(gate.match(/^import .*$/mg), ["import * as C from './cloud.js?v=brand1';", "import { PRICE } from '../subscription/access.js';"]);
  assert.doesNotMatch(gate, /\bimport\(|\bregister\(|LEGACY_KEY|STORAGE_KEY|localStorage|sessionStorage|indexedDB/, 'gate.js는 이 기기 값으로 열지 않음');
  assert.match(gate, /if \(!sync\) return v\.ok \? await open\(v\) : lock\(v\.message\);/, 'verify가 ok일 때만 열림');
  for (const [name, html] of Object.entries(TOOLS)) {
    assert.match(html, /from '\.\/gate\.js(\?[^']*)?'/, name);
    assert.doesNotMatch(html, /subscription\/|id="code"|id="gateForm"|이용권을 넣|이용권을 보내/, name);
    assert.match(html, /href="\.\.\/#pro"/, name);
    for (const id of ['gate', 'gateMsg', 'retry', 'app', 'subNote', 'save']) assert.ok(tagOf(id, html), `${name}: #${id} 요소가 있어야 함`);
    assert.equal(hiddenAtLoad('app', html), true, name + ': 확인 전에는 잠김');
  }
});

// gate.js의 verify를 실제 client와 가짜 서버로 돌린다. 응답은 [상태, 본문], 'net'이면 연결 실패, 본문 'html'이면 JSON 아님.
// me는 부를 때마다 다음 값(마지막 값 유지): 로그인 확인, 팀 확인 뒤, PRO 확인 뒤 순서.
const { verify } = await import('./gate.js');
const NOW = Date.parse('2026-12-22T00:00:00Z'), LATER = '2027-01-01T00:00:00Z';
const PRO_ON = { active: true, status: 'active', expiresAt: LATER };
const OWNER = { owner: true, active: true, brand: 'u', brandName: '당산점', members: [] };
function runVerify({ me = [[200, { user: { id: 'u' } }]], team = [200, OWNER], conns = [200, { pro: PRO_ON }] } = {}) {
  const calls = []; let n = 0;
  const api = CLOUD.client(async (path, { method }) => {
    calls.push(`${method} ${path}`);
    const r = path === '/api/me' ? me[Math.min(n++, me.length - 1)] : { '/api/team': team, '/api/connections': conns }[path];
    if (r === 'net') throw new TypeError('net');
    return { ok: r[0] < 300, status: r[0], json: async () => { if (r[1] === 'html') throw new SyntaxError('html'); return r[1]; } };
  });
  return { calls, result: verify(api, NOW) };
}

test('도구 잠금: 로그인·팀·서버 PRO가 모두 확인되면 소유자와 팀원 모두 열림', async () => {
  for (const team of [OWNER, { ...OWNER, owner: false, brand: 'boss' }]) {
    const r = runVerify({ team: [200, team] }), v = await r.result;
    assert.equal(v.ok, true); assert.equal(v.user.id, 'u'); assert.equal(v.team.brand, team.brand); assert.equal(v.team.owner, team.owner);
    assert.equal(v.sub.expMs, Date.parse(LATER));
    assert.ok(r.calls.every(c => c.startsWith('GET ')), '확인만 하고 서버 값을 바꾸지 않음');
  }
});

test('도구 잠금: 로그인 전·PRO 아님은 안내와 함께 잠기고, 확인하지 못하면 오류로 잠김', async () => {
  const guest = runVerify({ me: [[200, { user: null }]] }), g = await guest.result;
  assert.equal(g.ok, false); assert.match(g.message, /로그인한 뒤/);
  assert.deepEqual(guest.calls, ['GET /api/me'], '로그인 전에는 팀·PRO를 묻지 않음');

  const pro = p => ({ conns: [200, { pro: p }] });
  const locked = {
    '무료': pro({ active: false, status: 'none' }), 'pro 없음': { conns: [200, {}] },
    '만료일 지남': pro({ ...PRO_ON, expiresAt: '2026-12-21T00:00:00Z' }), '만료 시각 정각': pro({ ...PRO_ON, expiresAt: new Date(NOW).toISOString() }),
    '만료일 없음': pro({ active: true }), '중지': pro({ ...PRO_ON, active: false, status: 'revoked' }),
    '팀 미결제': { team: [200, { ...OWNER, active: false }] },
  };
  for (const [why, o] of Object.entries(locked)) {
    const v = await runVerify(o).result;
    assert.equal(v.ok, false, why); assert.match(v.message, /월 200,000원\) 이용 기간에만/, why);
  }

  const u = [200, { user: { id: 'u' } }], other = [200, { user: { id: 'other' } }], err = [500, { error: '오류' }];
  const thrown = {
    '서버 없음': [{ me: [[404, 'html']] }, { status: 404, message: /로그인 서버가 연결된 주소/ }],
    '연결 실패': [{ me: ['net'] }, { status: 0, message: /연결하지 못했습니다/ }],
    '로그인 확인 오류': [{ me: [err] }, { status: 500 }],
    '팀 API 없음': [{ team: [404, { error: '없음' }] }, { status: 502, message: /브랜드 정보를 확인하지 못했습니다/ }],
    '팀 응답 모양 다름': [{ team: [200, { owner: true }] }, { status: 502 }],
    '팀 오류': [{ team: err }, { status: 500 }], '팀 연결 실패': [{ team: 'net' }, { status: 0 }],
    'PRO 확인 오류': [{ conns: err }, { status: 500 }], 'PRO 연결 실패': [{ conns: 'net' }, { status: 0 }],
    '팀 확인 중 계정 바뀜': [{ me: [u, other] }, { status: 401, code: 'account' }],
    'PRO 확인 중 계정 바뀜': [{ me: [u, u, other] }, { status: 401, code: 'account' }],
  };
  for (const [why, [o, want]] of Object.entries(thrown)) await assert.rejects(runVerify(o).result, want, why);
});

test('미연결 표시와 예시 표기', () => {
  assert.match(index, /연결 안 됨/);
  assert.match(index, /가상 데이터/);
  assert.match(index, /메타<\/span> \(인스타그램, 페이스북\) 광고/);
  assert.match(index, /대행 전용/);
});

const script = index.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const line = start => script.split('\n').find(l => l.startsWith(start));
const tableSrc = () => script.match(/const table = [\s\S]*?(?=\nconst pro =)/)[0]; // 여러 줄

test('페이지 스크립트 문법 오류 없음', () => {
  assert.doesNotThrow(() => new Function(script.replace(/^import .*$/mg, '')));
});

test('대행 폼은 네이버 플레이스 한 종류만, PRO 선택지 없음', () => {
  const ask = index.match(/<form id="ask">[\s\S]*?<\/form>/)[0];
  assert.match(ask, /네이버 플레이스 광고 대행/); assert.match(ask, /월 200,000원 · 광고비 별도/);
  assert.doesNotMatch(ask, /<select id="fType"|PRO|100,000/);
  assert.doesNotMatch(index, /id="fType"|data-type=/);
  assert.match(ask, /type="checkbox"[^>]*required/); assert.match(ask, /메일 앱/);
});

test('메일 신청은 네이버 대행(#ask)만, PRO는 메일 없이 결제로', () => {
  assert.match(script, /\$\('ask'\)\.addEventListener\('submit'[\s\S]*?mail\('\[MKT IN SEOUL\] ' \+ PLACE/);
  assert.equal((script.match(/\bmail\('\[MKT IN SEOUL\] ' \+/g) || []).length, 2, '대행 + 사전 신청 메일 대안만');
});

test('상단 브랜드명 → 로그인·가입 → 기존 토스 결제로 바로 연결, 잠금 CTA는 #pro로', () => {
  assert.match(index, /<form class="startf" id="startForm"><input id="brandIn" maxlength="40" placeholder="브랜드명" aria-label="브랜드명"[^>]*><button class="btn sm pri" type="submit" id="startBtn">PRO 시작<\/button><\/form>/);
  const start = script.match(/\$\('startForm'\)\.addEventListener\('submit'[\s\S]*?\n\}\);/)[0];
  assert.match(start, /if \(auth\.user\) return goPay\(\);/);
  assert.match(start, /wantPay = true; setAuthTab\('signup'\); \$\('aStore'\)\.value = brand;/); // 가입 창에 브랜드명을 넣고
  assert.match(script, /const pay = wantPay; wantPay = false;\n    await startSession\(user\);\n    if \(pay && auth\.user\?\.id === user\.id\) await goPay\(\);/); // 로그인 뒤 곧바로 결제
  assert.match(script, /await startBilling\(\);\n\}/); assert.match(script, /\$\('billStart'\)\.onclick = startBilling;/);
  assert.match(script, /'\/api\/billing\/start'/); assert.match(script, /requestBillingAuth\(\{ method: 'CARD'/);
  assert.match(line('const lockline'), /href="#pro">PRO 시작하기/);
  assert.match(script, /closest\('a\[href="#pro"\]'\)[\s\S]{0,80}goPro\(\)/);
  assert.match(script, /function goPro\(\) \{ \$\('pro'\)\.scrollIntoView/);
});

test('결제 미설정·서버 없음은 결제됐다고 하지 않고 준비 중으로 정직하게', () => {
  assert.match(script, /const PAY_UNREADY = `카드 결제는 아직 준비 중입니다\(운영자 결제 설정 전\)\. 결제되지 않았고 PRO도 열리지 않았습니다\./);
  assert.match(script, /if \(!bill\.enabled\) return payMsg\(PAY_UNREADY\);/);
  assert.match(script, /if \(!bill\) return payMsg\('결제 서버 응답을 받지 못했습니다\. 결제되지 않았습니다\./);
  assert.match(script, /if \(!auth\.available\) return payMsg\(`이 주소에는 로그인·결제 서버가 아직 연결되지 않아 결제할 수 없습니다\. 결제되지 않았습니다\./);
  assert.match(script, /auth\.available === false \? 'PRO 시작 · 준비 중'/);
  assert.match(script, /bill && bill\.uid === u\.id && !bill\.enabled \? 'PRO 시작 · 준비 중'/);
});

test('서버 PRO·서버 데이터 자동 동기화, 로그인 상태에선 이 기기 기록을 섞지 않음', () => {
  assert.match(script, /setInterval\(\(\) => \{ if \(document\.visibilityState === 'visible' && sync\) autoSync\(\); \}, 60000\);/);
  assert.match(script, /async function autoSync\(\) \{[\s\S]*?const r = await s\.pull\(\);[\s\S]*?await refreshConns\(\); await refreshTeam\(\);/);
  assert.match(script, /return autoSync\(\); \/\/ 같은 계정이면/);
  assert.match(script, /: auth\.user \? '' : readJSON\(REPORT, \{\}\)\.store/);
  assert.match(script, /: auth\.user \? \[\] : readJSON\('mkt-basics', \[\]\)/);
  // 팀 가입·탈퇴는 원래 브랜드에 먼저 저장한 뒤 요청하고, 새 브랜드로 세션을 다시 연다
  assert.match(script, /const switchBrand = \(act, msg\) => teamAct\(async \(\) => \{ await sync\?\.flush\(\); return act\(\); \}, async \(\) => \{[^\n]*await startSession\(auth\.user\); \}\);/);
  // 다른 곳에서 브랜드가 바뀐 걸 알면 이어 쓰지 않고 다시 로그인하게 한다
  assert.match(script, /ti\.team\.brand !== s\.brandId\) return saveFailed\(C\.brandError\(\)\)/);
});

test('잠긴 줄은 실제 값 대신 가림 글자만 넣는다(복사·선택·인쇄 우회 방지)', () => {
  let sub = { ok: false };
  const f = new Function('sub', [line('const mask'), tableSrc(), line('const pro ='), line('const lockline'), 'return { table, vis, lockline, set: v => { sub.ok = v; } };'].join('\n'));
  const S = f(sub);
  const html = S.table(['계정', '반응'], [['@first', '1,234'], ['@secret_acc', '9,876'], ['@hidden2', '<a href="x">링크</a>']], S.vis(3));
  assert.match(html, /@first/); assert.match(html, /1,234/);
  assert.doesNotMatch(html, /secret_acc|9,876|hidden2|href="x"/);
  assert.equal((html.match(/class="blur" aria-hidden="true" inert/g) || []).length, 2);
  assert.match(S.lockline('x'), /href="#pro"/);
  S.set(true);
  const full = S.table(['계정'], [['@a'], ['@secret_acc']], S.vis(2));
  assert.match(full, /secret_acc/); assert.doesNotMatch(full, /blur/); assert.equal(S.lockline('x'), '');
});

test('바이럴 상세·시딩 후보·성적표가 첫 행만 보이게 잠김', () => {
  for (const re of [/won\(a\.reactions\)\]\), vis\(accs\.length\)\)/, /won\(D\.reaction\(p\)\)\]\), vis\(5\)\)/, // 계정, 인사이트 순위
    /i >= vis\(tags\.length\) \? `<div class="lk"/, // 태그
    /won\(avg\(a\)\) \+ '원'\]\], vis\(2\)\)/, /sp\.slice\(0, vis\(sp\.length\)\)/, // 협찬 비교
    /won\(D\.reaction\(p\)\)\]\), vis\(list\.length\)\)/, // 콘텐츠 목록
    /nat\.slice\(0, vis\(nat\.length\)\)/, /i >= vis\(seedCands\.length\) \? `<div class="cand lk"/, /vis\(rows\.length\)\) \+ \(rows\.length > 1/, // 시딩
    /rows, vis\(rows\.length\), 1\);.*\n  \$\('repTable'\)/]) // 성적표(항목명은 보임)
    assert.match(script, re);
  // 그래프 요약(주별 언급 차트·KPI)은 잠그지 않는다
  assert.doesNotMatch(line("  $('mentionChart')") || '', /vis\(|mask\(/);
});

test('무료 이용자 우회 차단: CSV·인쇄·필터·잠긴 후보 상태 변경', () => {
  assert.match(script, /\$\('postExport'\)\.onclick = \(\) => \{ if \(needPro\(/);
  assert.match(script, /if \(!lastRep \|\| needPro\('성적표 PDF/);
  assert.match(script, /\['fChannel', 'fKind'\]\.forEach\(id => \{ \$\(id\)\.disabled = !pro\(\)/);
  assert.match(script, /if \(!pro\(\) && sel\.closest\('\.cand'\)\?\.dataset\.i !== '0'\)/);
  assert.match(script, /c\.classList\.contains\('lk'\)/);
  assert.match(script, /if \(!pro\(\)\) notes\.length = 0;/);
  assert.match(index, /tr\.blur td,\.lk\{filter:blur\(4px\);user-select:none;-webkit-user-select:none;pointer-events:none\}/);
  assert.match(index, /body>\*:not\(#report\)\{display:none!important\}/); // 인쇄는 성적표 영역만
});

// 시딩 DM: writeDm을 가짜 DOM으로 돌린다
const DSH = await import('./dash.js');
function runDm({ pro = false, mine = false, kind = 'invite', fields = {} } = {}) {
  const block = script.match(/const dmOpen = [\s\S]*?(?=\nfunction drawSeedTable)/)[0];
  const el = {}, $ = id => el[id] ??= { id, hidden: false, value: '', textContent: '', innerHTML: '' };
  $('dmKind').value = kind; for (const [k, v] of Object.entries(fields)) $(k).value = v;
  $('cands').dataset = { source: JSON.stringify({ title: '단면 클로즈업', channel: 'Instagram' }) };
  const cands = [{ account: '@가상_성수먹로그', channel: 'Instagram', author: true }];
  new Function('$', 'D', 'mine', 'pro', 'seedCands', 'seedSel', [line('const mask'), block, 'writeDm();'].join('\n'))($, DSH, () => mine, () => pro, cands, 0);
  return el;
}

test('시딩 DM 무료·예시: 앞 두 줄만 원문, 나머지는 가림 글자, 원문은 textarea·버튼에 없음', () => {
  for (const o of [{}, { pro: true }]) {
    const el = runDm({ ...o, fields: { dmStore: '진짜가게', dmEvent: '비밀행사' } });
    assert.equal(el.dmHead.textContent, '[ㅇㅇ] 안녕하세요, @ㅇㅇ님!\nㅇㅇ 마케팅팀 ㅇㅇ입니다.');
    assert.equal(el.dm.value, ''); assert.equal(el.dmWrap.hidden, true); assert.equal(el.dmPro.hidden, true); assert.equal(el.dmLock.hidden, false);
    // 가림 본문엔 한 글자 '가'와 공백·문장부호만, 원문 단어나 입력값이 없다
    assert.match(el.dmBlur.textContent, /^[가\s0.,%:/·()\-]+$/);
    assert.ok(el.dmBlur.textContent.length > 300);
    const all = ['dm', 'dmHead', 'dmBlur', 'dmCta', 'dmNote', 'copyDm'].map(k => [el[k].value, el[k].textContent, el[k].innerHTML].join(' ')).join(' ');
    assert.doesNotMatch(all, /진짜가게|비밀행사|가상_성수먹로그|런칭 이벤트|선착순|디너 세션/);
    assert.match(el.copyDm.textContent, /PRO/);
    assert.match(el.dmCta.innerHTML, o.pro ? /id="dmMine"/ : /href="#pro">PRO 시작하기/);
  }
  // 흐린 본문은 스크린리더·탭·선택에서 빠진다
  assert.match(index, /<div class="dmblur" id="dmBlur" aria-hidden="true" inert><\/div>/);
  assert.match(index, /\.dmblur\{[^}]*filter:blur\(5px\)[^}]*user-select:none;-webkit-user-select:none;pointer-events:none\}/);
  assert.match(index, /\.dmhead\{margin:0;white-space:pre-line/);
  assert.match(index, /@media\(max-width:480px\)\{\.dmcta \.btn\{width:100%\}/);
});

test('시딩 DM PRO 내 가게: 선택 계정·매장·혜택·행사 정보 반영, 일반 협찬 문구 선택 가능', () => {
  const f = { dmStore: '성수식탁', dmOffer: '2인 코스 제공', dmEvent: '겨울 코스', dmSender: '김서울', dmPlace: '2층', dmDate: '1월 15일' };
  const el = runDm({ pro: true, mine: true, fields: f });
  assert.equal(el.dmLock.hidden, true); assert.equal(el.dmWrap.hidden, false); assert.equal(el.dmPro.hidden, false); assert.equal(el.dmInvite.hidden, false);
  assert.match(el.dm.value, /^\[성수식탁\] 안녕하세요, @가상_성수먹로그님!\n성수식탁 마케팅팀 김서울입니다\./);
  assert.match(el.dm.value, /◼ 혜택: 2인 코스 제공/); assert.match(el.dm.value, /겨울 코스 런칭 이벤트/); assert.match(el.dm.value, /◼ 장소: 2층/);
  assert.equal(el.copyDm.textContent, '메시지 복사'); assert.match(el.dmNote.textContent, /자동으로 보내지 않습니다/);
  const sp = runDm({ pro: true, mine: true, kind: 'sponsor', fields: f });
  assert.equal(sp.dmInvite.hidden, true);
  assert.match(sp.dm.value, /^안녕하세요, @가상_성수먹로그님\. 성수식탁입니다\./); assert.match(sp.dm.value, /2인 코스 제공 조건으로 협찬/);
  assert.match(index, /<option value="invite">행사 초청[^<]*<\/option><option value="sponsor">일반 협찬 제안<\/option>/);
});

test('시딩 DM 복사 버튼: 잠긴 화면에선 복사하지 않고 PRO로, 열린 화면에서만 클립보드', () => {
  const copy = script.match(/\$\('copyDm'\)\.onclick = [\s\S]*?\n\s*try \{ await navigator\.clipboard\.writeText\(\$\('dm'\)\.value\)/)?.[0];
  assert.ok(copy, '복사 처리 위치');
  assert.match(copy, /if \(!dmOpen\(\)\) \{[^}]*needPro\([^)]*\);? return; \}/);
  assert.match(script, /const dmOpen = \(\) => mine\(\);/);
  assert.doesNotMatch(script, /sendDm|fetch\([^)]*dm/i); // 전송 기능 없음
  assert.match(script, /'inviteEmail', 'joinCode', \.\.\.DM_FIELDS\]\.forEach/); // 계정 바뀌면 맞춤 입력 비움
});

test('기존 저장 키를 지우는 코드 없음', () => {
  for (const p of pages) assert.doesNotMatch(p, /localStorage\.(removeItem|clear)\(/);
});

test('성적표 무료: 항목명은 모두 보이고 매출 아래 줄의 값만 가림 글자로 흐림', () => {
  const f = new Function('sub', [line('const mask'), tableSrc(), line('const pro ='), 'return { table, vis };'].join('\n'));
  const S = f({ ok: false });
  const rows = [['매출', '1,000원', '900원', '▲'], ['광고비', '50,000원', '40,000원', '▼ 3.2%'], ['자연 언급', '7건', '3건', '']];
  const html = S.table(['항목', '이번', '직전', '변화'], rows, S.vis(rows.length), 1);
  assert.match(html, /<td>매출<\/td><td>1,000원<\/td>/);
  assert.match(html, /<td>광고비<\/td><td class="lk" aria-hidden="true">/); assert.match(html, /<td>자연 언급<\/td>/);
  assert.doesNotMatch(html, /50,000|40,000|3\.2|7건/);
  assert.doesNotMatch(html, /class="blur"/, '항목명 칸은 흐리지 않음');
  assert.match(index, /td\.lk\{filter:blur\(4px\)\}/);
  const full = new Function('sub', [line('const mask'), tableSrc(), line('const pro ='), 'return table(["a"], [["매출"], ["광고비 50,000"]], vis(2), 1);'].join('\n'))({ ok: true });
  assert.match(full, /광고비 50,000/);
});

test('직전 기간 대비 변화: 매출 증감액·주문 건수·광고비 비중만, 기록이 없으면 비교하지 않음, 카드와 PDF 같은 내용', () => {
  assert.doesNotMatch(index, /손익분기|추정|필요합니다\.` \+|beOut|beSummary/);
  const fn = script.match(/function changeSummary\([\s\S]*?\n\}/)[0];
  const f = new Function('won', 'D', fn + '\nreturn changeSummary;')(n => Math.round(n).toLocaleString('ko-KR'), DSH);
  const st = (amount, orders, spend, recorded = 7, adNoSpend = 0) => ({ amount, orders, spend, recorded, adNoSpend, ratio: amount ? spend / amount : null });
  assert.deepEqual(f(st(2000000, 100, 100000), st(1500000, 120, 60000), 7, [7, 7]),
    ['매출은 직전 7일보다 500,000원 늘었습니다.', '주문은 직전 7일보다 20건 줄었습니다.', '매출 대비 광고비 비중은 직전 7일보다 1.00%p 올랐습니다.']);
  assert.deepEqual(f(st(1000, 5, 100), st(1000, 5, 100), 30, [30, 30]).slice(0, 3).map(t => /직전 30일과 같습니다\.$/.test(t)), [true, true, true]);
  // 누락: 0으로 비교하지 않는다
  assert.deepEqual(f(st(1000, 5, 100), st(0, 0, 0, 0), 7, [7, 0]), ['직전 7일 매출 기록이 없어 비교하지 않았습니다.']);
  assert.deepEqual(f(st(0, 0, 0, 0), st(1000, 5, 100), 7, [0, 7]), ['이번 7일 매출 기록이 없어 비교하지 않았습니다.']);
  const miss = f(st(1000, 0, 0, 5, 2), st(900, 9, 90), 7, [0, 7]).join('\n');
  assert.match(miss, /주문은 비교하지 않았습니다/); assert.match(miss, /광고비 비중은 비교하지 않았습니다/);
  assert.match(miss, /이번 5\/7일, 직전 7\/7일/); assert.match(miss, /광고비를 안 적은 날이 이번 2일, 직전 0일/);
  assert.match(f(st(1000, 5, 100), st(900, 9, 90), 7, [3, 7]).at(-1), /주문 수를 적은 날은 이번 3일, 직전 7일/);
  assert.match(script, /\$\('chgOut'\)\.innerHTML = pro\(\) \? chg\.map\([^\n]*: lockline\(/);
  assert.match(script, /<h3>직전 기간 대비 변화<\/h3>\$\{lastRep\.chg\.map\(/); // PDF
});

// 팀 화면을 가짜 DOM으로 돌린다
function runTeam(authState, teamInfo) {
  const fn = script.match(/function drawTeam\(\) \{[\s\S]*?\n\}/)[0];
  const el = {}; const $ = id => el[id] ??= { hidden: false, textContent: '', innerHTML: '' };
  new Function('$', 'auth', 'teamInfo', 'C', 'esc', 'brandName', fn + '\ndrawTeam();')($, authState, teamInfo, CLOUD, v => String(v).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'),
    new Function('teamInfo', 'auth', 'C', line('const brandName') + '\nreturn brandName;')(teamInfo, authState, CLOUD));
  return el;
}
test('팀 UI: 서버 없음·로그인 전·API 미배포·소유자·팀원·팀 없음', () => {
  const u = { available: true, user: { id: 'u1', store: '내매장' } }, T = (owner, active, members = [], brandName = '당산점') => ({ available: true, team: { owner, active, brand: 'owner-id', brandName, members } });
  assert.match(runTeam({ available: false, user: null }, null).teamState.textContent, /로그인 서버가 연결된 주소/);
  assert.match(runTeam({ available: true, user: null }, null).teamState.textContent, /로그인하면/);
  const off = runTeam(u, { available: false, team: null });
  assert.match(off.teamState.textContent, /팀 기능은 준비 중입니다/); assert.equal(off.teamOwner.hidden, true); assert.equal(off.joinForm.hidden, true); assert.equal(off.teamLeave.hidden, true);
  assert.match(runTeam(u, { available: true, team: null, error: '서버 오류(500)' }).teamState.textContent, /불러오지 못했습니다\(서버 오류\(500\)\)/);
  const own = runTeam(u, T(true, true, [{ email: 'a@b.co' }, { email: '<x>@b.co' }]));
  assert.equal(own.teamOwner.hidden, false); assert.equal(own.joinForm.hidden, true); assert.equal(own.teamLeave.hidden, true);
  assert.match(own.teamList.innerHTML, /data-rm="a@b\.co"/); assert.doesNotMatch(own.teamList.innerHTML, /<x>/);
  assert.match(own.teamState.textContent, /당산점 팀 소유자입니다\. 팀원 2명/); assert.equal(own.teamTag.textContent, '소유자');
  for (const active of [true, false]) { // 유료 여부와 상관없이 직원은 팀원: 초대·참여 폼 없음
    const mem = runTeam(u, T(false, active));
    assert.equal(mem.teamOwner.hidden, true); assert.equal(mem.joinForm.hidden, true); assert.equal(mem.teamLeave.hidden, false); assert.equal(mem.teamList.innerHTML, '');
    assert.equal(mem.teamTag.hidden, false); assert.equal(mem.teamTag.textContent, '팀원');
    assert.match(mem.teamState.textContent, /^당산점 팀원입니다\. 결제와 팀원 관리는 소유자가/);
  }
  assert.match(runTeam(u, T(false, true, [], '')).teamState.textContent, /^브랜드 팀원입니다/, '표시명이 없어도 소유자 ID나 자기 매장 이름을 쓰지 않음');
  assert.equal(runTeam(u, T(true, false, [{ email: 'a@b.co' }])).teamTag.textContent, '소유자', '미결제여도 팀원이 있으면 소유자');
  const none = runTeam(u, T(true, true));
  assert.equal(none.teamOwner.hidden, false); assert.equal(none.joinForm.hidden, false); assert.equal(none.teamTag.hidden, true);
  // 요청은 같은 출처 api(client) 경유, 미배포(404 등)는 준비 중 안내
  for (const re of [/api\.teamInvite\(email\)/, /api\.teamJoin\(code\)/, /api\.teamRemove\(email\)/, /api\.teamLeave\(\)/]) assert.match(script, re);
  assert.match(script, /\[404, 405, 501\]\.includes\(e\.status\) \? '팀 기능은 아직 준비 중입니다'/);
  assert.match(script, /메일은 보내지 않았습니다/);
});

test('dash.js·cloud.js import에 캐시 무효화 버전 쿼리가 붙음', () => {
  assert.match(index, /import \* as C from '\.\/tool\/cloud\.js\?v=brand1';/);
  assert.match(index, /import \* as D from '\.\/tool\/dash\.js\?v=12a44f4';/);
  assert.doesNotMatch(index, /from '\.\/tool\/dash\.js';/);
});

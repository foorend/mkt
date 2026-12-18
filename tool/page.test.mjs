// 실행: node --test tool/
// 화면 문구·연결 점검(정적). 브라우저 동작은 별도로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const index = read('../index.html'), gate = read('./gate.js');
const pages = [index, read('./record.html'), read('./keyword.html')];

test('PRO는 월 200,000원, 사전 신청자 첫 달만 100,000원, 1회 결제·과장 문구 없음', () => {
  assert.match(index, /PRO 월 200,000원 구독으로/);
  assert.match(index, /<b>월 200,000원<\/b>/);
  assert.match(index, /첫 달만 100,000원\(50%\)이고, 2개월차부터 월 200,000원/);
  for (const p of [read('./record.html'), read('./keyword.html')]) assert.match(p, /PRO 월 구독\(월 200,000원\)/);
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

test('구독 신청에 사전 신청 선택지와 #early 링크, 일반 구독·네이버 폼은 그대로', () => {
  const proSec = index.match(/<section class="sec" id="pro">[\s\S]*?<\/section>/)[0];
  assert.match(proSec, /1\. 일반 구독 신청<\/b> · 월 200,000원/);
  assert.match(proSec, /2\. 출시 알림 사전 신청<\/b> · 첫 달 100,000원, 2개월차부터 월 200,000원/);
  assert.match(proSec, /<a class="btn sm" href="#early" id="toEarly">/);
  assert.match(proSec, /id="proAsk"/); assert.match(index, /<form id="ask">/);
});

// 사전 신청 스크립트를 가짜 DOM·fetch로 돌려 본다
// 요소의 hidden 초기값은 index.html 태그에 hidden 속성이 있는지로 정한다
const tagOf = id => index.match(new RegExp(`<[a-z]+\\b[^>]*\\bid="${id}"[^>]*>`))?.[0];
const hiddenAtLoad = id => /\shidden(?=[\s>])/.test(tagOf(id) || '');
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

test('테스트 결제 버튼: 서버 amount를 쓰고, 없거나 이상하면 정가 200,000원', () => {
  const draw = script.match(/function drawBill\(\) \{[\s\S]*?\n\}/)[0];
  const run = b => { const el = {}; const $ = id => el[id] ??= { hidden: false, textContent: '' };
    new Function('$', 'auth', 'bill', 'BILL_TEXT', 'C', 'won', 'PRICE', draw + '\ndrawBill();')($, { user: { id: 'u' } }, { enabled: true, uid: 'u', state: { status: 'none' }, ...b }, {}, { syncText: x => x }, n => n.toLocaleString('ko-KR'), 200000);
    return el.billStart.textContent; };
  assert.equal(run({}), '카드 등록하고 월 200,000원 자동결제');
  assert.equal(run({ amount: null }), '카드 등록하고 월 200,000원 자동결제');
  assert.equal(run({ amount: '100000' }), '카드 등록하고 월 200,000원 자동결제');
  assert.equal(run({ amount: 0 }), '카드 등록하고 월 200,000원 자동결제');
  assert.equal(run({ amount: 100000 }), '카드 등록하고 월 100,000원 자동결제');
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
  assert.match(gate, /subscription\/access\.js/);
});

test('미연결 표시와 예시 표기', () => {
  assert.match(index, /연결 안 됨/);
  assert.match(index, /가상 데이터/);
  assert.match(index, /메타<\/span> \(인스타그램, 페이스북\) 광고/);
  assert.match(index, /대행 전용/);
});

const script = index.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const line = start => script.split('\n').find(l => l.startsWith(start));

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

test('PRO 신청은 #pro 안의 독립 폼, 월 200,000원, 동의·메일 앱 안내', () => {
  const proSec = index.match(/<section class="sec" id="pro">[\s\S]*?<\/section>/)[0];
  const f = proSec.match(/<form class="form proform" id="proAsk">[\s\S]*?<\/form>/);
  assert.ok(f, 'PRO 폼이 #pro 구역 안에 있어야 함');
  assert.match(proSec, /월 200,000원/);
  assert.match(f[0], /id="pAgree" required/); assert.match(f[0], /메일 앱/);
  assert.doesNotMatch(f[0], /플레이스|광고비 별도/);
  // mailto 두 개가 서로 다른 제목으로 나뉜다
  assert.match(script, /\$\('ask'\)\.addEventListener\('submit'[\s\S]*?mail\('\[MKT IN SEOUL\] ' \+ PLACE/);
  assert.match(script, /\$\('proAsk'\)\.addEventListener\('submit'[\s\S]*?mail\('\[MKT IN SEOUL\] ' \+ PRO_PLAN/);
});

test('상단 구독 신청·잠금 CTA·이용권 창 신청은 모두 #pro로, 대행 폼으로 가지 않음', () => {
  assert.match(index, /<a class="btn sm pri" href="#pro">구독 신청<\/a>/);
  assert.match(index, /id="dlgApply"/); assert.match(index, /href="#pro" id="dlgApply"/);
  assert.match(line('const lockline'), /href="#pro"/);
  assert.match(script, /closest\('a\[href="#pro"\]'\)[\s\S]{0,80}goPro\(\)/);
  assert.match(script, /function goPro\(\) \{ \$\('proAsk'\)\.scrollIntoView/);
});

test('잠긴 줄은 실제 값 대신 가림 글자만 넣는다(복사·선택·인쇄 우회 방지)', () => {
  let sub = { ok: false };
  const f = new Function('sub', [line('const mask'), line('const table'), line('const pro ='), line('const lockline'), 'return { table, vis, lockline, set: v => { sub.ok = v; } };'].join('\n'));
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
    /rows, vis\(rows\.length\)\);\n  \$\('repTable'\)/]) // 성적표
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
    assert.match(el.dmCta.innerHTML, o.pro ? /id="dmMine"/ : /href="#pro">PRO 월 구독 신청/);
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
  assert.match(script, /'codeIn', \.\.\.DM_FIELDS\]\.forEach/); // 계정 바뀌면 맞춤 입력 비움
});

test('기존 저장 키를 지우는 코드 없음', () => {
  for (const p of pages) assert.doesNotMatch(p, /localStorage\.(removeItem|clear)\(/);
});

test('dash.js import에 캐시 무효화 버전 쿼리가 붙음', () => {
  assert.match(index, /import \* as D from '\.\/tool\/dash\.js\?v=12a44f4';/);
  assert.doesNotMatch(index, /from '\.\/tool\/dash\.js';/);
});

// 실행: node --test tool/
// 화면 문구·연결 점검(정적). 브라우저 동작은 별도로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const index = read('../index.html'), gate = read('./gate.js');
const pages = [index, read('./record.html'), read('./keyword.html')];

test('PRO는 월 100,000원 구독 하나, 1회 결제 문구 없음', () => {
  assert.match(index, /월 100,000원/);
  for (const p of pages) assert.doesNotMatch(p, /1회|한 번 결제|한 번에|평생|영구/);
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

test('PRO 신청은 #pro 안의 독립 폼, 월 100,000원, 동의·메일 앱 안내', () => {
  const proSec = index.match(/<section class="sec" id="pro">[\s\S]*?<\/section>/)[0];
  const f = proSec.match(/<form class="form proform" id="proAsk">[\s\S]*?<\/form>/);
  assert.ok(f, 'PRO 폼이 #pro 구역 안에 있어야 함');
  assert.match(proSec, /월 100,000원/);
  assert.match(f[0], /id="pAgree" required/); assert.match(f[0], /메일 앱/);
  assert.doesNotMatch(f[0], /200,000|플레이스/);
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

test('기존 저장 키를 지우는 코드 없음', () => {
  for (const p of pages) assert.doesNotMatch(p, /localStorage\.(removeItem|clear)\(/);
});

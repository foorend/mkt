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

test('기존 저장 키를 지우는 코드 없음', () => {
  for (const p of pages) assert.doesNotMatch(p, /localStorage\.(removeItem|clear)\(/);
});

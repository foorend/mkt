// 실행: node --test subscription/
// 화면 연결층: 공개키 미설정이면 어떤 값으로도 열리지 않고, 예전 공용 코드는 권한이 아님.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeys, issueLicense, renewLicenseToken } from './issue.mjs';
import { access, register, statusInfo, LEGACY_KEY, PRICE, EARLY_PRICE } from './access.js';
import { PUBLIC_JWK } from './config.js';
import { STORAGE_KEY } from './license.js';

const DAY = 86400000, NOW = Date.parse('2027-01-10T00:00:00Z');
const { privatePem, publicJwk } = generateKeys();
const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };

test('기본 공개키는 비어 있고 월 200,000원, 사전 신청 첫 달만 100,000원', () => {
  assert.equal(PUBLIC_JWK, null);
  assert.equal(PRICE, 200000);
  assert.equal(EARLY_PRICE, 100000);
  assert.equal(EARLY_PRICE * 2, PRICE); // 50%
});

test('공개키 미설정: 유효 이용권·예전 코드가 있어도 잠김, 저장도 안 함', async () => {
  const t = issueLicense(privatePem, { sub: 'shop01', from: NOW });
  const s = mem({ [STORAGE_KEY]: t, [LEGACY_KEY]: 'a3791ce872df5abf5e210e80dc1040bab0e8b0ed79d35887c99bfb61e4f0a4ac' });
  assert.deepEqual(await access(s, NOW), { ok: false, status: 'unconfigured' });
  const s2 = mem();
  const r = await register(t, s2, NOW);
  assert.equal(r.ok, false); assert.equal(r.renewed, false); assert.equal(s2.getItem(STORAGE_KEY), null);
  assert.equal(statusInfo(r).label, 'PRO 준비 중');
});

test('예전 공용 코드만 있으면 none(잠김), 값은 지우지 않음', async () => {
  const s = mem({ [LEGACY_KEY]: 'old', 'mkt-record': '{"sales":[{"date":"2026-12-01","amount":1}]}' });
  assert.equal((await access(s, NOW, publicJwk)).status, 'none');
  assert.equal(s.getItem(LEGACY_KEY), 'old');
  assert.ok(s.getItem('mkt-record'));
});

test('운영자 수동 발급 → 등록 → 만료 임박 → 만료 → 갱신', async () => {
  const s = mem();
  const t1 = issueLicense(privatePem, { sub: 'shop01', from: NOW });
  const r1 = await register(t1, s, NOW, publicJwk);
  assert.equal(r1.renewed, true); assert.equal(statusInfo(r1).tone, 'on');
  assert.equal((await access(s, NOW + 28 * DAY, publicJwk)).status, 'expiring');
  const exp = await access(s, NOW + 40 * DAY, publicJwk);
  assert.equal(exp.ok, false); assert.equal(exp.status, 'expired');
  assert.match(statusInfo(exp).detail, /기록은 이 기기에 그대로/);
  const t2 = renewLicenseToken(privatePem, t1, { now: NOW + 40 * DAY });
  assert.equal((await register(t2, s, NOW + 40 * DAY, publicJwk)).renewed, true);
  assert.equal((await access(s, NOW + 41 * DAY, publicJwk)).ok, true);
});

test('빈 값·위조·다른 고객', async () => {
  const s = mem();
  assert.equal((await register('  ', s, NOW, publicJwk)).status, 'invalid');
  assert.equal((await register('abc.def', s, NOW, publicJwk)).status, 'invalid');
  const other = generateKeys();
  assert.equal((await register(issueLicense(other.privatePem, { sub: 'x', from: NOW }), s, NOW, publicJwk)).status, 'invalid');
  await register(issueLicense(privatePem, { sub: 'shop01', from: NOW }), s, NOW, publicJwk);
  const r = await register(issueLicense(privatePem, { sub: 'shop02', months: 3, from: NOW }), s, NOW, publicJwk);
  assert.equal(r.renewed, false); assert.equal(r.reason, '고객 불일치');
  for (const st of ['none', 'notyet', 'invalid']) assert.ok(statusInfo({ status: st, payload: { nbf: NOW / 1000, exp: NOW / 1000 } }).detail);
});

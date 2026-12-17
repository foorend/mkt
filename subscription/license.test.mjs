// 실행: node --test subscription/
// 테스트 키는 메모리에서만 만들고 파일로 저장하지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeys, issueLicense, renewLicenseToken, decodeLicense } from './issue.mjs';
import { verifyLicense, renewLicense, loadLicense, saveLicense, STORAGE_KEY } from './license.js';

const DAY = 86400000;
const NOW = Date.parse('2027-01-10T00:00:00Z');
const { privatePem, publicJwk } = generateKeys();
const other = generateKeys();

const memStore = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

test('발급한 이용권이 브라우저 검증을 통과', async () => {
  const t = issueLicense(privatePem, { sub: 'shop01', days: 31, from: NOW });
  const r = await verifyLicense(t, publicJwk, NOW + DAY);
  assert.equal(r.ok, true);
  assert.equal(r.status, 'active');
  assert.equal(r.payload.sub, 'shop01');
  assert.equal(r.daysLeft, 30);
});

test('만료 임박·만료·시작 전 상태', async () => {
  const t = issueLicense(privatePem, { sub: 'shop01', days: 31, from: NOW });
  assert.equal((await verifyLicense(t, publicJwk, NOW + 27 * DAY)).status, 'expiring');
  const exp = await verifyLicense(t, publicJwk, NOW + 31 * DAY);
  assert.equal(exp.status, 'expired');
  assert.equal(exp.ok, false);
  assert.equal((await verifyLicense(t, publicJwk, NOW - DAY)).status, 'notyet');
});

test('위조·다른 키·형식 오류는 invalid', async () => {
  const t = issueLicense(privatePem, { sub: 'shop01', days: 31, from: NOW });
  const [body, sig] = t.split('.');
  const p = decodeLicense(t);
  const forged = Buffer.from(JSON.stringify({ ...p, exp: p.exp + 365 * 86400 })).toString('base64url');
  assert.equal((await verifyLicense(`${forged}.${sig}`, publicJwk, NOW)).status, 'invalid');
  assert.equal((await verifyLicense(t, other.publicJwk, NOW)).status, 'invalid');
  for (const x of ['', 'abc', `${body}.${sig}.x`, `${body}.!!`]) {
    assert.equal((await verifyLicense(x, publicJwk, NOW)).status, 'invalid');
  }
});

const sec = (iso) => Date.parse(iso) / 1000;

test('갱신은 남은 기간 뒤에 달력 한 달을 이어 붙이고 효력은 지금부터', async () => {
  const t1 = issueLicense(privatePem, { sub: 'shop01', from: NOW });
  assert.equal(decodeLicense(t1).exp, sec('2027-02-10T00:00:00Z'));
  const t2 = renewLicenseToken(privatePem, t1, { now: NOW + 20 * DAY });
  assert.equal(decodeLicense(t2).exp, sec('2027-03-10T00:00:00Z'));
  assert.equal(decodeLicense(t2).nbf, Math.floor((NOW + 20 * DAY) / 1000));
  const late = renewLicenseToken(privatePem, t1, { now: NOW + 40 * DAY });
  assert.equal(decodeLicense(late).nbf, Math.floor((NOW + 40 * DAY) / 1000));
  assert.equal(decodeLicense(late).exp, sec('2027-03-19T00:00:00Z'));
  const byDays = renewLicenseToken(privatePem, t1, { days: 10, now: NOW + 20 * DAY });
  assert.equal(decodeLicense(byDays).exp, decodeLicense(t1).exp + 10 * 86400);
});

test('조기 갱신: 기존 만료 전에 새 이용권이 즉시 등록되고 잔여 기간 보존', async () => {
  const s = memStore();
  const t1 = issueLicense(privatePem, { sub: 'shop01', from: NOW });
  await saveLicense(t1, publicJwk, s, NOW);
  for (const early of [1, 15, 30]) {
    const now = NOW + early * DAY;
    const t2 = renewLicenseToken(privatePem, t1, { now });
    const r = await saveLicense(t2, publicJwk, s, now);
    assert.equal(r.renewed, true, `${early}일째 갱신`);
    assert.equal(r.ok, true);
    assert.equal(s.getItem(STORAGE_KEY), t2);
    // 기존 만료(2/10)까지 남은 기간 + 한 달 = 3/10
    assert.equal(r.payload.exp, sec('2027-03-10T00:00:00Z'));
    assert.equal((await loadLicense(publicJwk, s, now)).ok, true);
    // 옛 이용권을 다시 넣어도 되돌아가지 않음
    assert.equal((await saveLicense(t1, publicJwk, s, now)).renewed, false);
    assert.equal(s.getItem(STORAGE_KEY), t2);
    s.setItem(STORAGE_KEY, t1); // 다음 반복 준비
  }
  // 이어진 기간 안에서 끊김 없음: 기존 만료 직전·직후 모두 유효
  const t2 = renewLicenseToken(privatePem, t1, { now: NOW + 25 * DAY });
  assert.equal((await verifyLicense(t2, publicJwk, sec('2027-02-10T00:00:00Z') * 1000 - 1000)).ok, true);
  assert.equal((await verifyLicense(t2, publicJwk, sec('2027-02-10T00:00:00Z') * 1000 + 1000)).ok, true);
});

test('달력 한 달: 말일 보정·윤년·연말·한국 시간 기준', () => {
  const exp = (fromIso, months) => decodeLicense(issueLicense(privatePem, { sub: 's', months, from: Date.parse(fromIso) })).exp;
  // 한국 시간 1/31 09:00 → 2/28 (평년), 2028년은 2/29 (윤년)
  assert.equal(exp('2027-01-31T00:00:00Z'), sec('2027-02-28T00:00:00Z'));
  assert.equal(exp('2028-01-31T00:00:00Z'), sec('2028-02-29T00:00:00Z'));
  assert.equal(exp('2027-03-31T00:00:00Z'), sec('2027-04-30T00:00:00Z'));
  assert.equal(exp('2027-12-31T00:00:00Z'), sec('2028-01-31T00:00:00Z'));
  assert.equal(exp('2027-08-31T00:00:00Z', 6), sec('2028-02-29T00:00:00Z'));
  // UTC로는 2/28 23:00이지만 한국 시간은 3/1 08:00 → 4/1 08:00 KST
  assert.equal(exp('2027-02-28T23:00:00Z'), sec('2027-03-31T23:00:00Z'));
  // UTC로는 1/30 20:00이지만 한국 시간은 1/31 05:00 → 2/28 05:00 KST
  assert.equal(exp('2027-01-30T20:00:00Z'), sec('2027-02-27T20:00:00Z'));
});

test('브라우저 저장: 연장만 받고 다른 고객·짧은 기간은 거절', async () => {
  const s = memStore();
  assert.equal((await loadLicense(publicJwk, s, NOW)).status, 'none');
  const t1 = issueLicense(privatePem, { sub: 'shop01', days: 31, from: NOW });
  assert.equal((await saveLicense(t1, publicJwk, s, NOW)).renewed, true);

  const t2 = renewLicenseToken(privatePem, t1, { now: NOW + 28 * DAY });
  const r = await saveLicense(t2, publicJwk, s, NOW + 28 * DAY);
  assert.equal(r.renewed, true);
  assert.equal(s.getItem(STORAGE_KEY), t2);

  const shorter = issueLicense(privatePem, { sub: 'shop01', days: 3, from: NOW });
  assert.equal((await saveLicense(shorter, publicJwk, s, NOW + DAY)).renewed, false);
  const stranger = issueLicense(privatePem, { sub: 'shop02', days: 90, from: NOW });
  assert.equal((await saveLicense(stranger, publicJwk, s, NOW + DAY)).renewed, false);
  assert.equal(s.getItem(STORAGE_KEY), t2);

  assert.equal((await loadLicense(publicJwk, s, NOW + 61 * DAY)).status, 'expired');
});

test('발급 입력 검사', () => {
  assert.throws(() => issueLicense(privatePem, { sub: '', days: 31 }));
  assert.throws(() => issueLicense(privatePem, { sub: 'a b', days: 31 }));
  assert.throws(() => issueLicense(privatePem, { sub: 'shop', days: 0 }));
  assert.throws(() => issueLicense(privatePem, { sub: 'shop', months: 0 }));
  assert.throws(() => issueLicense(privatePem, { sub: 'shop', months: 1, days: 31 }));
});

#!/usr/bin/env node
// MKT IN SEOUL 월 구독 이용권 발급 CLI (운영자 로컬 전용, Node 내장 crypto만 사용)
//
//   node issue.mjs keygen <폴더>                     개인키(private.pem)·공개키(public.jwk.json) 생성
//   node issue.mjs issue --key <private.pem> --sub <고객ID> [--months 1 | --days N] [--from 2027-01-01]
//   node issue.mjs renew --key <private.pem> --token <기존이용권> [--months 1 | --days N]
//   기본 기간은 달력 기준 1개월(한국 시간, 없는 날짜는 말일로 보정)
//
// 개인키는 저장소·웹에 올리지 않는다. 브라우저에는 public.jwk.json 내용만 넣는다.

import { generateKeyPairSync, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DAY = 86400;
const b64url = (buf) => Buffer.from(buf).toString('base64url');

export function generateKeys() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    publicJwk: publicKey.export({ format: 'jwk' }),
  };
}

// 달력 기준 n개월 뒤 (한국 시간 기준, 없는 날짜는 그 달 말일로: 1/31 + 1개월 = 2/28 또는 2/29)
const KST = 9 * 3600 * 1000;
export function addMonths(ms, n) {
  const d = new Date(ms + KST);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const t = Date.UTC(y, m, Math.min(d.getUTCDate(), last),
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
  return t - KST;
}

// from: 이용 기간 시작(만료일 계산 기준), nbf: 이용권이 효력을 갖는 시각(기본은 from)
// 기간은 months(기본 1개월, 달력 기준) 또는 days 중 하나만 준다.
export function issueLicense(privatePem, { sub, months, days, from = Date.now(), nbf = from }) {
  if (!sub || !/^[\w.@-]{1,64}$/.test(sub)) throw new Error('고객ID(sub)가 올바르지 않습니다');
  if (months !== undefined && days !== undefined) throw new Error('months와 days 중 하나만');
  if (days !== undefined) {
    if (!Number.isInteger(days) || days < 1 || days > 400) throw new Error('days는 1~400 정수');
  } else {
    months ??= 1;
    if (!Number.isInteger(months) || months < 1 || months > 12) throw new Error('months는 1~12 정수');
  }
  if (nbf > from) throw new Error('nbf는 from보다 늦을 수 없음');
  const end = days !== undefined ? from + days * DAY * 1000 : addMonths(from, months);
  const payload = {
    v: 1, sub, plan: 'monthly', iat: Math.floor(Date.now() / 1000),
    nbf: Math.floor(nbf / 1000), exp: Math.floor(end / 1000),
  };
  const body = b64url(JSON.stringify(payload));
  const key = createPrivateKey(privatePem);
  const sig = sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' });
  return `${body}.${b64url(sig)}`;
}

export function decodeLicense(token) {
  return JSON.parse(Buffer.from(String(token).split('.')[0], 'base64url').toString());
}

// 남은 기간을 잃지 않도록 max(기존 만료, 지금)부터 기간을 이어 붙이고,
// 효력은 지금부터 바로 시작해 만료 전에 받아도 즉시 기존 이용권을 대체할 수 있게 한다.
export function renewLicenseToken(privatePem, oldToken, { months, days, now = Date.now() } = {}) {
  const old = decodeLicense(oldToken);
  return issueLicense(privatePem, { sub: old.sub, months, days, from: Math.max(old.exp * 1000, now), nbf: now });
}

export function publicJwkFromPrivate(privatePem) {
  return createPublicKey(createPrivateKey(privatePem)).export({ format: 'jwk' });
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[++i];
  return o;
}

function main([cmd, ...rest]) {
  const a = args(rest);
  const days = a.days !== undefined ? Number(a.days) : undefined;
  const months = a.months !== undefined ? Number(a.months) : undefined;
  if (cmd === 'keygen') {
    const dir = rest[0];
    if (!dir) throw new Error('폴더를 지정하세요');
    const pem = join(dir, 'private.pem');
    if (existsSync(pem)) throw new Error(`이미 있습니다: ${pem}`);
    mkdirSync(dir, { recursive: true });
    const k = generateKeys();
    writeFileSync(pem, k.privatePem, { mode: 0o600 });
    writeFileSync(join(dir, 'public.jwk.json'), JSON.stringify(k.publicJwk, null, 2));
    console.log(`생성: ${pem}, ${join(dir, 'public.jwk.json')}`);
  } else if (cmd === 'issue') {
    const from = a.from ? Date.parse(a.from) : Date.now();
    if (Number.isNaN(from)) throw new Error('--from 날짜 오류');
    console.log(issueLicense(readFileSync(a.key, 'utf8'), { sub: a.sub, months, days, from }));
  } else if (cmd === 'renew') {
    console.log(renewLicenseToken(readFileSync(a.key, 'utf8'), a.token, { months, days }));
  } else {
    console.log('사용법: keygen <폴더> | issue --key <pem> --sub <ID> [--months N | --days N] [--from 날짜] | renew --key <pem> --token <이용권> [--months N | --days N]');
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}

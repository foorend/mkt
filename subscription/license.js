// MKT IN SEOUL 월 구독 이용권 검증 (브라우저 ES 모듈, WebCrypto만 사용)
// 이용권 형식: base64url(JSON 내용) + "." + base64url(ECDSA P-256 / SHA-256 서명, r||s 64바이트)
// 내용: { v:1, sub:"고객ID", plan:"monthly", iat, nbf, exp }  (초 단위 epoch)

const enc = new TextEncoder();
const dec = new TextDecoder();
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIG = { name: 'ECDSA', hash: 'SHA-256' };
export const STORAGE_KEY = 'mkt-subscription';
export const EXPIRING_DAYS = 5;

export function b64urlToBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export function importPublicKey(jwk) {
  return crypto.subtle.importKey('jwk', jwk, ALG, false, ['verify']);
}

// 결과: { ok, status: 'active'|'expiring'|'expired'|'notyet'|'invalid', payload?, daysLeft?, reason? }
export async function verifyLicense(token, publicJwk, now = Date.now()) {
  try {
    const [body, sig, extra] = String(token).trim().split('.');
    if (!body || !sig || extra !== undefined) return bad('형식 오류');
    const key = await importPublicKey(publicJwk);
    const okSig = await crypto.subtle.verify(SIG, key, b64urlToBytes(sig), enc.encode(body));
    if (!okSig) return bad('서명 불일치');
    const p = JSON.parse(dec.decode(b64urlToBytes(body)));
    if (p.v !== 1 || p.plan !== 'monthly' || !p.sub || !Number.isFinite(p.exp) || !Number.isFinite(p.nbf)) {
      return bad('내용 오류');
    }
    const t = Math.floor(now / 1000);
    if (t < p.nbf) return { ok: false, status: 'notyet', payload: p };
    const daysLeft = Math.ceil((p.exp - t) / 86400);
    if (t >= p.exp) return { ok: false, status: 'expired', payload: p, daysLeft: 0 };
    return { ok: true, status: daysLeft <= EXPIRING_DAYS ? 'expiring' : 'active', payload: p, daysLeft };
  } catch {
    return bad('해석 실패');
  }
}

function bad(reason) {
  return { ok: false, status: 'invalid', reason };
}

// 갱신: 새 이용권이 유효하고, 기존과 같은 고객이며, 만료일이 더 늦을 때만 교체
export async function renewLicense(oldToken, newToken, publicJwk, now = Date.now()) {
  const next = await verifyLicense(newToken, publicJwk, now);
  if (!next.ok) return { ...next, renewed: false };
  if (oldToken) {
    const prev = await verifyLicense(oldToken, publicJwk, now);
    if (prev.payload) {
      if (prev.payload.sub !== next.payload.sub) return { ...bad('고객 불일치'), renewed: false };
      if (next.payload.exp <= prev.payload.exp) return { ...bad('기존보다 짧은 기간'), renewed: false };
    }
  }
  return { ...next, renewed: true };
}

// 저장소(localStorage 등) 연동
export async function loadLicense(publicJwk, storage = globalThis.localStorage, now = Date.now()) {
  const token = storage?.getItem(STORAGE_KEY);
  if (!token) return { ok: false, status: 'none' };
  return verifyLicense(token, publicJwk, now);
}

export async function saveLicense(token, publicJwk, storage = globalThis.localStorage, now = Date.now()) {
  const r = await renewLicense(storage?.getItem(STORAGE_KEY), token, publicJwk, now);
  if (r.renewed) storage.setItem(STORAGE_KEY, String(token).trim());
  return r;
}

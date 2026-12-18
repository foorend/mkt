// 화면(index.html, tool/*.html)과 이용권 검증(license.js)을 잇는 얇은 층.
// 공개키가 설정되지 않았으면 어떤 값이 저장돼 있어도 PRO를 열지 않는다.
// 예전 공용 코드(localStorage 'mkt-pro')는 읽기만 하고 권한으로 쓰지 않으며 지우지도 않는다.
import { loadLicense, saveLicense } from './license.js';
import { PUBLIC_JWK } from './config.js';

export const PRICE = 200000; // 월 구독료(원)
export const EARLY_PRICE = 100000; // 출시 알림 사전 신청자의 첫 달만(50%). 2개월차부터 PRICE
export const LEGACY_KEY = 'mkt-pro';

export async function access(storage = globalThis.localStorage, now = Date.now(), jwk = PUBLIC_JWK) {
  if (!jwk) return { ok: false, status: 'unconfigured' };
  return loadLicense(jwk, storage, now);
}

export async function register(token, storage = globalThis.localStorage, now = Date.now(), jwk = PUBLIC_JWK) {
  if (!jwk) return { ok: false, status: 'unconfigured', renewed: false };
  if (!String(token ?? '').trim()) return { ok: false, status: 'invalid', reason: '빈 값', renewed: false };
  return saveLicense(token, jwk, storage, now);
}

export const kstDate = sec => new Date(sec * 1000).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });

// 화면 표시용 문구. tone: on | warn | bad | off
export function statusInfo(r) {
  const until = r.payload ? kstDate(r.payload.exp) : '';
  switch (r.status) {
    case 'unconfigured': return { tone: 'off', label: 'PRO 준비 중', detail: '구독 확인 설정이 아직 끝나지 않아 PRO를 열 수 없습니다. 무료 예시는 그대로 쓸 수 있습니다.' };
    case 'none': return { tone: 'off', label: '무료 예시', detail: '등록된 PRO 이용권이 없습니다. 월 구독을 신청하면 운영자가 확인 후 이용권을 보내 드립니다.' };
    case 'active': return { tone: 'on', label: 'PRO 이용 중', detail: `${until}까지 · ${r.daysLeft}일 남음` };
    case 'expiring': return { tone: 'warn', label: `PRO ${r.daysLeft}일 남음`, detail: `${until}에 끝납니다. 갱신 이용권을 받으면 남은 기간 뒤로 한 달이 이어집니다.` };
    case 'expired': return { tone: 'bad', label: 'PRO 만료', detail: `${until}에 끝났습니다. 입력한 기록은 이 기기에 그대로 있고, 갱신 이용권을 넣으면 다시 열립니다.` };
    case 'notyet': return { tone: 'off', label: 'PRO 시작 전', detail: `${kstDate(r.payload.nbf)}부터 열립니다.` };
    default: return { tone: 'bad', label: '이용권 확인 실패', detail: `이용권을 확인하지 못했습니다(${r.reason || '오류'}). 받은 문자열 전체를 그대로 붙여 넣었는지 확인해 주세요.` };
  }
}

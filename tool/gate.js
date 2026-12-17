// PRO 잠금. 페이지에 #gate(이용권 폼)와 #app이 있으면 유효한 월 이용권일 때 onOpen을 부른다.
// 예전 공용 코드(해시·영구 승인)는 더 이상 권한으로 쓰지 않는다. 저장된 값과 기록은 지우지 않는다.
import { access, register, statusInfo, LEGACY_KEY } from '../subscription/access.js';

export async function gate(onOpen) {
  const $ = id => document.getElementById(id);
  const open = r => {
    $('gate').hidden = true; $('app').hidden = false;
    if (r.status === 'expiring' && $('subNote')) $('subNote').textContent = statusInfo(r).detail;
    onOpen();
  };
  const r = await access(localStorage);
  if (r.ok) return open(r);
  $('gate').hidden = false;
  const msg = [r.status === 'none' ? '' : statusInfo(r).detail];
  if (localStorage.getItem(LEGACY_KEY)) msg.push('예전 PRO 코드는 월 구독으로 바뀌면서 더 이상 열리지 않습니다. 이 기기에 입력한 기록은 그대로 있습니다.');
  $('gateMsg').textContent = msg.filter(Boolean).join(' ');
  if (r.status === 'unconfigured') { $('code').disabled = true; $('gateForm').querySelector('button').disabled = true; }
  $('gateForm').onsubmit = async e => {
    e.preventDefault();
    const x = await register($('code').value, localStorage);
    if (x.renewed) return open(x);
    $('gateMsg').textContent = x.reason === '고객 불일치' ? '이미 다른 가게의 이용권이 이 기기에 등록돼 있습니다.'
      : x.reason === '기존보다 짧은 기간' ? '지금 등록된 이용권보다 기간이 짧습니다.' : statusInfo(x).detail;
  };
}

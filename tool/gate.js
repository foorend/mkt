// PRO 코드 잠금. 페이지에 #gate(코드 폼)와 #app이 있으면 맞는 코드일 때 onOpen을 부른다.
// ponytail: 코드 하나를 모든 PRO 고객이 같이 씀(해시만 저장). 결제·계정이 붙으면 서버 확인으로 바꿀 것
const HASH = 'a3791ce872df5abf5e210e80dc1040bab0e8b0ed79d35887c99bfb61e4f0a4ac';
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');

export function gate(onOpen) {
  const $ = id => document.getElementById(id);
  const open = () => { $('gate').hidden = true; $('app').hidden = false; onOpen(); };
  if (localStorage.getItem('mkt-pro') === HASH) return open();
  $('gate').hidden = false;
  $('gateForm').onsubmit = async e => {
    e.preventDefault();
    const h = await sha($('code').value.trim().toUpperCase());
    if (h === HASH) { localStorage.setItem('mkt-pro', h); open(); } else $('gateMsg').textContent = '코드가 맞지 않습니다.';
  };
}

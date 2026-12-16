// 검색어 만들기. 손님이 실제로 치는 '동네 + 업종/메뉴/상황' 조합을 만든다.
export const SITUATIONS = ['데이트', '회식', '혼밥', '가족 모임', '아이와', '반려견 동반', '주차', '단체', '조용한', '주말', '점심', '늦게까지'];

const list = s => [...new Set(String(s || '').split(/[,\n、·]/).map(x => x.trim()).filter(Boolean))];

// '성수동' → 성수동, 성수 / '뚝섬역' → 뚝섬역, 뚝섬
export function areaForms(areas) {
  const out = [];
  for (const a of list(areas)) {
    out.push(a);
    if (/[동역]$/.test(a) && a.length > 2) out.push(a.slice(0, -1));
  }
  return [...new Set(out)];
}

// '브런치 카페' → 브런치 카페, 브런치카페, 카페, 브런치
export function typeForms(type) {
  const t = String(type || '').trim().replace(/\s+/g, ' ');
  if (!t) return [];
  const w = t.split(' ');
  return [...new Set([t, w.join(''), ...(w.length > 1 ? [w.at(-1), w[0]] : [])])];
}

export function keywords({ name = '', areas = '', type = '', menus = '', situations = [] }) {
  const A = areaForms(areas), T = typeForms(type), M = list(menus), S = situations;
  const pair = (xs, ys, f = (x, y) => `${x} ${y}`) => xs.flatMap(x => ys.map(y => f(x, y)));
  const n = String(name).trim(), shortT = T.at(-2) ?? T[0]; // 짧은 업종 한 개(카페)
  const groups = [
    ['동네 + 업종', pair(A, T)],
    ['동네 + 메뉴', pair(A, M)],
    ['동네 + 상황', S.length && shortT ? pair(A, S, (a, s) => `${a} ${s} ${shortT}`) : []],
    ['동네 + 맛집', A.map(a => `${a} 맛집`).concat(M.length ? A.map(a => `${a} ${M[0]} 맛집`) : [])],
    ['가게 이름', n ? [n, ...A.slice(0, 2).map(a => `${a} ${n}`), ...M.slice(0, 2).map(m => `${n} ${m}`)] : []],
  ].map(([title, words]) => [title, [...new Set(words)]]).filter(([, w]) => w.length);
  return groups;
}

// 플레이스 소개글 초안: 검색어가 문장 안에 자연스럽게 들어가게
export function intro({ name = '', areas = '', type = '', menus = '', situations = [] }) {
  const A = list(areas), M = list(menus), t = String(type).trim();
  if (!A.length || !t) return '';
  const where = A.length > 1 ? `${A[0]}, ${A[1]} 근처` : A[0];
  const lines = [`${where}에 있는 ${t}${name ? ' ' + name.trim() : ''}입니다.`];
  if (M.length) lines.push(`대표 메뉴는 ${M.slice(0, 3).join(', ')}입니다.`);
  if (situations.length) lines.push(`${situations.slice(0, 3).join(', ')}에 들르기 좋습니다.`);
  return lines.join(' ');
}

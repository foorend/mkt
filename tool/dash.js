// MKT IN SEOUL 대시보드 계산. index.html과 dash.test.mjs가 같이 쓴다. 화면 코드는 여기 두지 않는다.
// 매출 기록은 record.html과 같은 저장소(mkt-record.sales)를 쓴다: {date, amount, orders, ad, adNaver?, adMeta?}
import { toDay, fromDay } from './record.js';
export { toDay, fromDay };

// ---------- CSV ----------
export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = String(text ?? '').replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
export const toCSV = rows => '﻿' + rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

const num = v => { const s = String(v ?? '').replace(/[,\s원₩]/g, ''); if (s === '') return 0; const n = +s; return Number.isFinite(n) ? n : NaN; };
const columns = (header, spec) => { const h = header.map(x => x.trim().toLowerCase().replace(/[\s()원]/g, ''));
  return Object.fromEntries(Object.entries(spec).map(([k, names]) => [k, h.findIndex(x => names.includes(x))])); };

export function normDate(s) {
  const m = String(s ?? '').trim().match(/^(\d{4})[-./년\s]+(\d{1,2})[-./월\s]+(\d{1,2})/);
  if (!m) return null;
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3] ? dt.toISOString().slice(0, 10) : null;
}

// ---------- 매출·광고비 ----------
export const SALES_HEAD = ['날짜', '매출', '주문수', '네이버광고비', '메타광고비'];
const SALES_COLS = { date: ['날짜', '일자', 'date'], amount: ['매출', '매출액', 'sales', 'amount'], orders: ['주문수', '주문', 'orders'], adNaver: ['네이버광고비', '네이버', 'naver'], adMeta: ['메타광고비', '메타', 'meta'] };

export function salesFromCSV(text) {
  const [header, ...body] = parseCSV(text), rows = [], errors = [];
  if (!header) return { rows, errors: ['빈 파일입니다.'] };
  const c = columns(header, SALES_COLS);
  if (c.date < 0 || c.amount < 0) return { rows, errors: ['첫 줄에 날짜와 매출 열이 있어야 합니다.'] };
  body.forEach((r, i) => {
    const line = i + 2, date = normDate(r[c.date]), raw = String(r[c.amount] ?? '').trim(), amount = num(raw);
    if (!date || raw === '' || !(amount >= 0)) return errors.push(`${line}번째 줄: 날짜나 매출을 읽지 못했습니다.`);
    const get = k => c[k] < 0 ? 0 : num(r[c[k]]);
    const d = { date, amount, orders: get('orders'), adNaver: get('adNaver'), adMeta: get('adMeta') };
    if (![d.orders, d.adNaver, d.adMeta].every(v => v >= 0)) return errors.push(`${line}번째 줄: 숫자가 아닌 값이 있습니다.`);
    rows.push({ ...d, ad: d.adNaver + d.adMeta > 0 });
  });
  return { rows, errors };
}
export const salesToCSV = days => toCSV([SALES_HEAD, ...[...days].sort((a, b) => a.date < b.date ? -1 : 1).map(d => [d.date, d.amount, d.orders || 0, d.adNaver || 0, d.adMeta || 0])]);
// 같은 날짜는 새 값으로 덮어쓴다. record.html처럼 최신 날짜가 앞에 온다.
export const mergeSales = (old, rows) => { const m = new Map(old.map(d => [d.date, d])); rows.forEach(d => m.set(d.date, { ...m.get(d.date), ...d }));
  return [...m.values()].sort((a, b) => a.date < b.date ? 1 : -1); };

export const spendOf = d => (+d.adNaver || 0) + (+d.adMeta || 0);
// end를 포함한 n일. offset만큼 앞으로 민 같은 길이 기간을 직전 기간으로 쓴다.
export const inWindow = (list, end, n, offset = 0) => { const e = toDay(end) - offset; return list.filter(d => { const t = toDay(d.date); return t > e - n && t <= e; }); };

export function stats(days) {
  const s = (k, l = days) => l.reduce((x, d) => x + (+d[k] || 0), 0);
  const withOrders = days.filter(d => +d.orders > 0);
  const amount = s('amount'), orders = s('orders'), naver = s('adNaver'), meta = s('adMeta'), spend = naver + meta;
  return { amount, orders, naver, meta, spend,
    ticket: orders ? s('amount', withOrders) / orders : null,   // 주문 수를 적은 날만으로 계산
    ratio: amount ? spend / amount : null,
    recorded: days.length, adNoSpend: days.filter(d => d.ad && !spendOf(d)).length };
}
export const comparePeriods = (days, end, n) => ({ cur: stats(inWindow(days, end, n)), prev: stats(inWindow(days, end, n, n)) });
export const change = (a, b) => a == null || b == null || !b ? null : (a - b) / b;
export const pointDiff = (a, b) => a == null || b == null ? null : (a - b) * 100; // %p

// 기록 없는 날은 null(0으로 그리지 않음)
export function series(days, end, n) {
  const m = new Map(days.map(d => [d.date, d])), t = toDay(end);
  return Array.from({ length: n }, (_, i) => { const date = fromDay(t - n + 1 + i), d = m.get(date);
    return { date, amount: d ? +d.amount || 0 : null, spend: d ? spendOf(d) : null }; });
}
export const niceMax = v => { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= v); };

// 손익분기: 광고비를 메우려면 몇 주문이 더 필요한가. variable = 원가·수수료 등 변동비율(%)
export function breakEven({ spend, ticket, variable }) {
  if (!(spend >= 0) || !(ticket > 0) || !(variable >= 0 && variable < 100)) return null;
  const margin = ticket * (1 - variable / 100), orders = Math.ceil(spend / margin);
  return { margin, orders, sales: orders * ticket };
}

// ---------- 바이럴 (Instagram · YouTube) ----------
export const KINDS = ['자연', '협찬', '미확인'];
export const POSTS_HEAD = ['날짜', '채널', '계정', '유형', '내용', '해시태그', '좋아요', '댓글', '조회수', '링크'];
const POST_COLS = { date: ['날짜', '게시일', 'date'], channel: ['채널', '플랫폼', 'channel'], account: ['계정', '작성자', 'account'], kind: ['유형', '구분', 'kind', 'type'],
  title: ['내용', '제목', '콘텐츠', 'title'], tags: ['해시태그', '태그', 'tags', 'hashtags'], likes: ['좋아요', 'likes'], comments: ['댓글', 'comments'], views: ['조회수', '조회', 'views'], url: ['링크', '주소', 'url'] };

// 유형 칸이 비어 있으면 본문의 광고 표기만 보고 협찬으로 잡는다. 표기가 없다고 자연으로 단정하지 않는다(미확인).
export function classify(kind, text = '') {
  const k = String(kind ?? '').trim().toLowerCase();
  if (/협찬|광고|유료|제공|sponsor|paid|^ad$/.test(k)) return '협찬';
  if (/자연|organic|일반/.test(k)) return '자연';
  if (/#(광고|협찬|유료광고|제품제공)|유료\s*광고|소정의|제품을?\s*제공|원고료|paid partnership/i.test(String(text))) return '협찬';
  return '미확인';
}
export const normChannel = s => { const v = String(s ?? '').toLowerCase(); return /insta|인스타|^ig$/.test(v) ? 'Instagram' : /youtube|유튜브|^yt$/.test(v) ? 'YouTube' : null; };
export const tagsOf = s => [...new Set(String(s ?? '').match(/#[^\s#,]+/g) || [])];
export const postKey = p => p.url || `${p.date}|${p.channel}|${p.account}|${p.title}`;
// 인스타그램 @a와 유튜브 @a는 다른 사람일 수 있다. 계정은 항상 채널과 묶어서 센다.
export const accountKey = p => `${p.channel}:${p.account}`;
export const reaction = p => (+p.likes || 0) + (+p.comments || 0);

// 서버 수집 결과·저장 데이터처럼 밖에서 온 게시물 객체를 화면이 쓰는 모양으로 맞춘다. 못 쓰는 값은 null.
export function normPost(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const date = normDate(p.date), channel = normChannel(p.channel), acc = String(p.account ?? '').trim().replace(/^@+/, '');
  if (!date || !channel || !acc) return null;
  const n = v => { const x = num(v); return x >= 0 ? x : 0; }, title = String(p.title ?? '').slice(0, 300);
  const tags = Array.isArray(p.tags) ? [...new Set(p.tags.filter(t => typeof t === 'string' && /^#[^\s#,]+$/.test(t)))].slice(0, 30) : tagsOf(p.tags);
  const url = String(p.url ?? '').trim();
  return { date, channel, account: '@' + acc, kind: KINDS.includes(p.kind) ? p.kind : classify(p.kind, title + ' ' + tags.join(' ')),
    title, tags, likes: n(p.likes), comments: n(p.comments), views: n(p.views), url: /^https?:\/\//i.test(url) ? url : '' };
}

export function postsFromCSV(text) {
  const [header, ...body] = parseCSV(text), rows = [], errors = [];
  if (!header) return { rows, errors: ['빈 파일입니다.'] };
  const c = columns(header, POST_COLS);
  if (c.date < 0 || c.channel < 0 || c.account < 0) return { rows, errors: ['첫 줄에 날짜·채널·계정 열이 있어야 합니다.'] };
  body.forEach((r, i) => {
    const line = i + 2, at = k => c[k] < 0 ? '' : String(r[c[k]] ?? '').trim();
    const date = normDate(at('date')), channel = normChannel(at('channel')), acc = at('account').replace(/^@/, '');
    if (!date || !acc) return errors.push(`${line}번째 줄: 날짜나 계정을 읽지 못했습니다.`);
    if (!channel) return errors.push(`${line}번째 줄: 채널은 Instagram·YouTube만 받습니다.`);
    const likes = num(at('likes')), comments = num(at('comments')), views = num(at('views'));
    if (![likes, comments, views].every(v => v >= 0)) return errors.push(`${line}번째 줄: 숫자가 아닌 값이 있습니다.`);
    const title = at('title'), tags = tagsOf(at('tags') + ' ' + title);
    rows.push({ date, channel, account: '@' + acc, kind: classify(at('kind'), title + ' ' + tags.join(' ')), title, tags, likes, comments, views, url: /^https?:\/\//.test(at('url')) ? at('url') : '' });
  });
  return { rows, errors };
}
export const mergePosts = (old, rows) => { const m = new Map(old.map(p => [postKey(p), p])); rows.forEach(p => m.set(postKey(p), p)); return sortLatest([...m.values()]); };
export const sortLatest = posts => [...posts].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
export const filterPosts = (posts, { channel = '', kind = '' } = {}) => sortLatest(posts.filter(p => (!channel || p.channel === channel) && (!kind || p.kind === kind)));
export const countKinds = posts => Object.fromEntries(KINDS.map(k => [k, posts.filter(p => p.kind === k).length]));

// end에서 거꾸로 7일씩 묶은 주별 언급 수
export function mentionTrend(posts, end, weeks = 8) {
  const t = toDay(end);
  return Array.from({ length: weeks }, (_, i) => { const hi = t - (weeks - 1 - i) * 7, lo = hi - 6;
    const a = posts.filter(p => { const d = toDay(p.date); return d >= lo && d <= hi; });
    return { start: fromDay(lo), end: fromDay(hi), total: a.length, ...countKinds(a) }; });
}
export function topTags(posts, k = 8) {
  const m = new Map(); posts.forEach(p => (p.tags || []).forEach(t => m.set(t, (m.get(t) || 0) + 1)));
  return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, k);
}
export function topAccounts(posts, k = 8) {
  const m = new Map();
  posts.forEach(p => { const k = accountKey(p), g = m.get(k) || { account: p.account, channel: p.channel, count: 0, reactions: 0, kinds: { 자연: 0, 협찬: 0, 미확인: 0 } };
    g.count++; g.reactions += reaction(p); if (p.kind in g.kinds) g.kinds[p.kind]++; m.set(k, g); });
  return [...m.values()].sort((a, b) => b.count - a.count || b.reactions - a.reactions).slice(0, k);
}
export const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// 기존 작성자와 비슷한 후보: 같은 채널에서 같은 해시태그로 우리 가게를 쓴 다른 계정. 공통 태그 많은 순, 반응 중앙값 높은 순.
// 가진 게시물 밖의 계정을 지어내지 않는다.
export function similarAccounts(posts, source, k = 4) {
  const tags = new Set(source.tags), by = new Map();
  posts.forEach(p => { if (p.account === source.account || p.channel !== source.channel) return;
    const g = by.get(p.account) || { account: p.account, channel: p.channel, shared: new Set(), reactions: [], posts: 0, sponsored: 0 };
    (p.tags || []).forEach(t => tags.has(t) && g.shared.add(t)); g.reactions.push(reaction(p)); g.posts++; if (p.kind === '협찬') g.sponsored++; by.set(p.account, g); });
  return [...by.values()].filter(g => g.shared.size).map(g => ({ ...g, shared: [...g.shared], median: median(g.reactions) }))
    .sort((a, b) => b.shared.length - a.shared.length || b.median - a.median).slice(0, k);
}

// 협찬 게시일 전 w일과 그날부터 w일: 자연 언급과 같은 기간 매출. 시간상 비교일 뿐 인과가 아니다.
export function sponsorEffect(posts, days, date, w = 7) {
  const t = toDay(date), pick = (l, lo, hi) => l.filter(x => { const d = toDay(x.date); return d >= lo && d <= hi; });
  const side = (lo, hi) => { const nat = pick(posts, lo, hi).filter(x => x.kind === '자연'), s = pick(days, lo, hi);
    return { from: fromDay(lo), to: fromDay(hi), natural: nat.length, reactions: nat.reduce((a, x) => a + reaction(x), 0), amount: s.reduce((a, x) => a + (+x.amount || 0), 0), recorded: s.length }; };
  return { before: side(t - w, t - 1), after: side(t, t + w - 1) };
}

export const SEED_STATUS = ['후보', '연락함', '답장 받음', '협찬 확정', '게시 완료', '보류'];
export function dmText({ store, account, isAuthor, title, channel, offer }) {
  const hi = `안녕하세요, ${account}님. ${store || '저희 가게'}입니다.`;
  const why = isAuthor ? `저희 가게를 소개해 주신 '${title}' 게시물 잘 봤습니다. 감사합니다.` : `저희 메뉴를 '${title}' 같은 형식으로 소개해 주실 수 있을지 여쭤보려고 연락드렸습니다.`;
  return `${hi} ${why}\n\n${offer || '식사 제공'} 조건으로 협찬을 제안드립니다. ${channel} 게시가 가능한지, 가능한 일정과 별도 제작비가 있다면 알려 주세요.\n\n대가를 받은 게시물에는 '광고' 또는 '협찬' 표시를 꼭 부탁드립니다. 편하게 검토해 주세요.`;
}

// 행사 초청 DM. 비운 칸은 ㅇㅇ으로 남겨 무엇을 채울지 보이게 한다. 예시(무료) 화면은 모든 값을 비워 부른다.
export const BLANK = 'ㅇㅇ';
const withWa = w => { const c = w.charCodeAt(w.length - 1) - 0xAC00; return w + (c >= 0 && c < 11172 && c % 28 ? '과' : '와'); };
export function inviteText(o = {}) {
  const v = k => String(o[k] ?? '').trim() || BLANK, acc = '@' + (String(o.account ?? '').trim().replace(/^@+/, '') || BLANK);
  const B = v('store'), S = v('sender'), P = v('partner'), E = v('event'), T = v('topic'), L = v('place'), O = v('offer');
  const D = String(o.date ?? '').trim() || 'ㅇ월 ㅇ일', H = String(o.time ?? '').trim() || 'ㅇ시', line = '─────────────';
  return [`[${B}] 안녕하세요, ${acc}님!`, `${B} 마케팅팀 ${S}입니다.`, '',
    `이번에 ${B}에서 ${withWa(P)} 함께 식음 이벤트를 주최하게 되어 연락드렸습니다.`,
    `오는 ${D}, ${E} 공개를 기념하는 행사를 열게 되었습니다. 평소 ${acc}님의 콘텐츠를 즐겨 보고 있어 꼭 모시고 싶은 마음에 초대의 말씀을 드립니다.`,
    `이번 행사의 주제는 '${T}'입니다. ${E}에 담긴 이야기와 맛을 가까이에서 경험하실 수 있도록 정성껏 준비하고 있습니다.`,
    '참석이 가능하시면 이 DM으로 회신 부탁드립니다. 자세한 안내를 바로 보내 드리겠습니다.', '', line, '',
    `${E} 런칭 이벤트`, '',
    `◼ 행사 주제: ${T}`, `◼ 일시: ${D} ${H} (일정이 어려우시면 조정할 수 있으니 편하게 말씀해 주세요)`, `◼ 장소: ${L}`,
    '◼ 프로그램', `  - 체험 세션: ${E} 소개와 시식`, `  - 디너 세션: ${B}에서 준비한 코스 디너`,
    '◼ 초청 인원: 본인 포함 2인', `◼ 혜택: ${O}`, '', line, '',
    '초청 일정이 임박하여 연락드리게 된 점 너그러이 양해 부탁드립니다.',
    '좌석이 한정되어 선착순으로 마감될 수 있어, 가능하시다면 빠른 회신 부탁드립니다.',
    "행사 뒤 게시물을 올려 주실 경우에는 '협찬' 표시를 꼭 부탁드립니다.", '',
    '귀한 시간 내어 읽어 주셔서 진심으로 감사드립니다.', `${B} 마케팅팀 ${S} 드림`].join('\n');
}
// 잠긴 화면에서 선명하게 보여 줄 앞 두 줄
export const dmHead = text => String(text).split('\n').slice(0, 2).join('\n');

// ---------- 예시(가상) 데이터: 고정 시드라 매번 같다 ----------
function rng(a) { return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const DOW = [1.35, .8, .85, .9, 1, 1.2, 1.45]; // 일~토
// 84일. 마지막 8주는 매일 광고비 10만~40만원(요일에 따라), 네이버 60% · 메타 40%
export function exampleDays(end = '2026-12-13', n = 84) {
  const R = rng(20261213), t = toDay(end);
  return Array.from({ length: n }, (_, i) => {
    const day = t - n + 1 + i, w = new Date(day * 864e5).getUTCDay(), ad = i >= n - 56;
    const spend = ad ? (10 + Math.round((DOW[w] - .8) / .65 * 30)) * 10000 : 0;
    const amount = Math.round(1150000 * DOW[w] * (.92 + .16 * R()) * (ad ? 1.08 : 1) / 1000) * 1000;
    const orders = Math.round(amount / (12500 * (.96 + .08 * R())));
    const adNaver = Math.round(spend * .6 / 10000) * 10000;
    return { date: fromDay(day), amount, orders, adNaver, adMeta: spend - adNaver, ad };
  });
}
const IG = ['@가상_성수먹로그', '@가상_서울숲산책', '@가상_브런치일기', '@가상_뚝섬데이트', '@가상_한접시기록', '@가상_성수동주민'];
const YT = ['@가상_서울카페투어', '@가상_동네맛집지도', '@가상_주말먹방'];
const STYLE = ['단면 클로즈업', '데이트 코스', '가격 자막 리뷰', '줄 서는 브이로그'], MENU = ['리코타 팬케이크', '브런치 플레이트', '수플레', '시즌 라테'];
const TAGS = ['#성수맛집', '#서울숲데이트', '#성수브런치', '#성수점심', '#뚝섬역카페'];
export function examplePosts(end = '2026-12-13', weeks = 8) {
  const R = rng(1213), t = toDay(end), out = [], first = t - 20;
  const sponsor = new Map([[t - 20, IG[0]], [t - 13, YT[0]], [t - 6, IG[3]]]);
  const make = (day, account, kind) => { const yt = YT.includes(account), s = Math.floor(R() * 4), a = Math.floor(R() * 5);
    const likes = Math.round((kind === '협찬' ? 260 : 40) + R() * R() * 620), tags = [...new Set([TAGS[a], TAGS[(a + (s % 2) + 1) % 5]])];
    if (kind === '협찬') tags.push('#협찬');
    return { date: fromDay(day), channel: yt ? 'YouTube' : 'Instagram', account, kind, title: `${STYLE[s]} · ${MENU[Math.floor(R() * 4)]}`, tags,
      likes, comments: Math.round(likes * (.03 + .05 * R())), views: yt || R() < .6 ? Math.round(likes * (12 + R() * 20)) : 0, url: '' }; };
  for (let day = t - weeks * 7 + 1; day <= t; day++) {
    const w = new Date(day * 864e5).getUTCDay(), p = (day >= first ? .8 : .5) * (w === 0 || w === 6 ? 1.3 : 1);
    if (sponsor.has(day)) out.push(make(day, sponsor.get(day), '협찬'));
    const n = R() < p ? (R() < .3 ? 2 : 1) : 0;
    for (let j = 0; j < n; j++) { const yt = R() < .22, pool = yt ? YT : IG; out.push(make(day, pool[Math.floor(R() * pool.length)], R() < .1 ? '미확인' : '자연')); }
  }
  return sortLatest(out);
}
// 예시 광고 표: 기간 광고비를 캠페인·소재별로 나눈다. 숫자는 설명용 가상값.
export function exampleNaver(spend) {
  return [['평일 점심 · 성수 브런치', .5, 420, .035], ['주말 · 서울숲 브런치', .3, 520, .025], ['검색 · 뚝섬역 카페', .2, 380, .02]].map(([name, share, cpc, ctr]) => {
    const cost = Math.round(spend * share / 100) * 100, clicks = Math.round(cost / cpc), imp = Math.round(clicks / ctr);
    return { name, imp, clicks, ctr: imp ? clicks / imp : null, cpc: clicks ? cost / clicks : null, cost, views: Math.round(clicks * 2.2), calls: Math.round(clicks * .03), routes: Math.round(clicks * .12) }; });
}
export function exampleMeta(spend) {
  return [['런치 릴스 15초', .55, 5200, .024, 1.6], ['메뉴 사진 3장', .27, 4800, .015, 1.4], ['매장 분위기 영상', .18, 4500, .01, 1.3]].map(([name, share, cpm, ctr, freq]) => {
    const cost = Math.round(spend * share / 100) * 100, imp = Math.round(cost / cpm * 1000), clicks = Math.round(imp * ctr);
    return { name, imp, reach: Math.round(imp / freq), clicks, ctr: imp ? clicks / imp : null, cpm: imp ? cost / imp * 1000 : null, cost }; });
}

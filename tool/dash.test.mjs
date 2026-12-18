// 실행: node --test tool/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from './dash.js';

test('매출 CSV: 머리글 별칭·쉼표 숫자·잘못된 줄', () => {
  const { rows, errors } = D.salesFromCSV('﻿일자,매출액,주문,네이버,메타\n2026-12-01,"1,200,000",90,60000,40000\n2026.12.02,800000,,,\n2026-13-01,1,1,1,1\n2026-12-03,abc,1,0,0\n');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { date: '2026-12-01', amount: 1200000, orders: 90, adNaver: 60000, adMeta: 40000, ad: true });
  assert.equal(rows[1].ad, false);
  assert.equal(errors.length, 2);
  assert.match(D.salesFromCSV('a,b\n1,2').errors[0], /날짜와 매출/);
  assert.match(D.salesFromCSV('').errors[0], /빈 파일/);
});

test('CSV 중복 날짜: 기존 기록을 새 값으로 덮고 다른 필드는 유지, 최신순', () => {
  const old = [{ date: '2026-12-01', amount: 1, orders: 1, ad: true }, { date: '2026-12-02', amount: 2 }];
  const m = D.mergeSales(old, [{ date: '2026-12-01', amount: 9, adNaver: 5 }, { date: '2026-12-03', amount: 3 }, { date: '2026-12-03', amount: 4 }]);
  assert.deepEqual(m.map(d => d.date), ['2026-12-03', '2026-12-02', '2026-12-01']);
  assert.equal(m[0].amount, 4);                       // 파일 안 중복은 아래 줄
  assert.deepEqual(m[2], { date: '2026-12-01', amount: 9, orders: 1, ad: true, adNaver: 5 });
  // 내보내기 → 다시 읽기 왕복
  const back = D.salesFromCSV(D.salesToCSV(m)).rows;
  assert.equal(back.length, 3);
  assert.equal(back.find(r => r.date === '2026-12-01').adNaver, 5);
});

test('기간 비교: 매출·주문·객단가·광고비율, 기록 없는 기간', () => {
  const days = [
    { date: '2026-12-13', amount: 1000000, orders: 80, adNaver: 60000, adMeta: 40000 },
    { date: '2026-12-12', amount: 1000000, orders: 0 },          // 주문 미입력: 객단가에서 뺌
    { date: '2026-12-06', amount: 500000, orders: 50, adNaver: 50000 }];
  const { cur, prev } = D.comparePeriods(days, '2026-12-13', 7);
  assert.equal(cur.amount, 2000000); assert.equal(cur.orders, 80); assert.equal(cur.ticket, 12500);
  assert.equal(cur.spend, 100000); assert.equal(cur.ratio, 0.05); assert.equal(cur.recorded, 2);
  assert.equal(prev.amount, 500000); assert.equal(prev.ratio, 0.1);
  assert.equal(D.change(cur.amount, prev.amount), 3);
  assert.ok(Math.abs(D.pointDiff(cur.ratio, prev.ratio) - -5) < 1e-9);
  const empty = D.comparePeriods([], '2026-12-13', 7);
  assert.equal(empty.cur.recorded, 0); assert.equal(empty.cur.ticket, null); assert.equal(empty.cur.ratio, null);
  assert.equal(D.change(0, 0), null); assert.equal(D.pointDiff(null, 0.1), null);
});

test('일별 시리즈: 기록 없는 날은 0이 아니라 null', () => {
  const s = D.series([{ date: '2026-12-13', amount: 5, adMeta: 2 }], '2026-12-13', 3);
  assert.deepEqual(s, [{ date: '2026-12-11', amount: null, spend: null }, { date: '2026-12-12', amount: null, spend: null }, { date: '2026-12-13', amount: 5, spend: 2 }]);
  assert.equal(D.niceMax(0), 1); assert.equal(D.niceMax(1730000), 2000000);
});

test('예시 매장: 최근 8주 광고비는 하루 10만~40만원, 네이버+메타 합과 일치', () => {
  const days = D.exampleDays('2026-12-13');
  assert.equal(days.length, 84);
  const ad = days.slice(-56);
  for (const d of ad) { const sp = D.spendOf(d); assert.ok(sp >= 100000 && sp <= 400000, `${d.date} ${sp}`); }
  assert.ok(days.slice(0, 28).every(d => D.spendOf(d) === 0));
  assert.deepEqual(D.exampleDays('2026-12-13'), days); // 고정 시드
});

test('게시물 CSV: 채널 제한, 협찬 판별, 미확인 유지, 중복 병합', () => {
  const csv = '날짜,채널,계정,유형,내용,해시태그,좋아요,댓글,조회수,링크\n'
    + '2026-12-10,인스타,@a,,팬케이크 #광고,#성수맛집,10,2,,https://x.test/1\n'
    + '2026-12-11,유튜브,b,자연,브이로그,#성수맛집 #서울숲,5,1,100,\n'
    + '2026-12-11,틱톡,c,,x,,1,1,1,\n'
    + '2026-12-12,Instagram,@d,,그냥 글,#성수점심,3,0,0,javascript:alert(1)\n';
  const { rows, errors } = D.postsFromCSV(csv);
  assert.equal(rows.length, 3); assert.equal(errors.length, 1);
  assert.equal(rows[0].kind, '협찬'); assert.equal(rows[1].kind, '자연'); assert.equal(rows[2].kind, '미확인');
  assert.equal(rows[1].account, '@b'); assert.equal(rows[2].url, '');   // 위험한 링크 버림
  const merged = D.mergePosts(rows, [{ ...rows[0], likes: 99 }]);
  assert.equal(merged.length, 3); assert.equal(merged.find(p => p.account === '@a').likes, 99);
  assert.deepEqual(merged.map(p => p.date), ['2026-12-12', '2026-12-11', '2026-12-10']);
  assert.deepEqual(D.filterPosts(merged, { channel: 'YouTube' }).map(p => p.account), ['@b']);
  assert.deepEqual(D.filterPosts(merged, { kind: '미확인' }).map(p => p.account), ['@d']);
});

test('언급 추이·해시태그·계정 순위·협찬 전후', () => {
  const posts = D.examplePosts('2026-12-13'), days = D.exampleDays('2026-12-13');
  const tr = D.mentionTrend(posts, '2026-12-13', 8);
  assert.equal(tr.length, 8); assert.equal(tr.at(-1).end, '2026-12-13');
  assert.equal(tr.reduce((a, w) => a + w.total, 0), posts.length);
  tr.forEach(w => assert.equal(w.total, w['자연'] + w['협찬'] + w['미확인']));
  assert.equal(D.countKinds(posts)['협찬'], 3);
  assert.ok(D.topTags(posts, 3).every(([t]) => t.startsWith('#')));
  assert.ok(D.topAccounts(posts).length > 0);
  const sp = posts.find(p => p.kind === '협찬'), e = D.sponsorEffect(posts, days, sp.date, 7);
  assert.equal(D.toDay(e.before.to) + 1, D.toDay(sp.date)); assert.equal(e.after.from, sp.date);
  assert.equal(e.before.recorded, 7); assert.equal(e.after.recorded, Math.min(7, D.toDay('2026-12-13') - D.toDay(sp.date) + 1));
});

test('시딩 후보: 가진 게시물 안에서, 같은 채널·공통 태그만', () => {
  const posts = [
    { account: '@src', channel: 'Instagram', tags: ['#a', '#b'], likes: 10, comments: 0, kind: '자연', date: '2026-12-01' },
    { account: '@x', channel: 'Instagram', tags: ['#a', '#b'], likes: 5, comments: 0, kind: '협찬', date: '2026-12-01' },
    { account: '@y', channel: 'Instagram', tags: ['#a'], likes: 50, comments: 0, kind: '자연', date: '2026-12-01' },
    { account: '@z', channel: 'YouTube', tags: ['#a'], likes: 99, comments: 0, kind: '자연', date: '2026-12-01' },
    { account: '@w', channel: 'Instagram', tags: ['#c'], likes: 99, comments: 0, kind: '자연', date: '2026-12-01' }];
  const c = D.similarAccounts(posts, posts[0]);
  assert.deepEqual(c.map(x => x.account), ['@x', '@y']);
  assert.equal(c[0].sponsored, 1);
  const msg = D.dmText({ store: '성수식탁', account: '@x', isAuthor: false, title: '단면', channel: 'Instagram', offer: '식사' });
  assert.match(msg, /@x님/); assert.match(msg, /광고' 또는 '협찬' 표시/);
  assert.match(D.dmText({ account: '@src', isAuthor: true, title: 't', channel: 'YouTube' }), /소개해 주신/);
});

test('행사 초청 DM: 빈 값은 ㅇㅇ, 앞 두 줄 고정, 구성 순서', () => {
  const t = D.inviteText();
  assert.equal(D.dmHead(t), '[ㅇㅇ] 안녕하세요, @ㅇㅇ님!\nㅇㅇ 마케팅팀 ㅇㅇ입니다.');
  for (const re of [/ㅇㅇ와 함께 식음 이벤트를 주최하게 되어 연락드렸습니다/, /오는 ㅇ월 ㅇ일, ㅇㅇ 공개를 기념하는 행사/, /이 DM으로 회신/, /ㅇㅇ 런칭 이벤트/,
    /◼ 행사 주제: ㅇㅇ/, /◼ 일시: ㅇ월 ㅇ일 ㅇ시 \(일정이 어려우시면 조정할 수/, /◼ 장소: ㅇㅇ/, /체험 세션/, /디너 세션/, /본인 포함 2인/, /임박/, /선착순/, /감사드립니다\.\nㅇㅇ 마케팅팀 ㅇㅇ 드림$/])
    assert.match(t, re);
  assert.equal((t.match(/─{5,}/g) || []).length, 2);
  // 예시에 실제 고유명사가 들어가지 않는다
  assert.doesNotMatch(t, /성수|가상_|@[^ㅇ\s]/);
  const order = ['행사 주제', '일시', '장소', '프로그램', '초청 인원'].map(k => t.indexOf('◼ ' + k));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(t.split('\n').length > 25, '길고 정중한 본문');
});

test('행사 초청 DM: 실제 계정·매장·혜택·행사 정보를 반영하고 받침에 맞춰 와/과', () => {
  const t = D.inviteText({ store: '성수식탁', account: '@가상_성수먹로그', offer: '2인 코스 제공', event: '겨울 코스', partner: '서울숲빵집', sender: '김서울', topic: '겨울 식탁', date: '1월 15일', time: '오후 6시', place: '2층 다이닝룸' });
  assert.equal(D.dmHead(t), '[성수식탁] 안녕하세요, @가상_성수먹로그님!\n성수식탁 마케팅팀 김서울입니다.');
  for (const re of [/서울숲빵집과 함께/, /오는 1월 15일, 겨울 코스 공개/, /◼ 일시: 1월 15일 오후 6시/, /◼ 장소: 2층 다이닝룸/, /◼ 혜택: 2인 코스 제공/, /겨울 코스 런칭 이벤트/, /성수식탁 마케팅팀 김서울 드림$/])
    assert.match(t, re);
  assert.doesNotMatch(t, /ㅇ/);
  assert.match(D.inviteText({ partner: '카페나무' }), /카페나무와 함께/);
  assert.match(D.inviteText({ account: 'noat' }), /@noat님!/);
});

test('손익분기', () => {
  assert.deepEqual(D.breakEven({ spend: 140000, ticket: 12500, variable: 40 }), { margin: 7500, orders: 19, sales: 237500 });
  assert.equal(D.breakEven({ spend: 1, ticket: 0, variable: 40 }), null);
  assert.equal(D.breakEven({ spend: 1, ticket: 100, variable: 100 }), null);
  assert.equal(D.breakEven({ spend: 0, ticket: 100, variable: 0 }).orders, 0);
});

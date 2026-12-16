import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekSummary, adSplit, lastDays, stockStatus } from './record.js';

const sales = [
  { date: '2026-12-02', amount: 1000000, orders: 50, ad: false }, // 지난주
  { date: '2026-12-09', amount: 600000, orders: 30, ad: true },   // 이번 주 첫날
  { date: '2026-12-15', amount: 500000, orders: 20, ad: false },
];

test('이번 주·지난주 7일 합계와 객단가', () => {
  const w = weekSummary(sales, '2026-12-15');
  assert.equal(w.amount, 1100000);
  assert.equal(w.prev, 1000000);
  assert.equal(Math.round(w.change * 100), 10);
  assert.equal(w.ticket, 1100000 / 50);
});

test('광고한 날과 안 한 날 일평균', () => {
  assert.deepEqual(adSplit(sales), { ad: 600000, noAd: 750000 });
});

test('기록 없는 날은 0으로 채움', () => {
  const d = lastDays(sales, '2026-12-15', 7);
  assert.equal(d.length, 7);
  assert.equal(d[0].date, '2026-12-09');
  assert.equal(d[0].amount, 600000);
  assert.equal(d[1].amount, 0);
});

test('재고: 지난 수량 + 입고 - 지금 수량 = 사용량', () => {
  const [r] = stockStatus([{ name: '원두', unit: 'kg' }], [
    { date: '2026-12-01', item: '원두', left: 10, inbound: 0 },
    { date: '2026-12-08', item: '원두', left: 6, inbound: 3 }, // 7일에 7kg 사용 → 하루 1kg
  ]);
  assert.equal(r.weekly, 7);
  assert.equal(r.daysLeft, 6);
});

test('재고 기록이 하나뿐이면 소진 예상 없음', () => {
  const [r] = stockStatus([{ name: '우유', unit: 'L' }], [{ date: '2026-12-08', item: '우유', left: 4, inbound: 0 }]);
  assert.equal(r.left, 4);
  assert.equal(r.daysLeft, null);
});

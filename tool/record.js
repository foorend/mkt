// 매출·재고 기록 계산. 화면(record.html)과 테스트(record.test.mjs)가 같이 쓴다.
const DAY = 86400000;
export const toDay = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / DAY;
export const fromDay = n => new Date(n * DAY).toISOString().slice(0, 10);

// sales: [{date:'YYYY-MM-DD', amount, orders, ad:boolean}]
export function weekSummary(sales, today) {
  const t = toDay(today), sum = (a, b) => sales.filter(s => { const d = toDay(s.date); return d > t - a && d <= t - b; });
  const cur = sum(7, 0), prev = sum(14, 7);
  const amt = l => l.reduce((x, s) => x + s.amount, 0), ord = l => l.reduce((x, s) => x + (s.orders || 0), 0);
  const a = amt(cur), p = amt(prev), o = ord(cur);
  return { amount: a, prev: p, change: p ? (a - p) / p : null, orders: o, ticket: o ? a / o : null, days: cur.length };
}

export function adSplit(sales) {
  const avg = l => l.length ? l.reduce((x, s) => x + s.amount, 0) / l.length : null;
  return { ad: avg(sales.filter(s => s.ad)), noAd: avg(sales.filter(s => !s.ad)) };
}

// 최근 n일 매출 (기록 없는 날은 0)
export function lastDays(sales, today, n = 14) {
  const t = toDay(today), m = new Map(sales.map(s => [toDay(s.date), s.amount]));
  return Array.from({ length: n }, (_, i) => { const d = t - n + 1 + i; return { date: fromDay(d), amount: m.get(d) || 0 }; });
}

// counts: [{date, item, left, inbound}] — 주마다 남은 양과 그 사이 들어온 양
export function stockStatus(items, counts) {
  return items.map(item => {
    const c = counts.filter(x => x.item === item.name).sort((a, b) => toDay(a.date) - toDay(b.date));
    const last = c.at(-1), prev = c.at(-2);
    if (!last) return { ...item, left: null, weekly: null, daysLeft: null };
    if (!prev) return { ...item, left: last.left, weekly: null, daysLeft: null };
    const days = toDay(last.date) - toDay(prev.date);
    const used = prev.left + (last.inbound || 0) - last.left;
    const daily = days > 0 ? used / days : 0;
    return { ...item, left: last.left, weekly: daily * 7, daysLeft: daily > 0 ? last.left / daily : null };
  });
}

const { memberBalance, transactions } = require("./billing.cjs");
const { end, shift } = require("./dates.cjs");

const methods = ["Cash", "UPI", "Bank", "Other"];
const sum = (entries) => entries.reduce((total, { h }) => total + h.amount, 0);
function report(members, asOf) {
  const first = asOf.slice(0, 7) + "-01";
  const daily = Array.from({ length: 7 }, (_, i) => ({
    start: shift(asOf, i - 6),
    amount: 0,
  }));
  const monthly = Array.from({ length: 6 }, (_, i) => ({
    start: end({ start: first, months: i - 5 }),
    amount: 0,
  }));
  const prev = end({ start: first, months: -1 }),
    weekStart = shift(asOf, -((new Date(asOf).getUTCDay() + 6) % 7));
  const yearStart = asOf.slice(0, 4) + "-01-01";
  const counts = [0, 0, 0, 0],
    amounts = [0, 0, 0, 0];
  let year = 0,
    week = 0,
    previous = 0,
    outstanding = 0,
    pending = 0,
    todayCount = 0,
    monthCount = 0;
  // History includes all actual receipts. Only live profiles contribute to balances.
  const ledger = members
    .flatMap((r) => {
      if (r.state === "live") {
        const debt = memberBalance(r);
        outstanding += debt;
        if (debt > 0) pending++;
      }
      // Group by payment day, independent of entry time. Keep instalments in
      // reverse entry order per member, like the profile and reminder picker.
      return r.history
        .flatMap(transactions)
        .reverse()
        .map((h) => ({ r, h }));
    })
    .sort((a, b) => b.h.paid.localeCompare(a.h.paid));
  for (const { h } of ledger) {
    const i = methods.indexOf(h.method);
    counts[i]++;
    amounts[i] += h.amount;
    if (h.paid >= weekStart && h.paid <= asOf) week += h.amount;
    if (h.paid >= yearStart && h.paid <= asOf) year += h.amount;
    if (h.paid >= prev && h.paid < first) previous += h.amount;
    if (h.paid === asOf) todayCount++;
    if (h.paid >= first && h.paid <= asOf) monthCount++;
    const day = daily.find((x) => x.start === h.paid);
    if (day) day.amount += h.amount;
    const month = monthly.find(
      (x) => x.start.slice(0, 7) === h.paid.slice(0, 7),
    );
    if (month && h.paid <= asOf) month.amount += h.amount;
  }
  const lifetime = sum(ledger);
  const mix = methods
    .map((method, i) => ({
      method,
      count: counts[i],
      amount: amounts[i],
      share: lifetime ? (amounts[i] / lifetime) * 100 : 0,
    }))
    .filter((row, i) => i < 2 || row.count);
  const joined = members.filter((m) => m.joined === asOf).length;
  const renewals = members.reduce(
    (n, m) => n + m.history.slice(1).filter((p) => p.start === asOf).length,
    0,
  );
  const change = previous
    ? ((monthly[5].amount - previous) / previous) * 100
    : null;
  return {
    joined,
    renewals,
    week,
    year,
    previous,
    change,
    weekStart,
    daily,
    monthly,
    ledger,
    mix,
    lifetime,
    outstanding,
    pending,
    today: daily[6].amount,
    month: monthly[5].amount,
    todayCount,
    monthCount,
  };
}
function inPeriod(date, range, now, from, to) {
  const first = now.slice(0, 7) + "-01";
  switch (range) {
    case 0:
      return true;
    case 1:
      return date === now;
    case 2:
      return date === shift(now, -1);
    case 3:
      return date >= first && date <= now;
    case 4:
      return date >= end({ start: first, months: -1 }) && date < first;
    case 6:
      return (
        date >= shift(now, -((new Date(now).getUTCDay() + 6) % 7)) &&
        date <= now
      );
    case 7:
      return date.startsWith(now.slice(0, 4)) && date <= now;
    case 5:
      return !!from && !!to && date >= from && date <= to;
    default:
      return false;
  }
}
function distribution(members) {
  const plans = new Map();
  for (const r of members.filter((r) => r.state === "live")) {
    const n = r.history.at(-1).months;
    plans.set(n, (plans.get(n) || 0) + 1);
  }
  return [...plans.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([months, count]) => ({ months, count }));
}
function businessMonth(ms, ledger, month, asOf = month + "-31") {
  const inMonth = (date) => date.startsWith(month) && date <= asOf;
  const items = ledger.filter(({ h }) => inMonth(h.paid));
  /** @type {Record<string, number>} */
  const byDay = {};
  for (const { h } of items) byDay[h.paid] = (byDay[h.paid] || 0) + h.amount;
  const collected = sum(items);
  const start = shift(month + "-01", -1).slice(0, 7);
  const previous = sum(ledger.filter(({ h }) => h.paid.startsWith(start)));
  const terms = ms
    .flatMap((m) => m.history.map((p, i) => ({ p, i })))
    .filter(({ p }) => inMonth(p.start));
  return {
    items,
    byDay,
    collected,
    previous,
    newMembers: ms.filter((m) => inMonth(m.joined)).length,
    renewals: terms.filter(({ i }) => i > 0).length,
    discounts: terms.reduce((n, { p }) => n + (p.discount || 0), 0),
    mix: methods.map((method) => ({
      method,
      amount: sum(items.filter(({ h }) => h.method === method)),
    })),
  };
}
module.exports = {
  report,
  sum,
  inPeriod,
  methods,
  distribution,
  businessMonth,
};

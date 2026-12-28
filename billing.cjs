function installments(p) {
  return (p.parts || []).reduce((n, x) => n + x.amount, 0);
}
function balance(p) {
  return p.paid ? 0 : p.fee - installments(p);
}
// Latest plan only. Historical receipts carry their own remaining balance.
function paymentState(period) {
  if (period.fee === 0) return "free";
  const due = balance(period);
  return due === 0 ? "paid" : due === period.fee ? "unpaid" : "partial";
}
// Each receipt reflects the period balance immediately after that payment.
function transactions(p) {
  // A final payment's timestamp never belongs to a legacy instalment.
  const { createdAt, ...period } = p;
  let remaining = p.fee;
  const rows = (p.parts || []).map((x) => {
    remaining -= x.amount;
    return { ...period, ...x, remaining: x.issuedBalance ?? remaining };
  });
  if (p.paid) rows.push({ ...p, amount: remaining, remaining: 0 });
  return rows;
}
function memberBalance(m) {
  return m.history.reduce((total, p) => total + balance(p), 0);
}
// The last settlement has an implicit amount. Materialize every surviving
// receipt before removing any one row, including the balance as issued.
function withoutPayment(p, receipt) {
  const rows = transactions(p);
  if (!rows.some((row) => row.receipt === receipt))
    throw Error("Missing payment");
  const parts = rows
    .filter((row) => row.receipt !== receipt)
    .map((row) => ({
      receipt: row.receipt,
      ...(row.createdAt && { createdAt: row.createdAt }),
      paid: row.paid,
      method: row.method,
      amount: row.amount,
      issuedBalance: row.remaining,
    }));
  const next = { ...p, paid: "", reopened: true };
  delete next.receipt;
  delete next.createdAt;
  if (parts.length) next.parts = parts;
  else delete next.parts;
  return next;
}
// Apply only to newly entered numbers. Older records must remain readable.
function validMobile(value) {
  return (
    value === "" || (/^[6-9]\d{9}$/.test(value) && !/^(\d)\1{9}$/.test(value))
  );
}
module.exports = {
  memberBalance,
  withoutPayment,
  validMobile,
  installments,
  balance,
  transactions,
  paymentState,
};

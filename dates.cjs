const iso = (n) => new Date(n).toISOString().slice(0, 10);
const today = () => iso(Date.now() + 19800000);
const shift = (s, n) => iso(Date.parse(s) + 86400000 * n);
const days = (s, t = today()) => (Date.parse(s) - Date.parse(t)) / 86400000;
function end({ start, months, anchor }) {
  // Move to the target month's last day before clamping the billing day.
  // setUTCMonth also preserves four-digit historical years below 0100.
  const d = new Date(start);
  d.setUTCMonth(d.getUTCMonth() + months + 1, 0);
  d.setUTCDate(Math.min(anchor || Number(start.slice(-2)), d.getUTCDate()));
  return iso(d);
}
const renewal = (p, t = today()) => (end(p) > t ? end(p) : t);
module.exports = { today, shift, days, end, renewal };

const { end, days, today } = require("./dates.cjs");

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value))
    return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}
// Dates are calendar keys. The existing end() handles anchors and short months.
function validity(plan, day) {
  if (
    !validDate(plan?.start) ||
    !validDate(day) ||
    !Number.isInteger(plan.months) ||
    plan.months < 1 ||
    plan.months > 120 ||
    (plan.anchor != null &&
      (!Number.isInteger(plan.anchor) || plan.anchor < 1 || plan.anchor > 31))
  )
    return null;
  const renewal = end(plan);
  const total = days(renewal, plan.start);
  if (!(total > 0)) return null;
  const left = days(renewal, day);
  const tone =
    left < 0
      ? "expired"
      : left === 0
        ? "due"
        : left <= 3
          ? "urgent"
          : left <= 7
            ? "upcoming"
            : left <= 15
              ? "active"
              : "healthy";
  return {
    renewal,
    total,
    left,
    tone,
    future: day < plan.start,
    percent: Math.min(100, Math.max(0, (100 * left) / total)),
  };
}

// Keep the same Indian calendar day as the ledger even on a PC set to another timezone.
function watchDay(onChange) {
  let timer, previous;
  function check() {
    clearTimeout(timer);
    const key = today();
    if (previous !== key) {
      previous = key;
      onChange(key);
    }
    const tomorrow = Date.parse(key + "T00:00:00+05:30") + 86400000;
    timer = setTimeout(check, Math.max(50, tomorrow - Date.now() + 50));
  }
  check();
  window.addEventListener("focus", check);
  window.addEventListener("ag24-resume", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("focus", check);
    window.removeEventListener("ag24-resume", check);
    document.removeEventListener("visibilitychange", check);
  };
}
module.exports = { validity, watchDay };

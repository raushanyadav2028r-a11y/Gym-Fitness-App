const { test } = require("node:test"),
  assert = require("node:assert/strict");
const path = require("node:path"),
  fs = require("node:fs");
const { open } = require("./store.cjs"),
  { openTestRegister } = require("./test-register.cjs");
const { today, end, days } = require("./dates.cjs"),
  { memberBalance, transactions } = require("./billing.cjs");
const root = path.resolve(__dirname, ".qa/owner-320");
fs.mkdirSync(root, { recursive: true });
const dir = () => fs.mkdtempSync(path.join(root, "records-"));
test("Fixture cannot overwrite an existing register", () => {
  const folder = dir(),
    d = open(folder);
  try {
    assert.throws(() => openTestRegister(folder), /fresh database/);
    assert.equal(d.view().ms.length, 0);
  } finally {
    d.db.close();
  }
});
test("Relative examples remain correct across year, leap day and short months", () => {
  const old = Date.now;
  try {
    for (const day of [
      "2024-02-29",
      "2025-01-01",
      "2025-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-12-31",
    ]) {
      Date.now = () => Date.parse(day + "T07:00Z");
      const d = openTestRegister(dir());
      try {
        const { ms } = d.view();
        const left = (n) =>
          days(end(ms.find((m) => m.id === "AG-" + n).history.at(-1)), day);
        assert.deepEqual(
          [101, 102, 103, 104, 107, 112, 115].map(left),
          [-5, 0, 1, 12, -8, 3, -65],
        );
        assert.equal(d.describe().payments, 725);
        for (const m of ms)
          for (const h of m.history) {
            assert.ok(h.start <= day);
            for (const row of transactions(h))
              assert.ok(
                row.paid <= day && row.paid >= h.start && row.amount > 0,
              );
          }
      } finally {
        d.db.close();
      }
    }
  } finally {
    Date.now = old;
  }
});
test("330 profiles survive backup, new ID, changes and restore with 12 original portraits", () => {
  const d = openTestRegister(dir()),
    other = open(dir(), undefined, true, "live");
  try {
    const snap = d.describe(),
      file = d.backup();
    const staged = d.stage(file);
    assert.equal(other.stage(file).ms.length, 330);
    assert.equal(d.stage(other.backup()).ms.length, 0);
    assert.equal(staged.ms.filter((m) => m.photo).length, 12);
    d.change("add", {
      name: "Fictional Trial",
      photo: "",
      phone: "",
      start: today(),
      joined: today(),
      months: 1,
      fee: 90000,
      method: "Cash",
      paid: "",
    });
    assert.equal(d.view().seq, 432);
    assert.equal(
      d.view().ms.find((m) => m.id === "AG-431").name,
      "Fictional Trial",
    );
    const m = d.view().ms.find((m) => m.id === "AG-110"),
      plan = m.history[0];
    d.change("collect", {
      id: m.id,
      start: plan.start,
      periodStart: plan.start,
      fee: plan.fee,
      months: plan.months,
      method: "Cash",
      paid: today(),
      amount: 55000,
    });
    assert.equal(memberBalance(d.view().ms.find((row) => row.id === m.id)), 0);
    assert.equal(d.describe().amount, snap.amount + 55000);
    d.change("restore", staged);
    assert.deepEqual(d.describe(), snap);
    assert.equal(
      d.db.prepare("PRAGMA integrity_check").get().integrity_check,
      "ok",
    );
    assert.equal(d.db.prepare("PRAGMA foreign_key_check").all().length, 0);
    const after = d.stage(d.backup());
    assert.ok(JSON.stringify(after.ms) === JSON.stringify(staged.ms));
  } finally {
    other.db.close();
    d.db.close();
  }
});

// Run from the project with node --test audit-store.cjs.
// Every register is created in a fresh subdirectory. No userData lookup.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { open } = require("./store.cjs");
const { today, end, shift, renewal } = require("./dates.cjs");
const { transactions, memberBalance } = require("./billing.cjs");
const { report, businessMonth } = require("./finance.cjs");

const root = path.join(__dirname, ".qa", "audit-store");
fs.mkdirSync(root, { recursive: true });
const temp = () => fs.mkdtempSync(path.join(root, "fictional-"));
const day = today();
const form = {
  name: "Fictional Member",
  photo: "",
  phone: "",
  start: day,
  joined: day,
  months: 1,
  fee: 100000,
  method: "Cash",
  paid: day,
};
function register(t, dir = temp(), mode = "live") {
  const store = open(dir, undefined, true, mode);
  t.after(() => {
    if (store.db.isOpen) store.db.close();
  });
  return store;
}
function add(store, fields = {}) {
  const id = "AG-" + store.view().seq;
  store.change("add", { ...form, ...fields });
  return id;
}
function snapshot(store) {
  const { s, ms, seq } = store.view();
  return {
    s,
    ms: ms.map((m) => ({ ...m, photo: store.fetchPhoto(m.id) })),
    seq,
  };
}
function relationships(store, expected) {
  const db = store.db;
  assert.equal(
    db.prepare("PRAGMA integrity_check").get().integrity_check,
    "ok",
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  const count = (table) =>
    db.prepare("SELECT count(*) n FROM " + table).get().n;
  assert.equal(count("members"), expected.ms.length);
  assert.equal(count("photos"), expected.ms.filter((m) => m.photo).length);
  assert.equal(
    count("memberships"),
    expected.ms.flatMap((m) => m.history).length,
  );
  for (const m of expected.ms) {
    const periods = db
      .prepare(
        "SELECT pos,receipt,data FROM memberships WHERE member=? ORDER BY pos",
      )
      .all(m.id);
    assert.deepEqual(
      periods.map((row) => [row.pos, row.receipt, JSON.parse(row.data)]),
      m.history.map((h, i) => [i, h.receipt || null, h]),
    );
    assert.equal(store.fetchPhoto(m.id), m.photo);
  }
}
function changeCopy(file, sql) {
  // Simulate a damaged backup with valid database pages.
  const copy = path.join(temp(), "broken.sqlite");
  fs.copyFileSync(file, copy);
  const db = new DatabaseSync(copy, { enableForeignKeyConstraints: false });
  try {
    db.exec(sql);
    assert.equal(
      db.prepare("PRAGMA integrity_check").get().integrity_check,
      "ok",
    );
  } finally {
    db.close();
  }
  return copy;
}

test("₹1000 paid as ₹300 + ₹200 + ₹500 reconciles after every save and restart", (t) => {
  const dir = temp();
  const store = register(t, dir);
  const id = add(store, { paid: "" });
  const check = (target, collected, rows) => {
    const ms = target.view().ms;
    const totals = report(ms, day);
    const month = businessMonth(ms, totals.ledger, day.slice(0, 7), day);
    for (const n of [
      totals.today,
      totals.month,
      totals.year,
      totals.lifetime,
      month.collected,
      target.describe().amount,
    ]) {
      assert.equal(n, collected);
      assert.ok(Number.isSafeInteger(n));
    }
    for (const n of [
      memberBalance(ms[0]),
      totals.outstanding,
      target.describe().outstanding,
    ])
      assert.equal(n, 100000 - collected);
    assert.equal(totals.pending, Number(collected !== 100000));
    assert.equal(totals.todayCount, rows.length);
    assert.equal(
      new Set(totals.ledger.map(({ h }) => h.receipt)).size,
      rows.length,
    );
    assert.deepEqual(
      ms[0].history.flatMap(transactions).map((h) => [h.amount, h.remaining]),
      rows,
    );
  };
  check(store, 0, []);
  const rows = [];
  for (const [amount, remaining, method] of [
    [30000, 70000, "Cash"],
    [20000, 50000, "UPI"],
    [50000, 0, "Cash"],
  ]) {
    const rev = store.view().rev;
    const x = { ...form, id, amount, method };
    store.change("collect", x, rev);
    assert.throws(() => store.change("collect", x, rev));
    rows.push([amount, remaining]);
    check(store, 100000 - remaining, rows);
  }
  const mix = report(store.view().ms, day).mix;
  assert.deepEqual(
    mix.map((m) => [m.method, m.amount, m.share]),
    [
      ["Cash", 80000, 80],
      ["UPI", 20000, 20],
    ],
  );
  assert.throws(() => store.change("collect", { ...form, id, amount: 1 }));
  store.db.close();
  check(register(t, dir), 100000, rows);
});

test("invalid, excessive and interrupted payment writes preserve rows, revision and audit log", (t) => {
  const dir = temp(),
    store = register(t, dir);
  const id = add(store, { received: "partial", amount: 30000 });
  const initial = store.view();
  for (const amount of [0, -1, 1.5, 70001, "100", Number.NaN, Infinity]) {
    assert.throws(() => store.change("collect", { ...form, id, amount }));
  }
  store.db.exec(
    "CREATE TRIGGER reject_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT,'QA fault'); END",
  );
  assert.throws(
    () => store.change("collect", { ...form, id, amount: 20000 }),
    /QA fault/,
  );
  assert.deepEqual(store.view(), initial);
  store.db.close();
  const restarted = register(t, dir);
  assert.deepEqual(restarted.view().ms, initial.ms);
  assert.deepEqual(restarted.view().events, initial.events);
});

test("separate restore target, safety backup, profiles, photos, settings, renewal history and balances survive restart", (t) => {
  const source = register(t);
  const photo = require("./test-tiles.cjs")[0].photo;
  source.change("settings", {
    ...source.view().s,
    gym: "Fictional Audit Gym",
    hi: true,
    theme: "dark",
    logo: photo,
    signature: photo,
    terms: "Fictional terms",
    fees: { ...source.view().s.fees, 2: 130050 },
  });
  const paid = add(source, { name: "Fictional Full", photo });
  source.change("renew", {
    ...form,
    id: paid,
    start: end(form),
    months: 6,
    fee: 450000,
    method: "Bank",
  });
  const split = add(source, {
    name: "Fictional Partial",
    months: 3,
    fee: 230050,
    discount: 9950,
    received: "partial",
    amount: 30000,
  });
  source.change("collect", {
    ...form,
    id: split,
    amount: 20000,
    method: "UPI",
  });
  add(source, { name: "Fictional Unpaid", months: 2, fee: 130050, paid: "" });
  add(source, { name: "Fictional Free", months: 12, fee: 0, discount: 800000 });
  const original = snapshot(source),
    summary = source.describe(),
    file = source.backup();
  assert.deepEqual(
    [summary.members, summary.payments, summary.amount, summary.outstanding],
    [4, 5, 600000, 310100],
  );
  relationships(source, original);
  source.change("deleted", { id: paid });
  source.change("collect", { ...form, id: split, amount: 180050 });
  assert.notDeepEqual(source.describe(), summary);
  const targetDir = temp(),
    target = register(t, targetDir);
  add(target, { name: "Fictional Before Restore", fee: 1200 });
  const destination = snapshot(target);
  const staged = target.stage(file);
  assert.deepEqual(target.describe(staged), summary);
  assert.deepEqual(snapshot(target), destination);
  const safety = target.change("restore", staged);
  assert.match(path.basename(safety), /before-restore/);
  assert.deepEqual(target.stage(safety), destination);
  target.db.close();
  const restarted = register(t, targetDir);
  assert.deepEqual(snapshot(restarted), original);
  assert.deepEqual(restarted.describe(), summary);
  relationships(restarted, original);
  const recovery = register(t);
  recovery.change("restore", recovery.stage(safety));
  assert.deepEqual(snapshot(recovery), destination);
});

test("restoring over a different person with the same ID does not reattribute previous activity", (t) => {
  const a = register(t),
    b = register(t);
  const id = add(a, { name: "Fictional Person A", paid: "" });
  a.change("collect", { ...form, id, amount: 20000 });
  a.change("archive", { id });
  assert.equal(add(b, { name: "Fictional Person B" }), id);
  a.change("restore", a.stage(b.backup()));
  assert.equal(a.view().events[0].action, "restore");
  assert.ok(
    !a
      .view()
      .events.some((e) => e.action === "archive" || e.action === "collect"),
  );
  assert.equal(
    a.db
      .prepare("SELECT count(*) n FROM audit_log WHERE action='archive'")
      .get().n,
    1,
  );
});

test("backup review rejects lost membership and photo relationships despite intact SQLite pages", (t) => {
  const a = register(t),
    b = register(t);
  add(a, { photo: require("./test-tiles.cjs")[0].photo });
  const file = a.backup(),
    before = snapshot(b);
  for (const sql of [
    "UPDATE photos SET member='AG-999'",
    "DELETE FROM members",
  ]) {
    const copy = changeCopy(file, sql);
    assert.throws(() => b.stage(copy));
    assert.deepEqual(snapshot(b), before);
  }
});

test("an out-of-date local ID sequence cannot overwrite a member or receipt", (t) => {
  const dir = temp(),
    store = register(t, dir);
  add(store);
  add(store, { name: "Fictional Second" });
  const before = store.view().ms;
  store.db.exec("UPDATE settings SET seq=113");
  store.db.close();
  const reopened = register(t, dir);
  assert.equal(reopened.view().seq, 115);
  const id = add(reopened, { name: "Fictional Third", paid: "" });
  assert.equal(id, "AG-115");
  assert.deepEqual(reopened.view().ms.slice(0, 2), before);
  assert.equal(reopened.describe().amount, 200000);
  reopened.db.close();
  assert.equal(register(t, dir).view().seq, 116);
});

test("an out-of-date ID sequence is detected before confirming a backup", (t) => {
  const a = register(t),
    b = register(t);
  add(a);
  const copy = changeCopy(a.backup(), "UPDATE settings SET seq=113");
  assert.throws(() => b.stage(copy));
});

test("a stale second store cannot replace the first registration with an upsert", (t) => {
  const dir = temp(),
    first = register(t, dir),
    stale = register(t, dir);
  assert.equal(add(first, { name: "Fictional First" }), "AG-113");
  const saved = snapshot(first);
  const submit = () => add(stale, { name: "Fictional Second", paid: "" });
  assert.throws(submit);
  // Even if the sequence drifts back, the occupied ID remains protected.
  first.db.exec("UPDATE settings SET seq=113");
  assert.throws(submit);
  first.db.close();
  stale.db.close();
  const reopened = register(t, dir);
  assert.deepEqual(snapshot(reopened), saved);
  assert.equal(reopened.describe().amount, 100000);
  assert.equal(reopened.view().events.length, 1);
});

test("damaged, unsupported and cross-workspace backups never replace the current register", (t) => {
  const a = register(t);
  add(a);
  const file = a.backup(),
    before = snapshot(a),
    bad = path.join(temp(), "bad.sqlite");
  fs.writeFileSync(bad, "Invalid fictional file");
  assert.throws(() => a.stage(bad));
  assert.throws(() => a.stage(changeCopy(file, "PRAGMA user_version=999")));
  assert.throws(() =>
    a.stage(changeCopy(file, "PRAGMA application_id=0x41473244")),
  );
  assert.throws(() => register(t, temp(), "demo"));
  assert.deepEqual(snapshot(a), before);
});

test("early, due-today, late, long-break and changed-duration renewals never create debt", (t) => {
  for (const offset of [6, 0, -3, -360]) {
    const store = register(t),
      target = shift(day, offset);
    const anchor = Number(target.slice(-2));
    // The earlier anchored plan can land on the last day of a shorter month.
    const start = end({ start: target, months: -1 });
    const id = add(store, { start, joined: start, paid: start });
    const member = store.view().ms[0];
    const old = member.history[0];
    if (old.anchor !== anchor) {
      store.change("restore", {
        ...snapshot(store),
        ms: [{ ...member, history: [{ ...old, anchor }] }],
      });
    }
    const previous = store.view().ms[0].history[0];
    assert.equal(end(previous), target);
    assert.equal(store.describe().outstanding, 0);
    const next = renewal(previous, day);
    assert.equal(next, offset > 0 ? target : day);
    store.change("renew", { ...form, id, start: next, months: 6, fee: 450000 });
    const [first, second] = store.view().ms[0].history;
    assert.deepEqual(first, previous);
    assert.equal(second.months, 6);
    assert.equal(second.start, next);
    assert.equal(store.describe().amount, 550000);
    assert.equal(store.describe().outstanding, 0);
  }
});

test("leap-day renewal keeps original cycle and a renewal is blocked while unpaid", (t) => {
  const a = register(t);
  const start = "2024-01-31",
    id = add(a, { start, joined: start, paid: start });
  a.change("renew", { ...form, id, start: "2024-02-29", paid: "2024-02-29" });
  const [first, second] = a.view().ms[0].history;
  assert.equal(end(first), "2024-02-29");
  assert.equal(end(second), "2024-03-31");
  const pending = add(a, { paid: "" });
  const before = snapshot(a);
  assert.throws(() =>
    a.change("renew", { ...form, id: pending, start: end(form) }),
  );
  assert.deepEqual(snapshot(a), before);
});

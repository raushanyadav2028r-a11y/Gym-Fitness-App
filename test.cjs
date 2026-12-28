const test = require("node:test"),
  assert = require("node:assert/strict"),
  { today, days, end, shift, renewal } = require("./dates.cjs"),
  { open: openRegister, legacy } = require("./store.cjs"),
  open = openRegister,
  fs = require("fs"),
  os = require("os"),
  path = require("path");
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "AG24-"));
const now = today(),
  info = {
    name: "सुरेश",
    phone: "9000000001",
    joined: now,
    photo: "",
    start: now,
    months: 3,
    fee: 240050,
    paid: now,
    method: "Cash",
  };
test("calendar month ends and restored billing day", () => {
  for (const [start, months, expected] of [
    ["2024-01-31", 1, "2024-02-29"],
    ["2025-01-31", 1, "2025-02-28"],
    ["2025-01-15", 3, "2025-04-15"],
    ["2025-08-31", 6, "2026-02-28"],
    ["2024-02-29", 12, "2025-02-28"],
    ["2025-01-01", 17, "2026-06-01"],
  ])
    assert.equal(end({ start, months }), expected);
  assert.equal(
    end({ start: "2024-02-29", months: 1, anchor: 31 }),
    "2024-03-31",
  );
  assert.equal(
    renewal({ start: "2024-01-01", months: 1 }, "2024-02-15"),
    "2024-02-15",
  );
  assert.equal(
    renewal({ start: "2024-01-01", months: 1 }, "2024-01-15"),
    "2024-02-01",
  );
  assert.equal(days(shift(now, 7)), 7);
});
test("new, duplicates, renewal, unchanged history, archive, deletion, removed command rejection and restart", () => {
  const dir = temp(),
    s = open(dir),
    id = "AG-113";
  s.change("add", info, 0);
  assert.throws(() => s.change("add", info, 0));
  assert.throws(() => s.change("add", info));
  assert.throws(() => s.change("add", { ...info, phone: "", fee: 4.3 }));
  assert.throws(() => s.change("renew", { ...info, id }));
  const member = () => s.view().ms.find((m) => m.id === id),
    p = member().history[0];
  s.change("renew", { ...info, id, start: end(p), months: 6, fee: 450000 });
  assert.deepEqual(member().history[0], p);
  assert.notEqual(member().history[1].receipt, p.receipt);
  s.change("edit", { ...info, id, name: "Edited" });
  for (const a of ["archive", "live", "deleted", "live"]) {
    s.change(a, { id });
    assert.equal(member().state, a);
  }
  assert.throws(() => s.change("remove"));
  s.db.close();
  const db = open(dir);
  assert.equal(db.view().ms.length, 1);
  assert.equal(db.view().ms[0].name, "Edited");
  db.db.close();
});
test("collection, duplicate prevention, valid and damaged backups", () => {
  const s = open(temp());
  s.change("add", {
    ...info,
    photo: require("./test-tiles.cjs")[0].photo,
    paid: "",
  });
  const file = s.backup(),
    id = "AG-113";
  s.change("collect", { ...info, id, fee: 0 });
  assert.equal(s.view().ms.at(-1).history[0].fee, info.fee);
  assert.throws(() => s.change("collect", { ...info, id }));
  s.change("restore", s.stage(file));
  assert.equal(s.view().ms.at(-1).history[0].paid, "");
  assert.ok(s.view().ms[0].photo);
  const bad = path.join(temp(), "invalid.sqlite");
  fs.writeFileSync(bad, "invalid");
  assert.throws(() => s.stage(bad));
  s.db.close();
});
test("JSON migration validates and rolls back duplicate records", () => {
  const a = open(temp()),
    file = path.join(temp(), "v2.json"),
    data = {
      format: "AG24-local-v2",
      register: {
        v: 2,
        seq: 201,
        members: [
          {
            ...info,
            id: "AG-200",
            sample: false,
            history: [{ ...info, anchor: +now.slice(-2), fee: 2400.5 }],
          },
        ],
      },
    };
  fs.writeFileSync(file, JSON.stringify(data));
  a.change("restore", a.stage(file));
  assert.equal(a.view().ms[0].history[0].fee, 240050);
  assert.throws(() => a.change("restore", a.stage(file)));
  assert.equal(a.view().ms.length, 1);
  data.register.members[0].history[0].start = "2025-02-30";
  assert.throws(() => legacy(data));
  a.db.close();
});
test("lazy photos survive reopening, latest correction and undo", () => {
  const dir = temp(),
    s = open(dir, () => true, true),
    id = "AG-113";
  s.change("add", { ...info, photo: require("./test-tiles.cjs")[0].photo });
  assert.equal(s.view().ms.at(-1).photo, "local");
  s.change("edit", { ...info, photo: "local", id, correct: true, fee: 12 });
  assert.equal(s.view().ms.at(-1).history[0].fee, 12);
  s.change("undo");
  assert.equal(s.view().ms.at(-1).history[0].fee, info.fee);
  assert.throws(() => s.change("undo"));
  s.db.close();
  const next = open(dir);
  assert.equal(next.view().ms.at(-1).photo, require("./test-tiles.cjs")[0].photo);
  next.db.close();
});
test("3000 imported profiles with long names, custom fees, no photos", () => {
  const s = open(temp()),
    ms = Array.from({ length: 3000 }, (_, i) => ({
      ...info,
      id: "AG-" + (1000 + i),
      name: "कुमार ".repeat(10) + i,
      phone: "",
      sample: false,
      state: "live",
      history: [
        {
          ...info,
          anchor: +now.slice(-2),
          months: 5,
          fee: 999999999,
          receipt: crypto.randomUUID(),
        },
      ],
    }));
  s.change("restore", { ms, seq: 4000, imported: true });
  assert.equal(s.view().ms.length, 3000);
  s.db.close();
});
test("partial payments never double count or exceed the fee", () => {
  const { transactions, balance } = require("./billing.cjs");
  const s = open(temp()),
    x = { ...info, id: "AG-113" };
  s.change("add", { ...info, paid: "" });
  const rev = s.view().rev;
  s.change("collect", { ...x, amount: 100000 }, rev);
  assert.throws(() => s.change("collect", { ...x, amount: 100000 }, rev));
  for (const amount of [0, -1, 1.5, 140051])
    assert.throws(() => s.change("collect", { ...x, amount }));
  assert.throws(() => s.change("renew", { ...x, start: end(info) }));
  const get = () => s.view().ms.at(-1).history[0];
  const first = transactions(get())[0];
  assert.equal(first.remaining, 140050);
  s.change("collect", { ...x, amount: 40050, method: "Bank" });
  s.change("collect", { ...x, amount: 100000, method: "UPI" });
  const rows = transactions(get());
  assert.equal(
    rows.reduce((n, p) => n + p.amount, 0),
    info.fee,
  );
  assert.equal(balance(get()), 0);
  assert.deepEqual(
    rows.map((r) => r.remaining),
    [140050, 100000, 0],
  );
  assert.equal(new Set(rows.map((r) => r.receipt)).size, 3);
  assert.equal(first.receipt, rows[0].receipt);
  s.change("renew", { ...x, start: end(info) });
  assert.equal(s.view().ms.at(-1).history.length, 2);
  s.db.close();
});
test("discounted membership, receipt balances, backup, signature and non-mutating reprints", () => {
  const { balance, transactions } = require("./billing.cjs");
  const dir = temp(),
    s = open(dir),
    discount = 12550,
    fee = 77450;
  const signature = require("./test-tiles.cjs")[0].photo;
  s.change("add", { ...info, discount, fee, paid: "" });
  const id = "AG-113",
    before = s.view().ms.at(-1);
  assert.equal(balance(before.history[0]), fee);
  s.change("collect", { ...info, id, amount: 25000 });
  s.change("collect", { ...info, id, amount: 52450, method: "UPI" });
  s.change("settings", {
    ...s.view().s,
    signature,
    terms: "Terms for testing",
    signer: "Test",
  });
  const original = structuredClone(s.view().ms.at(-1)),
    file = s.backup();
  const p = original.history[0];
  assert.equal(p.fee + p.discount, 90000);
  assert.deepEqual(
    transactions(p).map((r) => [r.amount, r.remaining]),
    [
      [25000, 52450],
      [52450, 0],
    ],
  );
  for (let i = 0; i < 3; i++)
    assert.deepEqual(
      transactions(p),
      transactions(s.view().ms.at(-1).history[0]),
    );
  assert.deepEqual(s.view().ms.at(-1), original);
  assert.throws(() =>
    s.change("renew", { ...info, id, start: end(p), discount: -1 }),
  );
  s.db.close();
  const b = open(dir);
  assert.deepEqual(b.view().ms.at(-1), original);
  b.change("restore", b.stage(file));
  assert.deepEqual(b.view().ms.at(-1), original);
  assert.equal(b.view().s.signature, signature);
  assert.equal(b.view().s.terms, "Terms for testing");
  assert.equal(b.view().s.signer, "Test");
  b.db.close();
});
const {
  report,
  distribution,
  businessMonth,
  inPeriod,
  sum,
} = require("./finance.cjs");
test("daily, weekly, yearly, previous month, discounts, splits, inactive, zero and method totals", () => {
  const h = (paid, fee, method, months = 1) => ({
    start: paid,
    paid,
    fee,
    method,
    months,
  });
  const ms = [
    {
      state: "live",
      joined: "2027-01-02",
      history: [
        {
          ...h("2027-01-02", 100000, "UPI"),
          discount: 5000,
          parts: [{ amount: 35000, paid: "2026-12-31", method: "Cash" }],
        },
      ],
    },
    { state: "archive", history: [h("2026-12-27", 30000, "Bank")] },
    {
      state: "live",
      history: [
        h("2026-12-28", 10000, "Cash"),
        h("2027-01-02", 20000, "Other", 3),
      ],
    },
    {
      state: "live",
      history: [
        {
          ...h("", 80000, "Cash"),
          start: "2027-01-01",
          parts: [{ amount: 25000, paid: "2027-01-01", method: "UPI" }],
        },
      ],
    },
    { state: "deleted", history: [h("2025-12-01", 15000, "Cash")] },
  ];
  for (const m of ms) m.joined = m.joined || m.history[0].start;
  const asOf = "2027-01-02",
    data = report(ms, asOf);
  assert.deepEqual(
    [
      data.today,
      data.todayCount,
      data.week,
      data.month,
      data.year,
      data.previous,
      data.lifetime,
      data.outstanding,
      data.pending,
      data.joined,
      data.renewals,
    ],
    [85000, 2, 155000, 110000, 110000, 75000, 200000, 55000, 1, 1, 1],
  );
  assert.deepEqual(
    data.daily.map((x) => x.amount),
    [30000, 10000, 0, 0, 35000, 25000, 85000],
  );
  assert.deepEqual(
    data.monthly.map((x) => x.amount),
    [0, 0, 0, 0, 75000, 110000],
  );
  assert.deepEqual(
    data.mix.map((x) => x.share),
    [30, 45, 15, 10],
  );
  assert.equal(data.change.toFixed(1), "46.7");
  assert.deepEqual(distribution(ms), [
    { months: 1, count: 2 },
    { months: 3, count: 1 },
  ]);
  const monthly = businessMonth(ms, data.ledger, "2027-01");
  assert.equal(monthly.collected, 110000);
  assert.equal(monthly.previous, 75000);
  assert.equal(monthly.renewals, 1);
  assert.equal(monthly.discounts, 5000);
  for (const [i, total] of [
    200000, 85000, 25000, 110000, 75000, 60000, 155000, 110000,
  ].entries()) {
    assert.equal(
      sum(
        data.ledger.filter(({ h }) =>
          inPeriod(h.paid, i, asOf, "2026-12-31", "2027-01-01"),
        ),
      ),
      total,
    );
  }
  const empty = report([], asOf);
  assert.equal(empty.change, null);
  assert.equal(empty.lifetime, 0);
  assert.equal(empty.outstanding, 0);
  assert.deepEqual(
    empty.mix.map((x) => x.share),
    [0, 0],
  );
  assert.equal(report([ms[2]], "2027-01-02").change, 100);
  assert.equal(report([ms[2]], "2027-02-02").change, -100);
});
test("Single register, obsolete commands rejected and legacy rows protected", () => {
  const dir = temp(),
    s = openRegister(dir);
  assert.equal(s.view().ms.length, 0);
  assert.throws(() =>
    openRegister(path.join(dir, "old"), undefined, false, "demo"),
  );
  assert.equal(fs.existsSync(path.join(dir, "old")), false);
  assert.throws(() => s.change("workspace", true));
  assert.equal(s.view().rev, 0);
  s.change("add", info);
  assert.equal(s.view().events[0].member, "AG-113");
  const b = s.stage(s.backup());
  b.ms.push({
    ...b.ms[0],
    id: "AG-101",
    sample: true,
    phone: "",
    history: [{ ...b.ms[0].history[0], receipt: crypto.randomUUID() }],
  });
  s.change("restore", b);
  s.db.close();
  const live = openRegister(dir);
  assert.equal(live.describe().hidden, 1);
  assert.equal(live.view().ms.length, 1);
  assert.equal(live.view().ms[0].name, info.name);
  assert.equal(live.db.prepare("select count(*) n from members").get().n, 2);
  assert.equal(report(live.view().ms, now).lifetime, info.fee);
  assert.throws(() => live.change("remove"));
  assert.equal(live.describe().hidden, 1);
  live.db.close();
});
test("optional mobile, invalid changes and legacy profile preservation", () => {
  const s = openRegister(temp()),
    id = "AG-113";
  for (const phone of [
    "0000000000",
    "9999999999",
    "1234567890",
    "1234",
    "९९९९९९९९९९",
  ])
    assert.throws(() => s.change("add", { ...info, phone }));
  s.change("add", { ...info, phone: "" });
  const legacy = { ...s.view().ms[0], phone: "0000000000" };
  s.change("restore", { ...s.view(), ms: [legacy] });
  const copy = s.backup();
  s.change("edit", { ...legacy, name: "Updated" });
  assert.equal(s.view().ms[0].phone, legacy.phone);
  assert.throws(() => s.change("edit", { ...legacy, phone: "8888888888" }));
  s.change("renew", { ...info, id, start: end(info) });
  assert.equal(s.view().ms[0].history.length, 2);
  s.change("edit", { ...legacy, phone: info.phone });
  s.change("restore", s.stage(copy));
  assert.deepEqual(s.view().ms, [legacy]);
  s.db.close();
});
test("unpaid to instalments, protected receipts, audited undo and renewal", () => {
  const s = openRegister(temp()),
    id = "AG-113",
    x = { ...info, id },
    read = () => s.view().ms,
    totals = () => report(read(), now);
  s.change("add", { ...info, paid: "" });
  assert.equal(totals().lifetime, 0);
  assert.equal(totals().outstanding, info.fee);
  assert.throws(() => s.change("renew", { ...x, start: end(info) }));
  s.change("collect", { ...x, amount: 40025 });
  const first = read();
  assert.throws(() =>
    s.change("edit", { ...x, paid: "", correct: true, fee: 50000 }),
  );
  assert.throws(() => s.change("collect", { ...x, amount: 200026 }));
  s.change("collect", { ...x, amount: 10000 });
  s.change("undo");
  assert.equal(s.view().events[0].member, id);
  assert.deepEqual(read(), first);
  s.change("collect", { ...x, amount: 200025, method: "UPI" });
  assert.throws(() => s.change("edit", { ...x, correct: true, fee: 400000 }));
  const settled = read()[0].history[0];
  assert.equal(totals().outstanding, 0);
  assert.equal(totals().lifetime, info.fee);
  s.change("renew", { ...x, start: end(info) });
  assert.deepEqual(read()[0].history[0], settled);
  assert.equal(totals().lifetime, 2 * info.fee);
  s.db.close();
});
test("registration with first instalment is atomic, restorable and settles once", () => {
  const dir = temp(),
    s = openRegister(dir),
    x = {
      ...info,
      received: "partial",
      discount: 12550,
      fee: 77450,
      method: "UPI",
      amount: 30025,
    };
  for (const amount of [undefined, 0, -1, 0.01, 77450, 77451])
    assert.throws(() => s.change("add", { ...x, amount }));
  assert.throws(() => s.change("add", { ...x, paid: "" }));
  assert.equal(s.view().seq, 113);
  assert.deepEqual(s.view().ms, []);
  s.change("add", x);
  const before = s.view().ms,
    file = s.backup(),
    stats = report(before, now);
  assert.equal(stats.lifetime, 30025);
  assert.equal(stats.outstanding, 47425);
  assert.equal(stats.ledger.length, 1);
  assert.equal(stats.ledger[0].h.method, "UPI");
  assert.equal(stats.ledger[0].h.remaining, 47425);
  assert.equal(stats.ledger[0].h.discount, 12550);
  const receipt = stats.ledger[0].h.receipt;
  assert.ok(receipt);
  s.change("undo");
  assert.equal(s.view().ms.length, 0);
  s.change("restore", s.stage(file));
  assert.deepEqual(s.view().ms, before);
  s.change("collect", { ...info, id: "AG-113", amount: 47425 });
  const totals = report(s.view().ms, now);
  assert.equal(totals.lifetime, 77450);
  assert.equal(totals.outstanding, 0);
  assert.equal(totals.ledger.length, 2);
  assert.equal(
    totals.ledger.find((t) => t.h.receipt === receipt).h.remaining,
    47425,
  );
  s.db.close();
  const restarted = openRegister(dir);
  assert.equal(report(restarted.view().ms, now).lifetime, 77450);
  restarted.db.close();
});
test("fee states use net paise and historical receipts retain their own balances", () => {
  const { paymentState, balance, transactions } = require("./billing.cjs");
  const p = { ...info, paid: "", fee: 90000, discount: 10000 };
  assert.equal(paymentState(p), "unpaid");
  for (const paid of ["", today()])
    assert.equal(paymentState({ ...p, paid, fee: 0 }), "free");
  assert.equal(paymentState({ ...p, paid: today() }), "paid");
  const part = {
    ...p,
    parts: [
      { amount: 30025, paid: today(), receipt: "test1" },
      { amount: 59974, paid: today(), receipt: "test2" },
    ],
  };
  assert.equal(paymentState(part), "partial");
  assert.equal(balance(part), 1);
  const settled = { ...part, paid: today(), receipt: "test3" };
  assert.equal(paymentState(settled), "paid");
  assert.equal(balance(settled), 0);
  assert.deepEqual(
    transactions(settled).map((h) => [h.amount, h.remaining]),
    [
      [30025, 59975],
      [59974, 1],
      [1, 0],
    ],
  );
  assert.equal(paymentState(part), "partial");
});
test("remove exactly one payment across part, full, deleted and archived plans, restore and restart", () => {
  const { transactions, balance } = require("./billing.cjs"),
    { businessMonth } = require("./finance.cjs");
  for (const [state, amounts, drop] of [
    ["live", [30025, 20050], 0],
    ["live", [30025, 59975], 0],
    ["live", [30025, 59975], 1],
    ["deleted", [90000], 0],
    ["deleted", [10000, 20000, 60000], 1],
    ["archive", [90000], 0],
    ["live", [90000], 0],
  ]) {
    const dir = temp(),
      s = openRegister(dir),
      id = "AG-113",
      x = {
        ...info,
        fee: 90000,
        discount: 1200,
        photo: require("./test-tiles.cjs")[0].photo,
      };
    s.change("add", { ...x, paid: "" });
    s.change("add", { ...info, phone: "", name: "Fictional control" });
    amounts.forEach((amount, i) =>
      s.change("collect", {
        ...x,
        id,
        amount,
        method: i === 0 ? "Cash" : "UPI",
      }),
    );
    if (state !== "live") s.change(state, { id });
    const before = s.view(),
      rows = transactions(before.ms[0].history[0]),
      selected = rows[drop],
      request = { id, receipt: selected.receipt };
    assert.throws(() =>
      s.change("removePayment", { ...request, id: "AG-114" }),
    );
    assert.throws(() => s.change("removePayment", request, before.rev - 1));
    const file = s.change("removePayment", request, before.rev);
    assert.ok(file.includes("before-removal-R-"));
    assert.deepEqual(s.stage(file).ms, before.ms);
    assert.throws(() => s.change("removePayment", request));
    const after = s.view(),
      period = after.ms[0].history[0],
      remaining = 90000 - amounts.reduce((a, b) => a + b, 0) + selected.amount;
    assert.equal(after.ms[0].state, state);
    assert.equal(after.ms[0].photo, x.photo);
    assert.deepEqual(after.ms[1], before.ms[1]);
    assert.equal(balance(period), remaining);
    const snapshot = (h) => [
      h.receipt,
      h.paid,
      h.method,
      h.amount,
      h.remaining,
      h.discount,
      h.start,
      h.months,
    ];
    assert.deepEqual(
      transactions(period).map(snapshot),
      rows.filter((r) => r.receipt !== selected.receipt).map(snapshot),
    );
    const a = report(before.ms, now),
      b = report(after.ms, now);
    for (const key of ["today", "week", "month", "year", "lifetime"])
      assert.equal(a[key] - b[key], selected.amount);
    assert.equal(b.outstanding, state === "live" ? remaining : 0);
    assert.equal(
      a.mix.find((i) => i.method === selected.method).amount -
        b.mix.find((i) => i.method === selected.method).amount,
      selected.amount,
    );
    assert.equal(
      businessMonth(after.ms, b.ledger, now.slice(0, 7)).collected,
      b.month,
    );
    assert.equal(
      b.ledger.some((t) => t.h.receipt === selected.receipt),
      false,
    );
    const corrected = s.backup();
    s.change("undo");
    assert.deepEqual(s.view().ms, before.ms);
    s.change("restore", s.stage(corrected));
    s.db.close();
    const reopened = openRegister(dir);
    assert.deepEqual(reopened.view().ms, after.ms);
    if (state !== "live") reopened.change("live", { id });
    assert.equal(report(reopened.view().ms, now).outstanding, remaining);
    reopened.change("collect", { ...x, id, amount: remaining });
    assert.equal(report(reopened.view().ms, now).outstanding, 0);
    assert.equal(report(reopened.view().ms, now).lifetime, 90000 + info.fee);
    reopened.change("restore", reopened.stage(file));
    assert.deepEqual(reopened.view().ms, before.ms);
    reopened.db.close();
  }
});
test("failed backup and rollback leave the receipt intact", () => {
  const dir = temp(),
    s = openRegister(dir);
  s.change("add", info);
  const before = s.view(),
    x = { id: "AG-113", receipt: before.ms[0].history[0].receipt };
  s.folder(path.join(dir, "fitness.sqlite"));
  assert.throws(() => s.change("removePayment", x));
  assert.deepEqual(s.view().ms, before.ms);
  assert.equal(s.view().rev, before.rev);
  s.folder(path.join(dir, "backups"));
  s.db.exec(
    "CREATE TRIGGER reject_removal BEFORE UPDATE ON memberships BEGIN SELECT RAISE(ABORT,'blocked'); END;",
  );
  assert.throws(() => s.change("removePayment", x));
  assert.equal(s.db.prepare("pragma user_version").get().user_version, 2);
  s.db.close();
  const reopened = openRegister(dir);
  assert.deepEqual(reopened.view().ms, before.ms);
  reopened.db.close();
});
test("earlier period removal preserves renewals, tracks all open plans and permits targeted collection", () => {
  const { memberBalance, transactions } = require("./billing.cjs");
  const dir = temp(),
    s = openRegister(dir),
    id = "AG-113",
    first = { ...info, months: 1, fee: 90000 },
    second = { ...first, id, start: end(first), fee: 110000 };
  s.change("add", first);
  s.change("renew", second);
  const [one, two] = s.view().ms[0].history;
  s.change("removePayment", { id, receipt: one.receipt });
  assert.deepEqual(s.view().ms[0].history[1], two);
  s.change("removePayment", { id, receipt: two.receipt });
  assert.equal(memberBalance(s.view().ms[0]), 200000);
  assert.equal(report(s.view().ms, now).pending, 1);
  s.change("collect", { ...second, periodStart: second.start, amount: 110000 });
  assert.throws(() => s.change("renew", { ...second, start: end(second) }));
  s.change("collect", {
    ...first,
    id,
    periodStart: first.start,
    amount: 30000,
  });
  assert.equal(memberBalance(s.view().ms[0]), 60000);
  s.change("collect", {
    ...first,
    id,
    periodStart: first.start,
    amount: 60000,
  });
  assert.deepEqual(
    s.view().ms[0].history.map((p) => transactions(p).map((h) => h.amount)),
    [[30000, 60000], [110000]],
  );
  s.change("settings", { ...s.view().s, terms: "QA" });
  assert.equal(s.db.prepare("pragma user_version").get().user_version, 5);
  s.change("renew", { ...second, start: end(second) });
  s.db.close();
  const reload = openRegister(dir);
  assert.equal(reload.view().ms[0].history.length, 3);
  reload.db.close();
});
test("temporary backup preference lock retries, persistent lock prevents payment removal", () => {
  const dir = temp(),
    s = openRegister(dir),
    rename = fs.renameSync;
  s.change("add", info);
  const before = s.view(),
    x = { id: "AG-113", receipt: before.ms[0].history[0].receipt };
  let attempts = 0;
  try {
    fs.renameSync = (src, dest) => {
      if (dest === path.join(dir, "backup.json") && ++attempts < 3)
        throw Object.assign(Error("lock"), { code: "EPERM" });
      return rename(src, dest);
    };
    const file = s.change("removePayment", x);
    assert.equal(attempts, 3);
    assert.deepEqual(s.stage(file).ms, before.ms);
    s.change("undo");
    fs.renameSync = () => {
      throw Object.assign(Error("lock"), { code: "EBUSY" });
    };
    assert.throws(() => s.change("removePayment", x), /lock/);
    assert.deepEqual(s.view().ms, before.ms);
  } finally {
    fs.renameSync = rename;
    s.db.close();
  }
});
test("month-to-date includes advance collections but not future plan starts", () => {
  const ms = [
    {
      state: "live",
      joined: "2026-12-31",
      history: [
        { start: "2026-12-31", paid: "2026-12-31", fee: 10000, method: "Cash" },
        {
          start: "2027-01-31",
          paid: "2027-01-15",
          fee: 7500,
          discount: 2500,
          method: "UPI",
        },
      ],
    },
  ];
  const data = report(ms, "2027-01-15");
  const m = businessMonth(ms, data.ledger, "2027-01", "2027-01-15");
  assert.equal(m.collected, data.month);
  assert.equal(m.previous, 10000);
  assert.equal(m.renewals, 0);
  assert.equal(m.discounts, 0);
  assert.equal(m.byDay["2027-01-15"], 7500);
  const full = businessMonth(ms, data.ledger, "2027-01", "2027-01-31");
  assert.equal(full.renewals, 1);
  assert.equal(full.discounts, 2500);
  assert.equal(full.collected, 7500);
});

const { whatsappNumber, reminderContext, chatLink } = require("./whatsapp.cjs");
test("WhatsApp normalizes Indian numbers and restricts handoff to one current member", () => {
  for (const v of [
    "9000000001",
    "09000000001",
    "919000000001",
    "+91 (90000) 00001",
    "+९१ ९००००००००१",
  ])
    assert.equal(whatsappNumber(v), "919000000001");
  for (const v of [
    null,
    undefined,
    "",
    "0000000000",
    "9999999999",
    "1234",
    "5123456789",
    "+1 9000000001",
    "++919000000001",
    "9000000001?x=1",
  ])
    assert.equal(whatsappNumber(v), "");
  const m = { id: "AG-120", state: "live", phone: "9000000001" };
  const b = { ms: [m], rev: 4 };
  const x = {
    id: m.id,
    day: now,
    number: "919000000001",
    message: "₹400.25 & ₹300?\nहिन्दी #+% = 👋",
  };
  assert.equal(
    chatLink(b, x, 4, now),
    "https://wa.me/919000000001?text=" + encodeURIComponent(x.message),
  );
  for (const patch of [
    { id: "AG-100" },
    { day: shift(now, -1) },
    { number: "919000000002" },
    { message: "   " },
    { message: "a".repeat(3001) },
  ])
    assert.throws(() => chatLink(b, { ...x, ...patch }, 4, now));
  assert.throws(() => chatLink(b, x, 3, now));
  for (const patch of [
    { state: "archive" },
    { state: "deleted" },
    { phone: "" },
    { sample: true },
  ])
    assert.throws(() =>
      chatLink({ ...b, ms: [{ ...m, ...patch }] }, x, 4, now),
    );
});
test("WhatsApp templates follow renewal boundaries, recorded instalments, reopened debt and zero fees", () => {
  const period = {
    start: "2026-01-01",
    months: 1,
    fee: 90000,
    paid: "",
    parts: [{ amount: 30025, receipt: "part", paid: "2026-01-01" }],
  };
  const ctx = (day, history = [period]) => reminderContext({ history }, day);
  assert.deepEqual(ctx("2026-01-24").kinds, [
    "pending",
    "welcome",
    "confirmation",
  ]);
  assert.deepEqual(ctx("2026-01-25").kinds, [
    "pending",
    "renew",
    "welcome",
    "confirmation",
  ]);
  assert.deepEqual(ctx("2026-02-01").kinds, [
    "pending",
    "renew",
    "confirmation",
  ]);
  assert.deepEqual(ctx("2026-02-02").kinds, [
    "pending",
    "expired",
    "confirmation",
  ]);
  const paid = { ...period, paid: "2026-01-23", receipt: "final" };
  assert.deepEqual(
    ctx("2026-01-24", [paid]).payments.map((x) => x.amount),
    [59975, 30025],
  );
  assert.deepEqual(ctx("2026-01-24", [paid]).kinds, [
    "welcome",
    "confirmation",
  ]);
  assert.deepEqual(ctx("2026-01-24", [{ ...paid, fee: 0, parts: [] }]).kinds, [
    "welcome",
  ]);
  assert.deepEqual(ctx("2026-01-24", [{ ...period, parts: [] }]).kinds, [
    "pending",
    "welcome",
  ]);
  const reopened = require("./billing.cjs").withoutPayment(paid, "part");
  const mixed = ctx("2026-02-02", [
    reopened,
    { start: "2026-02-01", months: 1, paid: "", fee: 70000 },
  ]);
  assert.equal(mixed.owed, 100025);
  assert.deepEqual(
    mixed.payments.map((x) => x.amount),
    [59975],
  );
  assert.deepEqual(mixed.kinds, ["pending", "confirmation"]);
});

const { validity } = require("./validity.cjs");
test("renewal bands use actual remaining plan days, independent of payments", () => {
  const plan = { start: "2025-01-01", months: 3 };
  for (const [d, tone] of [
    [-10, "expired"],
    [-1, "expired"],
    [0, "due"],
    [1, "urgent"],
    [2, "urgent"],
    [3, "urgent"],
    [4, "upcoming"],
    [7, "upcoming"],
    [8, "active"],
    [15, "active"],
    [16, "healthy"],
    [30, "healthy"],
    [90, "healthy"],
  ]) {
    const day = shift("2025-04-01", -d),
      info = validity(plan, day);
    assert.equal(info.left, d);
    assert.equal(info.tone, tone);
    assert.equal(info.total, 90);
    assert.equal(info.percent, Math.max(0, (100 * d) / 90));
    assert.deepEqual(
      validity({ ...plan, fee: 30000, paid: plan.start }, day),
      info,
    );
  }
});
test("renewal month ends, leap years, front-loaded renewals and invalid plans", () => {
  for (const [start, months, anchor, renewal, total] of [
    ["2024-01-31", 1, 31, "2024-02-29", 29],
    ["2025-01-31", 1, 31, "2025-02-28", 28],
    ["2024-02-29", 1, 31, "2024-03-31", 31],
    ["2024-02-29", 12, 29, "2025-02-28", 365],
    ["2023-03-01", 12, 1, "2024-03-01", 366],
    ["2025-04-01", 1, 1, "2025-05-01", 30],
  ]) {
    const plan = { start, months, anchor },
      info = validity(plan, start);
    assert.equal(info.renewal, renewal);
    assert.equal(info.total, total);
    assert.equal(info.percent, 100);
    assert.equal(validity(plan, shift(renewal, -1)).percent, 100 / total);
    assert.equal(validity(plan, shift(start, -1)).future, true);
    assert.equal(validity(plan, shift(start, -1)).percent, 100);
    assert.equal(validity(plan, renewal).percent, 0);
  }
  for (const plan of [
    null,
    {},
    { start: "2025-02-29", months: 1 },
    { start: "invalid", months: 1 },
    { start: now, months: 0 },
    { start: now, months: -1 },
    { start: now, months: 1, anchor: 32 },
  ])
    assert.equal(validity(plan, now), null);
  assert.equal(validity({ start: now, months: 1 }, ""), null);
});

test("advance paid last month counts on payment day, independently of joining and UTC entry", () => {
  const dir = temp(),
    s = open(dir),
    paid = end({ start: now, months: -1 }),
    startTime = Date.now();
  s.change("add", {
    ...info,
    paid,
    received: true,
    createdAt: "1998-01-01T00:00:00.000Z",
  });
  const [m] = s.view().ms,
    p = m.history[0],
    data = report([m], now);
  assert.equal(m.joined, now);
  assert.equal(p.start, now);
  assert.equal(p.paid, paid);
  assert.ok(
    Date.parse(p.createdAt) >= startTime &&
      Date.parse(p.createdAt) <= Date.now(),
  );
  assert.equal(data.previous, info.fee);
  assert.equal(data.today, 0);
  assert.equal(data.todayCount, 0);
  assert.equal(data.month, 0);
  assert.equal(data.monthCount, 0);
  assert.equal(data.week, 0);
  assert.equal(data.year, paid.slice(0, 4) === now.slice(0, 4) ? info.fee : 0);
  assert.equal(data.lifetime, info.fee);
  assert.equal(data.joined, 1);
  assert.equal(report([m], paid).today, info.fee);
  const last = businessMonth([m], data.ledger, paid.slice(0, 7));
  assert.equal(last.byDay[paid], info.fee);
  assert.equal(last.newMembers, 0);
  assert.equal(last.items[0].h.receipt, p.receipt);
  assert.equal(s.stage(s.backup()).ms[0].history[0].createdAt, p.createdAt);
  s.db.close();
  const reopened = open(dir);
  assert.deepEqual(reopened.view().ms, [m]);
  reopened.change("edit", {
    ...info,
    id: m.id,
    correct: true,
    paid: shift(paid, -1),
  });
  assert.deepEqual(reopened.view().ms[0].history[0], {
    ...p,
    paid: shift(paid, -1),
  });
  reopened.db.close();
});
test("out-of-order instalments and early renewal keep receipt amounts, timestamps and Excel dates", () => {
  const { transactions } = require("./billing.cjs"),
    { snapshot, stage } = require("./excel-db.cjs"),
    { encode, decode } = require("./excel-workbook.cjs"),
    { unpack } = require("./excel-zip.cjs");
  const s = open(temp()),
    id = "AG-113",
    prior = end({ start: now, months: -1 }),
    lastYear = +now.slice(0, 4) - 1 + "-12-31";
  s.change("add", { ...info, received: "partial", amount: 40050 });
  s.change("collect", { ...info, id, amount: 50000, paid: prior });
  s.change("collect", { ...info, id, amount: 150000, paid: lastYear });
  const first = s.view().ms[0].history[0],
    rows = transactions(first);
  assert.deepEqual(
    rows.map((r) => [r.paid, r.amount, r.remaining]),
    [
      [now, 40050, 200000],
      [prior, 50000, 150000],
      [lastYear, 150000, 0],
    ],
  );
  s.change("renew", { ...info, id, start: end(first), paid: "1999-12-31" });
  const ms = s.view().ms,
    data = report(ms, now);
  assert.equal(data.ledger.length, 4);
  assert.equal(data.today, 40050);
  assert.equal(
    data.year,
    40050 + (prior.slice(0, 4) === now.slice(0, 4) ? 50000 : 0),
  );
  assert.equal(data.outstanding, 0);
  assert.equal(data.lifetime, info.fee * 2);
  assert.equal(data.ledger.at(-1).h.paid, "1999-12-31");
  assert.deepEqual(ms[0].history[0], first);
  const b = snapshot(s.db),
    bytes = encode(b, {
      format: 1,
      app: require("./package.json").version,
      id: crypto.randomUUID(),
      created: new Date().toISOString(),
    });
  const sheets = unpack(bytes),
    payments = sheets.get("xl/worksheets/sheet6.xml").toString(),
    receipts = sheets.get("xl/worksheets/sheet9.xml").toString();
  for (const { h } of data.ledger) {
    const serial = Date.parse(h.paid) / 86400000 + 25569;
    assert.ok(h.createdAt && payments.includes(h.createdAt));
    for (const xml of [payments, receipts])
      assert.ok(
        xml.includes("<v>" + serial + "</v>") && xml.includes(h.receipt),
      );
  }
  const stageDir = temp(),
    hash = stage(stageDir, decode(bytes).b),
    copy = open(temp());
  copy.restoreExcel(path.join(stageDir, "fitness.sqlite"), hash, 0);
  assert.deepEqual(copy.view().ms, ms);
  assert.deepEqual(report(copy.view().ms, now), data);
  copy.change("removePayment", { id, receipt: rows[1].receipt });
  const surviving = transactions(copy.view().ms[0].history[0]);
  assert.deepEqual(
    surviving.map((r) => [r.receipt, r.createdAt, r.paid, r.amount]),
    [rows[0], rows[2]].map((r) => [r.receipt, r.createdAt, r.paid, r.amount]),
  );
  copy.db.close();
  s.db.close();
});
test("reject missing, future and malformed dates without writes on all payment paths", () => {
  const s = open(temp()),
    future = shift(now, 1),
    id = "AG-113";
  const rejects = (action, input) => {
    const before = s.view();
    for (const paid of [
      "",
      future,
      "2025-02-29",
      "0000-01-01",
      "2020-11-31",
      "2020-01-01T01:00:00Z",
    ])
      assert.throws(() => s.change(action, { ...input, paid }));
    assert.deepEqual(s.view(), before);
  };
  rejects("add", { ...info, received: true });
  rejects("add", { ...info, received: "partial", amount: 200 });
  s.change("add", { ...info, paid: "" });
  assert.equal(s.view().ms[0].history[0].createdAt, undefined);
  rejects("collect", { ...info, id, amount: 500 });
  s.change("collect", { ...info, id, paid: shift(now, -5) });
  rejects("renew", { ...info, id, start: end(info) });
  rejects("edit", { ...info, id, correct: true });
  s.db.close();
});

test("past plans independent of joining and payment, calendar expiry, reminders and restart", () => {
  const { validity } = require("./validity.cjs"),
    { reminderContext } = require("./whatsapp.cjs");
  const dir = temp(),
    s = open(dir),
    paid = shift(now, -2);
  for (const [start, months, due] of [
    ["2024-01-31", 1, "2024-02-29"],
    ["2023-11-30", 3, "2024-02-29"],
    ["2024-08-31", 6, "2025-02-28"],
    ["1999-12-31", 3, "2000-03-31"],
    ["0099-12-31", 1, "0100-01-31"],
  ]) {
    s.change("add", { ...info, phone: "", joined: now, paid, start, months });
    const m = s.view().ms.at(-1),
      p = m.history[0];
    assert.deepEqual([m.joined, p.start, p.paid], [now, start, paid]);
    assert.equal(end(p), due);
    assert.equal(validity(p, now).tone, "expired");
    assert.equal(validity(p, now).left, days(due, now));
    for (const [offset, tone, kind] of [
      [-6, "upcoming", "renew"],
      [-1, "urgent", "renew"],
      [0, "due", "renew"],
      [1, "expired", "expired"],
    ]) {
      const day = shift(due, offset);
      assert.equal(validity(p, day).tone, tone);
      assert.ok(reminderContext(m, day).kinds.includes(kind));
    }
  }
  const ms = s.view().ms;
  assert.equal(report(ms, paid).today, info.fee * ms.length);
  assert.equal(report(ms, now).today, 0);
  assert.equal(report(ms, now).joined, ms.length);
  assert.deepEqual(s.stage(s.backup()).ms, ms);
  s.db.close();
  const restarted = open(dir);
  assert.deepEqual(restarted.view().ms, ms);
  restarted.db.close();
});
test("renewal can predate joining, with previous plan protected and no overlap", () => {
  const s = open(temp()),
    id = "AG-113",
    initial = { ...info, start: "2024-01-31", months: 1 };
  s.change("add", initial);
  const old = s.view().ms[0].history[0];
  const x = { ...info, id, paid: shift(now, -4), months: 1 };
  for (const start of ["", "2024-02-28", "2024-02-30", "0000-02-01"])
    assert.throws(() => s.change("renew", { ...x, start }));
  assert.deepEqual(s.view().ms[0].history, [old]);
  s.change("renew", { ...x, start: "2024-02-29" });
  const renewed = s.view().ms[0].history[1];
  assert.equal(end(renewed), "2024-03-31");
  assert.equal(renewed.paid, x.paid);
  assert.deepEqual(s.view().ms[0].history[0], old);
  assert.throws(() =>
    s.change("edit", { ...x, start: "2024-02-20", correct: true }),
  );
  s.change("edit", { ...x, start: "2024-03-05", correct: true });
  const corrected = s.view().ms[0].history[1];
  assert.deepEqual(corrected, { ...renewed, start: "2024-03-05", anchor: 5 });
  assert.equal(end(corrected), "2024-04-05");
  s.change("edit", { ...x, joined: shift(now, -20) });
  assert.deepEqual(s.view().ms[0].history, [old, corrected]);
  s.db.close();
});
test("start-only edit preserves instalments, balances and audited receipts on backup, restore and undo", () => {
  const s = open(temp()),
    id = "AG-113",
    x = { ...info, id },
    start = "2023-12-12";
  s.change("add", { ...info, received: "partial", amount: 30000 });
  s.change("collect", { ...x, amount: 40000, paid: shift(now, -7) });
  const before = s.view().ms[0],
    p = before.history[0];
  const change = {
    ...x,
    correctStart: true,
    start,
    fee: 0,
    months: 6,
    paid: "",
    method: "Other",
    parts: [],
  };
  assert.throws(() => s.change("edit", { ...change, start: "2023-02-29" }));
  assert.throws(() => s.change("edit", { ...change, correct: true }));
  s.change("edit", change);
  const after = s.view(),
    changed = after.ms[0].history[0];
  assert.deepEqual(changed, { ...p, start, anchor: 12 });
  assert.equal(end(changed), "2024-03-12");
  assert.deepEqual(s.stage(after.lastFile).ms, [before]);
  assert.equal(after.events[0].action, "edit");
  assert.equal(report(after.ms, now).outstanding, info.fee - 70000);
  s.change("undo");
  assert.deepEqual(s.view().ms, [before]);
  s.change("collect", x);
  const settled = s.view().ms[0].history[0];
  s.change("edit", change);
  assert.deepEqual(s.view().ms[0].history[0], {
    ...settled,
    start,
    anchor: 12,
  });
  assert.equal(report(s.view().ms, now).outstanding, 0);
  s.db.close();
});

test("confirmed sharing is by member ID, not mobile, across deleted, live, archived, edit and undo", () => {
  const s = open(temp()),
    phone = info.phone,
    first = "AG-113",
    second = "AG-114";
  s.change("add", { ...info, photo: require("./test-tiles.cjs")[0].photo });
  s.change("archive", { id: first });
  const archived = s.view().ms[0];
  assert.throws(() => s.change("add", { ...info, shareWith: ["AG-999"] }));
  s.change("add", {
    ...info,
    name: "Fictional Second",
    shareWith: [first],
    paid: "",
  });
  assert.deepEqual(s.stage(s.view().lastFile).ms, [archived]);
  assert.deepEqual(s.view().ms[0], archived);
  s.change("live", { id: first });
  s.change("collect", { ...info, id: second, amount: 10000 });
  const two = s.view().ms;
  assert.deepEqual(
    two.map((m) => m.phone),
    [phone, phone],
  );
  assert.deepEqual(two[0].history, archived.history);
  assert.equal(report(two, now).lifetime, info.fee + 10000);
  assert.equal(report(two, now).outstanding, info.fee - 10000);
  assert.throws(() => s.change("add", { ...info, shareWith: [first] }));
  s.change("add", { ...info, name: "Fictional Third", phone: "" });
  const third = s.view().ms[2];
  assert.throws(() => s.change("edit", { ...third, phone }));
  s.change("edit", { ...third, phone, shareWith: [first, second] });
  assert.equal(s.view().ms[2].phone, phone);
  s.change("undo");
  assert.deepEqual(s.view().ms, [...two, third]);
  s.change("deleted", { id: first });
  s.change("deleted", { id: second });
  const deleted = s.view().ms;
  s.change("add", { ...info, name: "Fictional New" });
  assert.equal(s.view().ms.filter((m) => m.phone === phone).length, 3);
  assert.deepEqual(s.view().ms.slice(0, 3), deleted);
  s.change("undo");
  assert.deepEqual(s.view().ms, deleted);
  s.db.close();
});
test("mobile migration rolls back on a failed save or backup without losing photos or ledger", () => {
  const dir = temp(),
    s = open(dir),
    id = "AG-113";
  s.change("add", { ...info, photo: require("./test-tiles.cjs")[0].photo });
  s.change("deleted", { id });
  const { snapshot } = require("./excel-db.cjs"),
    before = snapshot(s.db);
  s.folder(path.join(dir, "fitness.sqlite"));
  assert.throws(() => s.change("add", info));
  assert.deepEqual(snapshot(s.db), before);
  s.folder(path.join(dir, "safe"));
  // This late check occurs inside the same transaction as the table rebuild.
  assert.throws(() => s.change("add", { ...info, fee: -2 }));
  assert.deepEqual(snapshot(s.db), before);
  assert.equal(s.db.prepare("pragma foreign_keys").get().foreign_keys, 1);
  assert.ok(
    s.db
      .prepare("select sql from sqlite_master where name='members'")
      .get()
      .sql.includes("UNIQUE"),
  );
  s.change("add", info);
  assert.equal(snapshot(s.db).schema, 6);
  assert.deepEqual(s.view().ms[0], before.ms[0]);
  assert.deepEqual(s.db.prepare("pragma foreign_key_check").all(), []);
  assert.equal(s.db.prepare("pragma foreign_keys").get().foreign_keys, 1);
  s.db.close();
});
test("shared phones survive SQLite, restart, Excel and older workbook restore, including removed receipts", () => {
  const dir = temp(),
    s = open(dir),
    id = "AG-113",
    x = { ...info, name: "Fictional Second", shareWith: [id] };
  const { snapshot, stage } = require("./excel-db.cjs"),
    { encode, decode } = require("./excel-workbook.cjs");
  const workbook = (b) =>
    decode(
      encode(b, {
        format: 1,
        app: require("./package.json").version,
        id: crypto.randomUUID(),
        created: new Date().toISOString(),
      }),
    ).b;
  s.change("add", info);
  const original = snapshot(s.db);
  s.change("add", x);
  s.change("removePayment", { id, receipt: original.ms[0].history[0].receipt });
  s.change("collect", { ...info, id });
  const saved = snapshot(s.db),
    backup = s.backup();
  assert.equal(saved.schema, 6);
  assert.deepEqual(workbook(saved), saved);
  s.db.close();
  const re = open(dir);
  assert.deepEqual(snapshot(re.db), saved);
  re.db.close();
  const copy = open(temp());
  copy.change("restore", copy.stage(backup));
  assert.deepEqual(copy.view().ms, saved.ms);
  for (const target of [saved, original, saved]) {
    const folder = temp(),
      hash = stage(folder, workbook(target));
    copy.restoreExcel(
      path.join(folder, "fitness.sqlite"),
      hash,
      copy.view().rev,
    );
    assert.deepEqual(snapshot(copy.db), target);
    assert.deepEqual(copy.db.prepare("pragma foreign_key_check").all(), []);
  }
  copy.db.close();
});

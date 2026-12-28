const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { test } = require("node:test"),
  { spawnSync } = require("node:child_process");
const { open } = require("./store.cjs"),
  { openTestRegister } = require("./test-register.cjs"),
  { today } = require("./dates.cjs");
const {
  snapshot,
  counts,
  digest,
  load,
  validate,
  stage,
  sha,
} = require("./excel-db.cjs");
const {
  service,
  fileName,
  retention,
  background,
} = require("./excel-service.cjs");
const { encode, decode } = require("./excel-workbook.cjs"),
  { pack, unpack } = require("./excel-zip.cjs");
const { report } = require("./finance.cjs");
const { DOMParser } = require("@xmldom/xmldom");
const qa = path.join(__dirname, ".qa", "excel");
fs.mkdirSync(qa, { recursive: true });
const fixture = () => fs.mkdtempSync(path.join(qa, "fixture-"));
const temp = fixture();
function clean() {
  if (path.dirname(temp) === qa && path.basename(temp).startsWith("fixture-"))
    fs.rmSync(temp, { force: true, recursive: true, maxRetries: 3 });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn) {
  for (let n = 0; n < 200; n++) {
    if (fn()) return;
    await wait(100);
  }
  throw Error("timeout");
}
function stats(b) {
  const a = report(b.ms, today());
  return [
    a.today,
    a.week,
    a.month,
    a.year,
    a.lifetime,
    a.outstanding,
    a.pending,
    a.ledger.length,
  ];
}
async function seed(dir) {
  const s = openTestRegister(path.join(dir, "synthetic")),
    data = s.stage(s.backup());
  s.db.close();
  for (const m of data.ms) {
    m.sample = false;
    m.phone = "";
  }
  data.ms[0].name = "=TEST & <योग> ' सदस्य";
  data.ms[0].notes = "+123\r\n@TEST _x003D_";
  data.ms[0].phone = "0123456789";
  data.ms[1].id = "AG-987654321";
  data.seq = 987654322;
  data.s.logo = data.ms[0].photo;
  const pixels = require("node:crypto").randomBytes(400 * 400 * 3);
  data.s.signature =
    "data:image/jpeg;base64," +
    (
      await require("sharp")(pixels, {
        raw: { width: 400, height: 400, channels: 3 },
      })
        .jpeg()
        .toBuffer()
    ).toString("base64");
  data.s.terms = "No refunds & <test>";
  data.s.signer = "योग परीक्षण";
  data.s.fees[9] = 615050;
  const d = open(dir, undefined, true);
  d.change("restore", data);
  d.change("archive", { id: "AG-118" });
  d.change("live", { id: "AG-118" });
  return d;
}
test("Portable Excel suite", async (t) => {
  t.after(clean);
  const source = path.join(temp, "source"),
    target = path.join(temp, "target");
  const s = await seed(source),
    svc = service(source, s);
  const b = snapshot(s.db, false),
    original = digest(b),
    c = counts(b);
  const file = path.join(temp, fileName());
  await svc.backup(file);
  const bytes = fs.readFileSync(file);
  console.log(
    "before",
    JSON.stringify(c),
    "dashboard",
    stats(b),
    "bytes",
    bytes.length,
  );
  assert.equal(c.members, 330);
  assert.equal(c.attachments, 14);
  assert.equal(c.payments, 725);
  assert.equal(svc.status().last.records, c.records);
  await assert.rejects(svc.backup(file), /exists/);
  assert.ok(fs.readFileSync(file).equals(bytes));
  svc.dispose();
  s.db.close();
  fs.rmSync(source, { recursive: true });
  assert.ok(!fs.existsSync(source));
  const fresh = open(target, undefined, true),
    restore = service(target, fresh);
  t.after(() => {
    restore.dispose();
    if (fresh.db.isOpen) fresh.db.close();
  });
  const empty = digest(snapshot(fresh.db, false));
  await t.test(
    "All XML parts, headers, cells, text IDs, hidden files, date and money styles",
    () => {
      const p = unpack(bytes),
        parser = new DOMParser();
      assert.equal(p.size, 19);
      const parse = (k) =>
        parser.parseFromString(p.get(k).toString(), "application/xml");
      const sheets = Array.from(
        parse("xl/workbook.xml").getElementsByTagName("sheet"),
      );
      assert.equal(sheets.length, 14);
      assert.equal(sheets[12].getAttribute("state"), "hidden");
      const countsList = [];
      sheets.forEach((sheet, i) => {
        const x = parse("xl/worksheets/sheet" + (i + 1) + ".xml");
        const n = x.getElementsByTagName("row").length - 1;
        countsList.push(n);
        assert.equal(x.getElementsByTagName("autoFilter").length, 1);
        assert.equal(
          x.getElementsByTagName("pane")[0].getAttribute("ySplit"),
          "1",
        );
        assert.equal(x.getElementsByTagName("f").length, 0);
        assert.ok(sheet.getAttribute("name").length <= 31);
        if (i === 2) {
          const row = x
            .getElementsByTagName("row")[1]
            .getElementsByTagName("c");
          assert.equal(row[1].textContent, b.ms[0].name);
          assert.equal(row[2].textContent, "0123456789");
          assert.equal(row[2].getAttribute("t"), "inlineStr");
          assert.equal(row[4].getAttribute("s"), "3");
          assert.equal(row[10].getAttribute("s"), "2");
        }
      });
      console.log("tab counts", countsList.join(","));
      assert.deepEqual(countsList.slice(0, 12), [
        13,
        1,
        330,
        5,
        c.memberships,
        725,
        b.ms.filter((m) => require("./billing.cjs").memberBalance(m)).length,
        c.memberships - 330,
        725,
        Object.keys(b.s).length - 2,
        c.events,
        14,
      ]);
      assert.ok(countsList[12] > 20);
      assert.equal(countsList[13], 21);
    },
  );
  await t.test(
    "Tampering, macros, missing sheets, truncation, bad fields and wrong workspace",
    () => {
      assert.throws(() => validate({ ...b, demo: true }), /workspace/);
      assert.throws(() => decode(bytes.subarray(0, bytes.length - 100), false));
      for (const mutate of [
        (p) => p.delete("xl/worksheets/sheet6.xml"),
        (p) => p.set("xl/vbaProject.bin", "active"),
        (p) =>
          p.set(
            "xl/worksheets/sheet3.xml",
            p
              .get("xl/worksheets/sheet3.xml")
              .toString()
              .replace("0123456789", "9999999999"),
          ),
        (p) =>
          p.set(
            "xl/worksheets/sheet13.xml",
            p
              .get("xl/worksheets/sheet13.xml")
              .toString()
              .replace("/9j/", "A9j/"),
          ),
        (p) => p.set("xl/worksheets/sheet1.xml", "<f>1</f>"),
        (p) => p.set("xl/_rels/workbook.xml.rels", "external"),
      ]) {
        const p = unpack(bytes);
        mutate(p);
        assert.throws(() => decode(pack(p), false));
      }
      for (const mutate of [
        (x) => x.ms.push(x.ms[1]),
        (x) => (x.ms[1].history[0].fee = -1),
        (x) => (x.ms[2].joined = "2025-02-31"),
        (x) => (x.s.unknown = "secret"),
        (x) => (x.seq = 101),
        (x) => (x.ms[0].history[0].receipt = x.ms[1].history[0].receipt),
        (x) => (x.schema = 9),
      ]) {
        const bad = structuredClone(b);
        mutate(bad);
        assert.throws(() => validate(bad, false));
      }
      const other = encode(b, {
        format: 2,
        app: "1.3.5",
        created: new Date().toISOString(),
        id: crypto.randomUUID(),
      });
      assert.throws(() => decode(other, false), /version/);
    },
  );
  await t.test(
    "Cancel, failed safety backup, stage change and stale revision leave current DB intact",
    async () => {
      let preview = await restore.preview(file);
      preview.dispose();
      assert.equal(digest(snapshot(fresh.db, false)), empty);
      const blocker = path.join(temp, "blocker");
      fs.writeFileSync(blocker, "file");
      fresh.folder(blocker);
      preview = await restore.preview(file);
      assert.throws(() => preview.confirm(0));
      assert.equal(digest(snapshot(fresh.db, false)), empty);
      fresh.folder(path.join(temp, "recovery"));
      assert.throws(() => preview.confirm(10));
      const staged = fs
        .readdirSync(target)
        .find((n) => n.startsWith("excel-stage-"));
      const db = new (require("node:sqlite").DatabaseSync)(
        path.join(target, staged, "fitness.sqlite"),
      );
      db.exec("delete from photos");
      db.close();
      assert.throws(() => preview.confirm(0));
      preview.dispose();
      assert.equal(digest(snapshot(fresh.db, false)), empty);
    },
  );
  await t.test(
    "Single workbook, fresh install, repeated import and verified recovery copies",
    async () => {
      for (let i = 0; i < 2; i++) {
        const preview = await restore.preview(file);
        assert.deepEqual(preview.summary.selected, c);
        const safety = preview.confirm(fresh.view().rev);
        preview.dispose();
        assert.equal(digest(load(safety, false)), i ? original : empty);
        const a = snapshot(fresh.db, false);
        assert.equal(digest(a), original);
        assert.deepEqual(stats(a), stats(b));
        assert.deepEqual(counts(a), c);
        assert.equal(fresh.view().seq, 987654322);
        assert.equal(
          fresh.db.prepare("pragma integrity_check").get().integrity_check,
          "ok",
        );
        console.log("restore", i + 1, JSON.stringify(counts(a)), stats(a));
      }
      assert.ok(fs.readFileSync(file).equals(bytes));
      restore.dispose();
      fresh.db.close();
      const reopened = open(target, undefined, true);
      assert.equal(digest(snapshot(reopened.db, false)), original);
      reopened.db.close();
    },
  );
  await t.test(
    "Abrupt exit in SQLite write after deletion rolls back on reopen",
    () => {
      const dir = path.join(temp, "crash"),
        staged = path.join(temp, "crash-stage");
      fs.mkdirSync(staged);
      const before = open(dir);
      before.change("add", {
        name: "Original",
        start: today(),
        joined: today(),
        photo: "",
        phone: "",
        months: 1,
        fee: 10000,
        method: "Cash",
        paid: today(),
      });
      const fingerprint = digest(snapshot(before.db, false));
      before.db.close();
      const hash = stage(staged, b);
      const result = spawnSync(
        process.execPath,
        [
          "-e",
          `const s=require("./store.cjs").open(process.argv[1]);s.db.function("interrupt",()=>process.exit(77));s.db.exec("create temp trigger interrupted before insert on memberships begin select interrupt();end");s.restoreExcel(process.argv[2],process.argv[3],0)`,
          dir,
          path.join(staged, "fitness.sqlite"),
          hash,
        ],
        { cwd: __dirname },
      );
      assert.equal(result.status, 77, result.stderr?.toString().slice(0, 200));
      const recovered = open(dir);
      assert.equal(digest(snapshot(recovered.db, false)), fingerprint);
      recovered.db.close();
    },
  );
});
test("Daily rotation, burst changes, manual files, failures and retry", async (t) => {
  const dir = fixture(),
    s = open(dir),
    sc = service(dir, s, () => {}, 170);
  t.after(() => {
    sc.dispose();
    s.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const folder = path.join(dir, "drive");
  fs.mkdirSync(folder);
  sc.configure({ folder });
  const manual = path.join(folder, fileName());
  await sc.backup(manual);
  sc.configure({ auto: true });
  await until(() => !sc.status().running);
  assert.ok(!sc.status().warning);
  const first = sc.status().last;
  await sc.daily();
  assert.equal(sc.status().last.at, first.at);
  await wait(1100);
  for (let i = 0; i < 4; i++) {
    s.change("add", {
      name: "Test " + i,
      start: today(),
      joined: today(),
      photo: "",
      phone: "",
      months: 1,
      fee: 10000,
      method: "Cash",
      paid: today(),
    });
    sc.changed();
  }
  await until(() => !sc.status().running && sc.status().last.at !== first.at);
  const updated = sc.status().last.file,
    autoDir = path.dirname(updated);
  assert.equal(decode(fs.readFileSync(updated), false).b.ms.length, 4);
  assert.ok(fs.existsSync(manual));
  assert.ok(!fs.existsSync(first.file));
  const rows = [];
  for (let i = 10; i >= 1; i--) {
    const day = "2025-01-" + String(i).padStart(2, "0");
    const file = path.join(autoDir, fileName(new Date(day)));
    fs.copyFileSync(updated, file);
    rows.push({ file, day, hash: sha(fs.readFileSync(file)) });
  }
  const { keep, obsolete } = retention(rows);
  assert.equal(keep.length, 7);
  assert.equal(obsolete.length, 3);
  const special = path.join(autoDir, "owner.xlsx");
  fs.writeFileSync(special, "keep");
  await background({ task: "prune", autoDir, obsolete });
  assert.ok(fs.existsSync(special) && fs.existsSync(manual));
  assert.equal(rows.filter((row) => fs.existsSync(row.file)).length, 7);
  // Simulate prior daily exports in the device-local inventory. Exercise
  // real scheduling, replacement and pruning on next app start.
  sc.dispose();
  const prefs = path.join(dir, "excel.json");
  const saved = JSON.parse(fs.readFileSync(prefs, "utf8"));
  const older = { ...rows[7], hash: "changed outside the app" };
  fs.copyFileSync(updated, older.file);
  fs.writeFileSync(
    prefs,
    JSON.stringify({ ...saved, day: rows[0].day, versions: [...keep, older] }),
  );
  await wait(1100);
  const scheduler = service(dir, s);
  await until(() => !scheduler.status().running);
  assert.ok(!scheduler.status().warning);
  assert.equal(JSON.parse(fs.readFileSync(prefs, "utf8")).versions.length, 7);
  assert.ok(
    fs.existsSync(older.file) &&
      fs.existsSync(manual) &&
      !fs.existsSync(keep.at(-1).file),
  );
  scheduler.dispose();
  const blocker = path.join(dir, "blocked");
  fs.writeFileSync(blocker, "x");
  const retry = service(dir, s);
  t.after(() => retry.dispose());
  retry.configure({ folder: blocker });
  await until(() => !retry.status().running);
  assert.ok(retry.status().warning);
  retry.configure({ folder: path.join(dir, "retry") });
  await until(() => !retry.status().running);
  assert.ok(!retry.status().warning && fs.existsSync(retry.status().last.file));
});
test("Online snapshot reconciles to one committed revision while 35 saves run", async (t) => {
  const dir = fixture(),
    s = open(dir),
    x = service(dir, s),
    file = path.join(dir, fileName());
  t.after(() => {
    x.dispose();
    s.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const saving = x.backup(file);
  for (let i = 0; i < 35; i++) {
    s.change("add", {
      name: "Concurrent " + i,
      start: today(),
      joined: today(),
      photo: "",
      phone: "",
      months: 1,
      fee: 10000,
      method: "Cash",
      paid: today(),
    });
    await wait(12);
  }
  await saving;
  const copy = decode(fs.readFileSync(file), false).b;
  assert.equal(copy.ms.length, copy.audit.length);
  assert.equal(copy.seq, 113 + copy.ms.length);
  assert.equal(counts(copy).amount, copy.ms.length * 10000);
  assert.equal(s.view().ms.length, 35);
  console.log(
    "Online backup included",
    copy.ms.length,
    "complete records out of 35 total saved",
  );
});

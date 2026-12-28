// Real form submissions in disposable Electron profiles, never the installed app.
const path = require("node:path"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const project=path.resolve(__dirname,"../..");
const { today, end, shift } = require(project+"/dates.cjs");
const qa = path.join(project, ".qa", "mobile-match");
fs.mkdirSync(qa, { recursive: true });
const temp = fs.mkdtempSync(path.join(qa, "ui-"));
for (const key of ["APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "TMPDIR"])
  process.env[key] = temp;
const { _electron } = require("playwright-core");
const packaged = process.argv.includes("--packaged"),
  now = today(),
  prev = end({ start: now, months: -1 }),
  old = shift(now, -80);
const money = (n) => "₹" + n.toLocaleString("en-IN");
const date = (s) =>
  new Date(s).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const excel = path.join(temp, "register.xlsx"),
  csv = path.join(temp, "month.csv");
const root = path.join(
  project,
  "release",
  "1.3.10-mobile-match",
  "win-unpacked",
);
async function run(restore) {
  const app = await _electron.launch({
    executablePath: packaged
      ? path.join(root, "AG24 Fitness.exe")
      : require("electron"),
    args: [
      ...(!packaged ? [project] : []),
      "--user-data-dir=" +
        path.join(temp, restore ? "restore-browser" : "browser"),
    ],
    env: { ...process.env, AG24_QA: "1" },
    timeout: 90000,
  });
  let p;
  try {
    const dir = await app.evaluate(
      ({ app, dialog, shell }, [excel, csv]) => {
        dialog.showSaveDialog = async (_, o) => ({
          filePath: o.defaultPath.endsWith(".csv") ? csv : excel,
        });
        dialog.showOpenDialog = async () => ({ filePaths: [excel] });
        shell.openExternal = shell.openPath = async () => {
          throw Error("external action blocked");
        };
        return app.getPath("userData");
      },
      [excel, csv],
    );
    assert.ok(dir.startsWith(temp + path.sep + "ag24-"));
    p = await app.firstWindow();
    p.setDefaultTimeout(10000);
    await p.evaluate(() => {
      window.confirmations = [];
      window.confirm = (message) => {
        window.confirmations.push(message);
        return true;
      };
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const el = (q) => p.locator(q),
      click = (q) => el(q).click(),
      nav = (i) => click("aside button:nth-of-type(" + i + ")"),
      all = (q) => el(q).allInnerTexts(),
      text = (q) => el(q).innerText(),
      field = (n) => el("input[name=" + n + "]"),
      key = (k) => p.keyboard.press(k),
      read = () => p.evaluate(() => window.gym("read")),
      snap = (name) =>
        p.screenshot({
          path: path.join(temp, name + ".png"),
          animations: "disabled",
        });
    await p.setViewportSize({ width: 1280, height: 800 });
    await el(".stats").waitFor();
    assert.equal((await read()).ms.length, 0);
    if (restore) {
      await nav(6);
      await click(".importExcel");
      await el(".restorePreview").waitFor();
      await click("dialog footer .primary");
      await el("dialog").waitFor({ state: "hidden" });
      const restored = await read();
      assert.deepEqual(restored.ms, restore);
      await nav(2);
      assert.equal(await el("tbody .expiredRow").count(), 2);
      console.log(
        "PASS both historical plans show expired after Excel restore",
      );
      assert.ok(fs.existsSync(restored.excel.recovery));
      await nav(3);
      const thisMonth = (days, amount) =>
        shift(now, -days).startsWith(now.slice(0, 7)) ? amount : 0;
      const collected = thisMonth(3, 300) + thisMonth(6, 500);
      assert.deepEqual(
        await all(".metric strong"),
        [0, collected, 2850, 0].map(money),
      );
      assert.deepEqual(errors, []);
      console.log(
        "PASS Excel import into fresh profile, safety copy and all payment dates, IDs, creation times and totals",
      );
      return;
    }
    const payment = field("paid");
    async function defaultDate() {
      await payment.waitFor();
      assert.equal(await payment.inputValue(), now);
      assert.equal(await payment.getAttribute("max"), now);
      assert.equal(await payment.getAttribute("min"), null);
    }
    const save = async () => {
      await key("Control+s");
      await el(".postSave").waitFor();
    };
    await key("Control+n");
    await field("name").fill("Fictional Advance");
    await field("fee").fill("1500");
    await click("[name=received][value=true]");
    await defaultDate();
    await payment.fill(shift(now, 1));
    await key("Control+s");
    await el("#issue-paid").waitFor();
    assert.equal((await read()).ms.length, 0);
    await payment.fill(prev);
    await field("joined").fill(old);
    await field("start").fill(shift(old, 1));
    assert.equal(await payment.inputValue(), prev);
    await field("joined").fill(now);
    assert.equal(await field("start").inputValue(), shift(old, 1));
    await field("start").fill(now);
    assert.equal(await payment.inputValue(), prev);
    await payment.focus();
    await snap("date-picker");
    await save();
    const m = (await read()).ms[0],
      h = m.history[0];
    assert.equal(h.paid, prev);
    assert.equal(h.start, now);
    assert.equal(m.joined, now);
    assert.ok(h.createdAt.endsWith("Z"));
    console.log("PASS future blocked and independent dates", {
      joined: m.joined,
      paid: h.paid,
      created: h.createdAt,
    });
    await key("Escape");
    await nav(1);
    assert.equal(await text(".overview .income strong"), money(0));
    assert.equal(await text(".overview .line.earned b"), money(0));
    await nav(3);
    assert.deepEqual(await all(".metric strong"), [0, 0, 1500, 0].map(money));
    assert.deepEqual(
      await all(".periodStrip b"),
      [0, prev.slice(0, 4) === now.slice(0, 4) ? 1500 : 0, 1500].map(money),
    );
    await snap("payments");
    const filter = el("select[aria-label='Payment date']");
    await filter.selectOption("1");
    assert.equal(await el(".transactions tbody tr").count(), 0);
    await filter.selectOption("4");
    assert.equal(await text(".transactionTitle b"), money(1500));
    assert.equal(await text(".transactions tbody td:nth-child(3)"), date(prev));
    await click(".receiptCode");
    assert.ok((await text(".receiptId")).includes(date(prev)));
    assert.ok((await text(".receiptPlan")).includes(date(now)));
    await snap("receipt");
    await key("Escape");
    console.log(
      "PASS dashboard and payment filters, receipt, weekly/yearly totals. Today 0, this month 0, previous month 1500",
    );
    await click(".periodStrip button");
    await el(".businessReport").waitFor();
    assert.deepEqual((await all(".reportGrid b")).slice(0, 3), [
      "₹0.00",
      "0",
      "₹1,500.00",
    ]);
    await el(".reportSelect input").fill(prev.slice(0, 7));
    assert.deepEqual((await all(".reportGrid b")).slice(0, 2), [
      "₹1,500.00",
      "1",
    ]);
    assert.ok(
      (await all(".dailyReport>div"))[Number(prev.slice(-2)) - 1].endsWith(
        money(1500),
      ),
    );
    await snap("report");
    await click("dialog footer button:has-text('CSV')");
    for (let n = 0; n < 80 && !fs.existsSync(csv); n++)
      await p.waitForTimeout(100);
    const output = fs.readFileSync(csv, "utf8");
    assert.ok(
      output.includes(prev) &&
        output.includes("1500.00") &&
        output.includes(m.id),
    );
    await key("Escape");
    console.log("PASS previous month report, daily bucket and CSV");
    await nav(2);
    const edit = async () =>
      click(".profileActions button:has-text('Edit Member')");
    const saveEdit = async () => {
      await key("Control+s");
      await el(".profileActions").waitFor();
    };
    const start = field("start");
    await click("tbody .identity");
    await edit();
    await click("label.check input");
    await start.fill("2024-01-31");
    await field("joined").fill(shift(now, -4));
    assert.equal(await start.inputValue(), "2024-01-31");
    assert.equal(await payment.inputValue(), prev);
    assert.ok((await text(".summary")).includes(date("2024-02-29")));
    await saveEdit();
    const edited = (await read()).ms[0];
    assert.deepEqual(edited.history[0], {
      ...h,
      start: "2024-01-31",
      anchor: 31,
    });
    assert.equal(edited.joined, shift(now, -4));
    await key("Escape");
    await el("tbody .expiredRow .validity.band-expired").waitFor();
    await click("tbody .expiredRow .remind");
    assert.equal(await el(".draftKind").inputValue(), "expired");
    assert.ok(
      (await el("dialog textarea").inputValue()).includes(date("2024-02-28")),
    );
    await key("Escape");
    console.log(
      "PASS existing paid member, independent joining date, expiry and expired reminder preview",
    );
    await key("Control+n");
    await field("name").fill("Fictional Existing");
    await start.fill("2024-01-31");
    await field("joined").fill(old);
    for (const [months, due] of [
      [1, "2024-02-29"],
      [3, "2024-04-30"],
      [6, "2024-07-31"],
    ]) {
      await click(
        ".plans button:nth-of-type(" + { 1: 1, 3: 2, 6: 3 }[months] + ")",
      );
      assert.equal(await start.inputValue(), "2024-01-31");
      assert.ok((await text(".summary")).includes(date(due)));
      assert.ok((await text(".summary")).includes(date(shift(due, -1))));
      assert.equal(
        await text(".summary .badge"),
        "Expired · " + (Date.parse(now) - Date.parse(due)) / 86400000 + "d",
      );
    }
    console.log(
      "PASS Jan 31 plus 1, 3 and 6 month previews, last valid day and remaining days",
    );
    await click(".plans button:first-child");
    await start.fill(shift(old, -12));
    await field("fee").fill("1000");
    await click("[name=received][value=partial]");
    await defaultDate();
    await field("amount").fill("300");
    await payment.fill(shift(now, -3));
    await start.focus();
    await p.waitForTimeout(350);
    await snap("historic-add");
    await save();
    const part = (await read()).ms.find((x) => x.name === "Fictional Existing")
      .history[0];
    assert.equal(part.start, shift(old, -12));
    await edit();
    await click("label.check input");
    await start.fill(shift(old, -2));
    assert.equal(await payment.count(), 0);
    await saveEdit();
    const corrected = (await read()).ms.find(
      (x) => x.name === "Fictional Existing",
    ).history[0];
    assert.deepEqual(corrected, {
      ...part,
      start: shift(old, -2),
      anchor: Number(shift(old, -2).slice(-2)),
    });
    console.log(
      "PASS new historical membership and locked instalment start-only correction",
    );
    await click(".profileActions .primary");
    await defaultDate();
    await payment.fill(prev);
    await field("amount").fill("200");
    await save();
    await click(".profileActions .primary");
    await defaultDate();
    await payment.fill(shift(now, -6));
    await save();
    const initial = (await read()).ms.find(
      (x) => x.name === "Fictional Existing",
    );
    assert.equal(initial.joined, old);
    assert.deepEqual(
      initial.history[0].parts.map((x) => x.paid),
      [shift(now, -3), prev],
    );
    assert.equal(initial.history[0].paid, shift(now, -6));
    assert.ok(
      (await text("dialog")).includes("Last payment · " + date(shift(now, -3))),
    );
    await click(".profileActions .primary");
    await defaultDate();
    await payment.fill(shift(prev, -1));
    await start.fill(shift(end(initial.history[0]), -1));
    await key("Control+s");
    assert.match(await text("#issue-start"), /overlap/);
    assert.equal(
      (await read()).ms.find((x) => x.id === initial.id).history.length,
      1,
    );
    const historical = shift(now, -40);
    await start.fill(historical);
    assert.equal(await payment.inputValue(), shift(prev, -1));
    assert.ok(
      (await text(".summary")).includes(
        date(end({ start: historical, months: 1 })),
      ),
    );
    await field("fee").fill("350");
    await p.waitForTimeout(350);
    await snap("historic-renewal");
    await save();
    const done = await read(),
      r = done.ms.find((x) => x.id === initial.id);
    assert.equal(r.history[1].paid, shift(prev, -1));
    assert.equal(r.history[1].start, historical);
    assert.ok(end(r.history[1]) < now);
    const confirmations = await p.evaluate(() => window.confirmations);
    assert.equal(
      confirmations.filter((x) => x.includes("safety backup")).length,
      2,
    );
    assert.ok(confirmations.some((x) => x.includes("already due")));
    assert.deepEqual(r.history[0], initial.history[0]);
    console.log(
      "PASS existing member, part payment, backdated collection, settlement and renewal",
    );
    await key("Escape");
    await nav(6);
    await click(".exportExcel");
    await el(".excelBackup .excelLast").waitFor();
    assert.ok(fs.existsSync(excel));
    await nav(2);
    await click("header button:nth-of-type(2)");
    await p.waitForFunction(() => document.documentElement.lang === "hi");
    await p.setViewportSize({ width: 820, height: 580 });
    await key("Control+n");
    await click("[name=received][value=true]");
    await defaultDate();
    assert.ok((await text("dialog")).includes("भुगतान की तारीख"));
    await start.fill(old);
    assert.ok((await text(".summary")).includes("दिन पहले समाप्त"));
    await payment.focus();
    await payment.fill(prev);
    assert.equal(await start.inputValue(), old);
    assert.ok(
      await payment.evaluate(
        (e) =>
          e === document.activeElement &&
          e.closest("dialog").scrollWidth <=
            e.closest("dialog").clientWidth + 1,
      ),
    );
    await snap("hindi");
    assert.deepEqual(errors, []);
    console.log(
      "PASS Hindi date field at 820x580, keyboard focus, Excel export",
    );
    return { ms: done.ms, dir };
  } catch (e) {
    if (p) {
      console.log((await p.locator("body").innerText()).slice(-650));
      await p.screenshot({ path: path.join(temp, "failure.png") });
    }
    throw e;
  } finally {
    if (p && !p.isClosed()) {
      await p.evaluate(() => {
        window.confirm = () => true;
      });
      await p.keyboard.press("Escape");
    }
    await app.close();
  }
}
console.log("Isolated UI", packaged ? "packaged" : "source", temp);
run()
  .then(({ ms, dir }) => {
    assert.ok(dir.startsWith(temp + path.sep + "ag24-"));
    const reopened = require(project+"/store.cjs").open(dir);
    try {
      assert.deepEqual(reopened.view().ms, ms);
      console.log(
        "PASS all plan, payment and joining dates after closing Electron and reopening SQLite",
      );
    } finally {
      reopened.db.close();
    }
    return run(ms);
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });

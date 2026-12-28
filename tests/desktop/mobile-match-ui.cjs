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
    if(restore) {
      await nav(6);await click(".importExcel");await el(".restorePreview").waitFor();
      await click("dialog footer .primary");await el("dialog").waitFor({state:"hidden"});
      const result=await read();assert.deepEqual(result.ms,restore);
      await nav(3);
      assert.deepEqual(await all(".metric strong"),[1950,1950,1950,450].map(money));
      assert.equal(new Set(await all(".receiptCode")).size,3);
      console.log("PASS Excel restore of shared numbers, three separate receipts, 1950 collected / 450 outstanding");
      assert.deepEqual(errors,[]);return;
    }
    const num="9000000001",save=async()=>{await key("Control+s");await el(".postSave").waitFor()};
    const fill=async(name,number,fee)=>{
      await key("Control+n");await field("name").fill(name);
      await field("phone").fill(number);await field("fee").fill(String(fee));await click("[name=received][value=true]");
    }
    await fill("Fictional First",num,1000);await save();
    const first=(await read()).ms[0];
    await click("dialog .secondary button:has-text('Delete')");await el("dialog").waitFor({state:"hidden"});
    assert.equal((await read()).ms[0].state,"deleted");
    const count=async()=>p.evaluate(()=>window.confirmations.length);
    const deletedCount=await count();
    await fill("Fictional Second","+91 90000 00001",500);
    assert.match(await text("#phone-match"),/deleted member/);
    await save();assert.equal(await count(),deletedCount);
    const two=(await read()).ms;
    assert.equal(two.length,2);assert.equal(two[1].phone,num);
    assert.deepEqual(two[0],{...first,state:"deleted"});
    console.log("PASS deleted number reused without a blocking prompt, original profile and receipt unchanged");
    await key("Escape");
    await fill("Fictional Third","09000000001",900);
    await click("[name=received][value=partial]");await field("amount").fill("450");
    assert.ok((await text("#phone-match")).includes("Fictional Second ("+two[1].id+")"));
    assert.equal(await field("phone").getAttribute("aria-invalid"),"false");
    await field("phone").focus();await snap("active");
    await p.evaluate(()=>{window.confirm=(message)=>{window.confirmations.push(message);return false}});
    await key("Control+s");
    await p.waitForFunction(()=>document.activeElement.name==="phone");
    assert.equal(await count(),deletedCount+1);
    assert.deepEqual((await read()).ms,two);
    assert.equal(await field("amount").inputValue(),"450");
    await p.evaluate(()=>{window.confirm=(message)=>{window.confirmations.push(message);return true}});
    await save();const done=await read();
    assert.equal(done.ms.length,3);assert.deepEqual(done.ms.slice(0,2),two);
    assert.ok(done.ms.every(r=>r.phone===num));assert.equal(new Set(done.ms.map(r=>r.id)).size,3);
    assert.equal(done.ms[2].history[0].parts[0].amount,45000);
    console.log("PASS cancel keeps draft / no save, confirm creates separate ID for existing mobile, independent partial and full payments");
    await key("Escape");await nav(2);
    await el("input[type=search]").fill("+91 "+num);
    assert.equal(await el("tbody .identity").count(),2);
    await click("tbody .identity:has-text('Fictional Third')");
    await click(".profileActions button:has-text('WhatsApp')");
    assert.match(await text("#chatHint"),/Shared number/);assert.ok((await el("dialog textarea").inputValue()).includes("Fictional Third"));
    await key("Escape");
    await nav(6);await click(".exportExcel");await el(".excelBackup .excelLast").waitFor();assert.ok(fs.existsSync(excel));
    await nav(2);
    await click("header button:nth-of-type(3)");await el(".dark").waitFor();
    await click("header button:nth-of-type(2)");await p.waitForFunction(()=>document.documentElement.lang==="hi");
    await p.setViewportSize({width:820,height:580});
    await fill("Fictional Fourth","९००००००००१",900);
    assert.ok((await text("#phone-match")).includes("यह नंबर"));assert.ok((await text("#phone-match")).includes("AG-115"));
    await field("phone").focus();
    assert.ok(await el("dialog").evaluate(d=>d.scrollWidth<=d.clientWidth+1));
    await snap("hindi");await key("Escape");await el("dialog").waitFor({state:"hidden"});
    assert.deepEqual((await read()).ms,done.ms);
    assert.deepEqual(errors,[]);
    console.log("PASS +91 search, member-specific draft warning, Hindi digits, dark mode and 820x580. No contact");
    return {ms:done.ms,dir};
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
        "PASS all three shared contacts and individual records after closing Electron and reopening SQLite",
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

const { _electron } = require("playwright-core"),
  sharp = require("sharp"),
  fs = require("fs"),
  path = require("path");
async function review() {
  const exe = process.argv[2];
  const app = await _electron.launch({
    executablePath: exe || require("electron"),
    args: exe ? [] : ["."],
    env: { ...process.env, AG24_QA: "1", AG24_QA_DEMO: "1" },
  });
  try {
    const p = await app.firstWindow();
    p.setDefaultTimeout(4500);
    p.on("pageerror", console.error);
    const click = (s) => p.locator(s).first().click(),
      close = () => p.keyboard.press("Escape");
    const dest = "screens/" + (process.env.PASS || "final");
    fs.mkdirSync(dest, { recursive: true });
    const snap = async (n) => {
      await p.waitForTimeout(300);
      const file = dest + "/" + n + ".png";
      await p.screenshot({ path: file });
      console.log(
        n,
        await p.evaluate(() => [
          innerWidth,
          innerHeight,
          ...Array.from(
            document.querySelectorAll("main,dialog[open],article,header"),
          )
            .filter((x) => x.scrollWidth > x.clientWidth + 1)
            .map(
              (x) => x.tagName + " overflow " + (x.scrollWidth - x.clientWidth),
            ),
        ]),
      );
      await sharp(file)
        .resize(540)
        .png()
        .toFile(dest + "/" + n + "-small.png");
    };
    await p.locator(".stats").waitFor();
    await p.setViewportSize({ width: 1366, height: 768 });
    await snap("dashboard");
    await click("aside button:nth-of-type(2)");
    await snap("members");
    await click(".tools .primary");
    await snap("add");
    await close();
    await click(".identity");
    await snap("profile");
    await close();
    await click("tr:has(.memberStatus.urgent) .collectFee");
    await snap("collect");
    await close();
    await p.locator("tr.expiredRow .renewNow").first().click();
    await snap("renew");
    await close();
    await click("aside button:nth-of-type(3)");
    await snap("payments");
    await click(".transactions .receiptCode");
    await snap("receipt");
    const pdf = path.resolve(dest, "receipt.pdf");
    await app.evaluate(
      ({ dialog }, file) =>
        (dialog.showSaveDialog = async () => ({ filePath: file })),
      pdf,
    );
    await click("footer button");
    await p.waitForTimeout(700);
    if (!fs.existsSync(pdf)) throw Error("pdf");
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await getDocument({
      data: new Uint8Array(fs.readFileSync(pdf)),
    }).promise;
    const content = (await (await doc.getPage(1)).getTextContent()).items
      .map((i) => i.str)
      .join(" ");
    if (
      doc.numPages !== 1 ||
      !content.includes("Amount received") ||
      !content.includes("Next renewal")
    )
      throw Error("PDF content");
    await close();
    await click("aside button:nth-of-type(6)");
    await snap("settings");
    await click("aside button:nth-of-type(2)");
    await click("header button:nth-of-type(3)");
    await snap("dark");
    await click("header button:nth-of-type(2)");
    await snap("hindi");
    for (const width of [760, 910, 1093, 1920]) {
      await p.setViewportSize({ width, height: width === 1920 ? 1080 : 600 });
      await snap("width" + width);
    }
  } finally {
    await app.close();
  }
}
review().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

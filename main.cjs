const {
    app,
    ipcMain,
    powerMonitor,
    BrowserWindow,
    dialog,
    nativeImage,
    session,
  } = require("electron"),
  fs = require("fs"),
  path = require("path"),
  { today } = require("./dates.cjs");
if (process.env.AG24_QA === "1")
  app.setPath(
    "userData",
    fs.mkdtempSync(path.join(app.getPath("temp"), "ag24-")),
  );
if (!app.requestSingleInstanceLock()) app.quit();
else
  app
    .whenReady()
    .then(() => {
      const dir = app.getPath("userData"),
        bounds = path.join(dir, "bounds.json");
      let size = { width: 1366, height: 820 };
      try {
        size = JSON.parse(fs.readFileSync(bounds, "utf8"));
      } catch {}
      const createStore = () => {
        const openRegister = () =>
          require("./store.cjs").open(
            dir,
            (url) => !nativeImage.createFromDataURL(url).isEmpty(),
            true,
          );
        const register = openRegister();
        // Skip cleanup on any uncertainty (including an unavailable backup drive).
        try {
          if (!require("./client-cleanup.cjs").clean(register)) return register;
        } catch {
          console.warn("Sample cleanup skipped. Existing register retained.");
          return register;
        }
        register.db.close();
        return openRegister();
      };
      const store = createStore();
      const w = new BrowserWindow({
        ...size,
        minWidth: 760,
        minHeight: 510,
        icon: path.join(__dirname, "icon.png"),
        autoHideMenuBar: true,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          preload: path.join(__dirname, "preload.cjs"),
        },
      });
      const onResume = () => {
        if (!w.webContents.isDestroyed()) w.webContents.send("ag24-resume");
      };
      powerMonitor.on("resume", onResume);
      w.once("closed", () => powerMonitor.off("resume", onResume));
      w.removeMenu();
      w.on("close", () =>
        fs.writeFileSync(bounds, JSON.stringify(w.getNormalBounds())),
      );
      w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      w.webContents.on("will-navigate", (e) => e.preventDefault());
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ["http://*/*", "https://*/*"] },
        (_, cb) => cb({ cancel: true }),
      );
      let pending,
        warning = false,
        busy = false;
      const { service, fileName } = require("./excel-service.cjs");
      const excel = service(dir, store, (value) => {
        if (!w.webContents.isDestroyed())
          w.webContents.send("excel-status", value);
      });
      const view = () => ({
        ...store.view(),
        excel: excel.status(),
      });
      const cancelPreview = () => {
        pending?.excel?.dispose();
        pending = null;
      };
      function daily() {
        const v = store.view();
        if (v.s.auto && v.last !== today())
          try {
            store.backup();
            warning = false;
          } catch {
            warning = true;
          }
      }
      daily();
      const dailyTimer = setInterval(daily, 60000);
      app.once("will-quit", () => {
        clearInterval(dailyTimer);
        cancelPreview();
        excel.dispose();
        store.db.close();
      });
      ipcMain.handle("gym", async (e, a, x, rev) => {
        if (e.senderFrame !== w.webContents.mainFrame) return { error: true };
        if (a === "photo")
          return typeof x === "string" && /^AG-\d{3,9}$/.test(x)
            ? store.fetchPhoto(x)
            : "";
        if (busy) return { error: true };
        busy = true;
        try {
          let summary, removalBackup;
          if (a === "openWhatsApp") {
            const url = require("./whatsapp.cjs").chatLink(
              store.view(),
              x,
              rev,
              today(),
            );
            await require("electron").shell.openExternal(url);
            return { opened: true };
          }
          if (a === "copyDraft") {
            if (typeof x !== "string" || !x.trim() || x.length > 3000)
              throw Error();
            require("electron").clipboard.writeText(x);
            return { copied: true };
          }
          if (
            ["pdf", "print"].includes(a) &&
            (!["A4", "A5"].includes(x?.size) ||
              !/^(R-[A-F0-9]{10}|Report-\d{4}-\d{2})$/.test(x?.number))
          )
            throw Error("Invalid receipt");
          if (a === "cancelRestore") {
            cancelPreview();
            return { cancel: true };
          }
          if (a.startsWith("excel")) {
            if (rev !== store.view().rev) throw Error("stale");
            const state = excel.status();
            const filters = [
              { name: "AG24 Excel Backup", extensions: ["xlsx"] },
            ];
            if (a === "excelOpen") {
              const folder = state.last
                ? path.dirname(state.last.file)
                : state.folder;
              if (!state.last) fs.mkdirSync(folder, { recursive: true });
              if (
                !fs.statSync(folder).isDirectory() ||
                (await require("electron").shell.openPath(folder))
              )
                throw Error("folder");
              return { excelDone: true };
            }
            if (state.running) throw Error("busy");
            if (a === "excelExport") {
              if (state.folder === path.join(dir, "Excel Backups"))
                fs.mkdirSync(state.folder, { recursive: true });
              const r = await dialog.showSaveDialog(w, {
                defaultPath: path.join(state.folder, fileName()),
                filters,
              });
              if (r.canceled) return { cancel: true };
              await excel.backup(r.filePath);
              return { excelDone: true };
            }
            if (a === "excelAuto") {
              if (typeof x !== "boolean") throw Error();
              excel.configure({ auto: x });
              return { excelDone: true };
            }
            if (a !== "excelFolder" && a !== "excelImport") throw Error();
            cancelPreview();
            const folder = a === "excelFolder";
            const r = await dialog.showOpenDialog(
              w,
              folder
                ? {
                    defaultPath: state.folder,
                    properties: ["openDirectory", "createDirectory"],
                  }
                : {
                    defaultPath: state.last
                      ? path.dirname(state.last.file)
                      : state.folder,
                    properties: ["openFile"],
                    filters,
                  },
            );
            if (r.canceled) return { cancel: true };
            if (folder) {
              excel.configure({ folder: r.filePaths[0] });
              return { excelDone: true };
            }
            const staged = await excel.preview(r.filePaths[0]);
            pending = { excel: staged, rev, token: crypto.randomUUID() };
            return { summary: { ...staged.summary, token: pending.token } };
          } else if (a === "folder" || a === "choose" || a === "reviewLast") {
            cancelPreview();
            const { folder, lastFile } = store.view();
            if (
              a === "reviewLast" &&
              (!lastFile ||
                path.dirname(path.resolve(lastFile)) !== path.resolve(folder) ||
                !/^AG24-.*\.sqlite$/.test(path.basename(lastFile)))
            )
              throw Error("No local backup");
            const r =
              a === "reviewLast"
                ? { filePaths: [lastFile] }
                : await dialog.showOpenDialog(
                    w,
                    a === "folder"
                      ? {
                          defaultPath: folder,
                          properties: ["openDirectory", "createDirectory"],
                        }
                      : {
                          defaultPath: folder,
                          properties: ["openFile"],
                          filters: [
                            {
                              name: "AG24",
                              extensions: ["sqlite", "json"],
                            },
                          ],
                        },
                  );
            if (r.canceled) return { cancel: true };
            if (a === "folder") {
              store.folder(r.filePaths[0]);
              warning = false;
            } else {
              const file = r.filePaths[0],
                selected = store.stage(file);
              pending = { selected, rev, token: crypto.randomUUID() };
              summary = {
                token: pending.token,
                imported: !!selected.imported,
                file,
                backupDay: path
                  .basename(file)
                  .match(/^AG24-(\d{4}-\d{2}-\d{2})-/)?.[1],
                modified: fs.statSync(file).mtime.toISOString(),
                current: store.describe(),
                selected: store.describe(selected),
              };
            }
          } else if (a === "backup") {
            store.backup();
            warning = false;
          } else if (a === "restore") {
            if (
              !pending ||
              !Number.isInteger(rev) ||
              pending.rev !== rev ||
              x.token !== pending.token
            )
              throw Error();
            if (pending.excel) pending.excel.confirm(rev);
            else store.change(a, pending.selected, rev);
            cancelPreview();
          } else if (a === "removePayment") {
            if (!Number.isInteger(rev)) throw Error();
            const { name, state, hi, row, after } = store.paymentTarget(x, rev);
            const t = (en, hindi) => (hi ? hindi : en);
            const money = (n) =>
              "₹" +
              (n / 100).toLocaleString("en-IN", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              });
            const code =
              "R-" + row.receipt.replaceAll("-", "").slice(0, 10).toUpperCase();
            const result = await dialog.showMessageBox(w, {
              type: "warning",
              title: t("Remove payment", "भुगतान हटाएँ"),
              message: t("Remove only this payment?", "सिर्फ यह भुगतान हटाएँ?"),
              detail: [
                name +
                  " · " +
                  x.id +
                  (state === "deleted"
                    ? t(" · Deleted", " · हटाया गया")
                    : state === "archive"
                      ? t(" · Archived", " · संग्रह")
                      : ""),
                code +
                  " · " +
                  row.paid +
                  " · " +
                  row.method +
                  " · " +
                  money(row.amount),
                t("Plan starting ", "प्लान की शुरुआत ") +
                  row.start +
                  " · " +
                  t("Balance after removal ", "हटाने के बाद बाकी ") +
                  money(after),
                "",
                t(
                  "This entry will leave payment history and reports. The membership and other receipts stay unchanged. No refund is issued.",
                  "यह भुगतान रिकॉर्ड और रिपोर्ट से हटेगा। सदस्यता और बाकी रसीदें नहीं बदलेंगी। पैसे वापस नहीं भेजे जाएँगे।",
                ),
                state === "live"
                  ? ""
                  : t(
                      "This member stays inactive. Any balance counts only after restoring the member.",
                      "सदस्य निष्क्रिय रहेगा। बाकी राशि सदस्य को वापस लाने पर ही कुल में जुड़ेगी।",
                    ),
                t(
                  "A verified backup is required before removal. Use Backup & Restore to recover the whole register.",
                  "हटाने से पहले बैकअप बनाकर जाँचा जाएगा। पूरा रजिस्टर वापस लाने के लिए बैकअप और रिस्टोर खोलें।",
                ),
              ].join("\n"),
              buttons: [
                t("Cancel", "रद्द करें"),
                t("Remove payment", "भुगतान हटाएँ"),
              ],
              defaultId: 0,
              cancelId: 0,
              noLink: true,
            });
            if (result.response !== 1) return { cancel: true };
            removalBackup = store.change(a, x, rev);
            cancelPreview();
          } else if (a === "print") {
            const result = await new Promise((resolve) =>
              w.webContents.print(
                {
                  pageSize: x.size,
                  printBackground: false,
                  margins: { marginType: "none" },
                },
                (ok, reason) =>
                  resolve(
                    ok ? "ok" : /cancel/i.test(reason) ? "cancel" : "failed",
                  ),
              ),
            );
            if (result === "cancel") return { cancel: true };
            if (result !== "ok") return { error: true };
          } else if (a === "pdf" || a === "csv") {
            const r = await dialog.showSaveDialog(w, {
              defaultPath:
                a === "pdf"
                  ? x.number + "-" + x.size + ".pdf"
                  : x?.report && /^\d{4}-\d{2}$/.test(x.report)
                    ? "Report-" + x.report + ".csv"
                    : "AG24-" + today() + "." + a,
              filters: [{ name: "AG24", extensions: [a] }],
            });
            if (r.canceled) return { cancel: true };
            if (!r.filePath.toLowerCase().endsWith("." + a)) throw Error();
            const quote = (s) => {
              if (typeof s !== "string") throw Error();
              return (
                '"' +
                (/^\s*[=+@-]/.test(s) ? "'" : "") +
                s.replaceAll('"', '""') +
                '"'
              );
            };
            fs.writeFileSync(
              r.filePath,
              a === "pdf"
                ? await w.webContents.printToPDF({
                    pageSize: x.size,
                    preferCSSPageSize: false,
                    printBackground: false,
                    margins: { top: 0, left: 0, right: 0, bottom: 0 },
                  })
                : "\ufeff" +
                    (x.rows || x)
                      .map((row) => row.map(quote).join(","))
                      .join("\r\n"),
            );
          } else if (a !== "read") {
            if (!Number.isInteger(rev)) throw Error();
            store.change(a, x, rev);
          }
          if (
            [
              "add",
              "edit",
              "collect",
              "renew",
              "archive",
              "deleted",
              "live",
              "removePayment",
              "restore",
              "settings",
              "undo",
            ].includes(a)
          )
            excel.changed();
          return {
            ...view(),
            summary,
            removalBackup,
            warning,
          };
        } catch (err) {
          return {
            error: true,
            reason: [
              "version",
              "workspace",
              "size",
              "exists",
              "busy",
              "image",
            ].includes(err.message)
              ? err.message
              : "failed",
            duplicate: err.message.includes("members.phone"),
          };
        } finally {
          busy = false;
        }
      });
      w.loadFile("dist/index.html");
    })
    .catch((err) => {
      dialog.showErrorBox(
        "AG24 Fitness",
        "Unable to open register / रजिस्टर नहीं खुला\n" + err.message,
      );
      app.quit();
    });
app.on("window-all-closed", () => app.quit());

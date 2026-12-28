const fs = require("node:fs"),
  path = require("node:path"),
  { Worker } = require("node:worker_threads");
const { today } = require("./dates.cjs"),
  { check, counts, snapshot } = require("./excel-db.cjs");
function fileName(at = new Date()) {
  const ist = new Date(at.getTime() + 19800000).toISOString();
  return (
    "AG24_Full_Backup_" +
    ist.slice(0, 10) +
    "_" +
    ist.slice(11, 19).replaceAll(":", "-") +
    ".xlsx"
  );
}
function background(data) {
  return new Promise((resolve, reject) => {
    const w = new Worker(
      "require(" + JSON.stringify(require.resolve("./excel-worker.cjs")) + ")",
      { eval: true, workerData: data },
    );
    w.once("message", (m) =>
      m.error ? reject(Error(m.error)) : resolve(m.result),
    );
    w.once("error", reject);
    w.once("exit", () => reject(Error("worker stopped")));
  });
}
// Keep at most one verified generation per day. Only entries in our local
// inventory are eligible for removal. Never glob a user's backup folder.
function retention(rows) {
  const keep = [],
    obsolete = [],
    days = new Set();
  for (const item of rows) {
    if (days.has(item.day) || days.size >= 7) obsolete.push(item);
    else {
      keep.push(item);
      days.add(item.day);
    }
  }
  return { keep, obsolete };
}
function service(dir, store, notify = () => {}, delay = 12000) {
  const source = path.join(dir, "fitness.sqlite"),
    prefs = path.join(dir, "excel.json");
  let opt = {
    auto: false,
    folder: path.join(dir, "Excel Backups"),
    versions: [],
  };
  let warning = false,
    running = false,
    dirty = false,
    timer,
    reviewing = false,
    disposed = false;
  try {
    if (fs.existsSync(prefs)) opt = JSON.parse(fs.readFileSync(prefs, "utf8"));
    check(
      Array.isArray(opt.versions) &&
        path.isAbsolute(opt.folder) &&
        typeof opt.auto === "boolean",
    );
  } catch {
    warning = true;
    opt = {
      auto: false,
      folder: path.join(dir, "Excel Backups"),
      versions: [],
    };
  }
  function save(changes) {
    const next = { ...opt, ...changes };
    fs.writeFileSync(prefs + ".tmp", JSON.stringify(next), { flush: true });
    fs.renameSync(prefs + ".tmp", prefs);
    opt = next;
  }
  const status = () => ({
    folder: opt.folder,
    auto: opt.auto,
    last: opt.last,
    warning,
    running,
    recovery: opt.recovery,
  });
  const send = () => {
    if (!disposed) notify(status());
  };
  function changed() {
    if (!opt.auto || disposed) return;
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void daily();
    }, delay);
    timer.unref();
  }
  async function backup(file, automatic = false) {
    check(!running && !disposed);
    running = true;
    send();
    try {
      const result = await background({
        task: "export",
        source,
        file,
        create: automatic,
      });
      if (automatic) {
        const row = {
          ...result,
          day: new Date(Date.parse(result.at) + 19800000)
            .toISOString()
            .slice(0, 10),
        };
        const { keep, obsolete } = retention([row, ...opt.versions]);
        save({ last: result, versions: [...keep, ...obsolete], day: row.day });
        if (obsolete.length) {
          const failed = await background({
            task: "prune",
            autoDir: path.dirname(file),
            obsolete,
          });
          save({ versions: [...keep, ...failed] });
          check(!failed.length);
        }
        warning = false;
      } else save({ last: result });
      return result;
    } catch (e) {
      if (automatic) {
        warning = true;
        dirty = true;
      }
      throw e;
    } finally {
      running = false;
      send();
    }
  }
  async function daily() {
    if (
      disposed ||
      reviewing ||
      timer ||
      running ||
      !opt.auto ||
      (!dirty && opt.day === today())
    )
      return;
    dirty = false;
    try {
      const folder = path.join(opt.folder, "AG24 Automatic");
      await backup(path.join(folder, fileName()), true);
    } catch {
      warning = true;
      send();
    }
  }
  function configure(changes) {
    check(!running);
    if (changes.folder) check(path.isAbsolute(changes.folder));
    save({
      ...changes,
      day: "",
      ...(changes.folder && changes.folder !== opt.folder
        ? { versions: [] }
        : {}),
    });
    clearTimeout(timer);
    timer = null;
    dirty = false;
    warning = false;
    send();
    if (opt.auto) void daily();
  }
  async function preview(file) {
    check(
      !running && !reviewing && path.extname(file).toLowerCase() === ".xlsx",
    );
    const work = fs.mkdtempSync(path.join(dir, "excel-stage-"));
    reviewing = true;
    const dispose = () => {
      reviewing = false;
      try {
        fs.rmSync(work, { recursive: true, force: true, maxRetries: 2 });
      } catch {}
    };
    try {
      const data = await background({ task: "preview", file, dir: work });
      const current = counts(snapshot(store.db));
      return {
        summary: {
          ...data,
          current,
          file,
          excel: true,
          modified: fs.statSync(file).mtime.toISOString(),
        },
        dispose,
        confirm(rev) {
          check(!running);
          const recovery = store.restoreExcel(
            path.join(work, "fitness.sqlite"),
            data.expected,
            rev,
          );
          // Never retire an automatic file selected as the restore source.
          try {
            save({
              recovery,
              versions: opt.versions.filter(
                (x) =>
                  path.resolve(x.file).toLowerCase() !==
                  path.resolve(file).toLowerCase(),
              ),
            });
          } catch {
            warning = true;
          }
          changed();
          send();
          return recovery;
        },
      };
    } catch (e) {
      dispose();
      throw e;
    }
  }
  if (opt.auto) {
    try {
      dirty =
        !opt.versions.length ||
        fs.statSync(source).mtimeMs >= Date.parse(opt.versions[0].at);
    } catch {
      dirty = true;
    }
    void daily();
  }
  const interval = setInterval(daily, 60000);
  interval.unref();
  return {
    status,
    backup,
    configure,
    changed,
    daily,
    preview,
    dispose() {
      disposed = true;
      clearTimeout(timer);
      clearInterval(interval);
    },
  };
}
module.exports = { service, retention, background, fileName };

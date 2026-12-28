const fs = require("node:fs"),
  path = require("node:path"),
  { randomUUID } = require("node:crypto");
const { workerData, parentPort, isMainThread } = require("node:worker_threads");
const {
  check,
  load,
  validate,
  stage,
  counts,
  sha,
  digest,
} = require("./excel-db.cjs");
const { encode, decode } = require("./excel-workbook.cjs");
const { limit } = require("./excel-zip.cjs");
function read(file) {
  const fd = fs.openSync(file, "r");
  try {
    const stat = fs.fstatSync(fd);
    check(stat.isFile() && stat.size <= limit, "size");
    const buf = Buffer.alloc(stat.size);
    let n = 0;
    while (n < buf.length) {
      const got = fs.readSync(fd, buf, n, buf.length - n, n);
      check(got > 0);
      n += got;
    }
    return buf;
  } finally {
    fs.closeSync(fd);
  }
}
function writeVerified(file, bytes, book, meta) {
  check(path.extname(file).toLowerCase() === ".xlsx");
  if (fs.existsSync(file)) throw Error("exists");
  const temp = path.join(path.dirname(file), ".ag24-" + randomUUID() + ".tmp");
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    try {
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    const saved = read(temp),
      again = decode(saved);
    check(saved.equals(bytes) && digest(again) === digest({ b: book, meta }));
    // Exclusive publication on NTFS. A reserved name also works on FAT/exFAT.
    try {
      fs.linkSync(temp, file);
    } catch (e) {
      if (e.code === "EEXIST") throw Error("exists");
      fs.closeSync(fs.openSync(file, "wx", 0o600));
      try {
        fs.renameSync(temp, file);
      } catch (err) {
        if (fs.statSync(file).size === 0) fs.unlinkSync(file);
        throw err;
      }
    }
    return sha(saved);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}
function execute(x) {
  if (x.task === "preview") {
    const input = read(x.file),
      { b, meta } = decode(input);
    return {
      meta,
      selected: counts(b),
      gym: b.s.gym,
      schema: b.schema,
      expected: stage(x.dir, b),
    };
  }
  if (x.task === "prune") {
    const remaining = [];
    for (const row of x.obsolete) {
      const file = path.resolve(row.file);
      try {
        if (
          !/^AG24_Full_Backup_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d\.xlsx$/.test(
            path.basename(file),
          ) ||
          path.dirname(file) !== x.autoDir
        )
          continue;
        if (fs.lstatSync(file).isFile() && sha(read(file)) === row.hash)
          fs.unlinkSync(file);
      } catch (e) {
        if (e.code !== "ENOENT") remaining.push(row);
      }
    }
    return remaining;
  }
  if (x.task === "export") {
    if (x.create) fs.mkdirSync(path.dirname(x.file), { recursive: true });
    const b = validate(load(x.source));
    const meta = {
      format: 1,
      created: x.started || new Date().toISOString(),
      app: require("./package.json").version,
      id: randomUUID(),
    };
    const bytes = encode(b, meta);
    const hash = writeVerified(x.file, bytes, b, meta);
    return { file: x.file, at: meta.created, records: counts(b).records, hash };
  }
  throw Error("invalid");
}
// Copy in short SQLite online-backup steps. No long read lock during
// validation, serialization, compression, or writes to removable storage.
async function runJob(x) {
  if (x.task !== "export") return execute(x);
  const { DatabaseSync, backup } = require("node:sqlite");
  const dir = fs.mkdtempSync(path.join(path.dirname(x.source), "excel-copy-"));
  try {
    const file = path.join(dir, "snapshot.sqlite");
    const source = new DatabaseSync(x.source, { readOnly: true });
    const started = new Date().toISOString();
    try {
      source.exec("pragma busy_timeout=4000");
      await backup(source, file, { rate: 64 });
    } finally {
      source.close();
    }
    return execute({ ...x, source: file, started });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
if (!isMainThread)
  runJob(workerData).then(
    (result) => parentPort.postMessage({ result }),
    (e) => parentPort.postMessage({ error: e.message || "failed" }),
  );
module.exports = { execute };

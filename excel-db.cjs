// Data-only transfer. Never import SQL, database files or file paths from XLSX.
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs"),
  path = require("node:path"),
  { createHash } = require("node:crypto");
const { isDeepStrictEqual: equal } = require("node:util");
const { transactions, memberBalance } = require("./billing.cjs");
const check = (yes, reason = "invalid") => {
  if (!yes) throw Error(reason);
};
const sha = (value) => createHash("sha256").update(value).digest("hex");
const digest = (value) => sha(JSON.stringify(value));
const columns = {
  members: "id phone profile",
  memberships: "member pos receipt data",
  settings: "id data seq",
  photos: "member data",
  audit_log: "at action member",
};
function snapshot(db) {
  const all = (q) => db.prepare(q).all();
  const schema = all("pragma user_version")[0].user_version;
  check([2, 3, 4, 5, 6].includes(schema), "version");
  check(all("pragma application_id")[0].application_id === 0, "workspace");
  check(
    all("pragma integrity_check")[0].integrity_check === "ok" &&
      !all("pragma foreign_key_check").length,
  );
  check(
    equal(
      all(
        "select name from sqlite_master where type='table' and name not like 'sqlite_%'",
      )
        .map((x) => x.name)
        .sort(),
      Object.keys(columns).sort(),
    ),
    "version",
  );
  for (const [table, names] of Object.entries(columns))
    check(
      all("pragma table_info(" + table + ")")
        .map((x) => x.name)
        .join(" ") === names,
      "version",
    );
  const settings = all("select * from settings");
  check(settings.length === 1 && settings[0].id === 1);
  const { seq, data } = settings[0],
    s = JSON.parse(data);
  const ms = all("select * from members order by rowid").map(
    ({ id, phone, profile }) => {
      const m = JSON.parse(profile);
      check(
        m.id === id &&
          phone === (m.phone.length === 10 ? m.phone : null) &&
          m.photo === "" &&
          !Object.hasOwn(m, "history"),
      );
      return { ...m, history: [] };
    },
  );
  const index = new Map(ms.map((m) => [m.id, m]));
  for (const row of all("select * from memberships order by member,pos")) {
    const m = index.get(row.member),
      h = JSON.parse(row.data);
    check(
      m && row.pos === m.history.length && row.receipt === (h.receipt ?? null),
    );
    m.history.push(h);
  }
  for (const row of all("select * from photos")) {
    const m = index.get(row.member);
    check(m && row.data);
    m.photo = row.data;
  }
  const audit = all(
    "select rowid,at,action,member from audit_log order by rowid",
  ).map((r) => [r.rowid, r.at, r.action, r.member]);
  // Workbook v1 includes this fixed discriminator in the snapshot checksum.
  // Retain its position so existing production backups validate byte for byte.
  return { schema, demo: false, seq, s, ms, audit };
}
function load(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec("pragma trusted_schema=off;pragma busy_timeout=4000;begin");
    return snapshot(db);
  } finally {
    db.close();
  }
}
function validate(book) {
  const { checkExcelFields } = require("./store.cjs");
  const { schema, seq, s, ms, audit } = book;
  check(
    equal(Object.keys(book), ["schema", "demo", "seq", "s", "ms", "audit"]),
    "version",
  );
  check([2, 3, 4, 5, 6].includes(schema), "version");
  check(book.demo === false, "workspace");
  check(Number.isSafeInteger(seq) && seq >= 101 && seq <= 1000000000);
  check(Array.isArray(ms) && Array.isArray(audit));
  checkExcelFields(s, ms);
  const ids = new Set(),
    phones = new Set(),
    receipts = new Set();
  for (const m of ms) {
    check(!ids.has(m.id) && Number(m.id.slice(3)) < seq);
    ids.add(m.id);
    if (schema < 6 && m.phone.length === 10) {
      check(!phones.has(m.phone));
      phones.add(m.phone);
    }
    for (const h of m.history) {
      check(!h.reopened || schema >= 5);
      for (const row of transactions(h)) {
        const id = row.receipt.replaceAll("-", "").slice(0, 10).toUpperCase();
        check(!receipts.has(id));
        receipts.add(id);
      }
    }
  }
  let prev = 0;
  for (const r of audit) {
    check(Array.isArray(r) && r.length === 4);
    const [id, at, action, member] = r;
    check(Number.isSafeInteger(id) && id > prev);
    prev = id;
    check(
      typeof at === "string" &&
        /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(at) &&
        new Date(at.replace(" ", "T") + "Z").toISOString().slice(0, 19) ===
          at.replace(" ", "T"),
    );
    // Historical actions can reference members subsequently removed or replaced.
    check(
      typeof action === "string" &&
        /^[a-zA-Z]{1,40}$/.test(action) &&
        (member === null ||
          (typeof member === "string" && /^AG-\d{3,9}$/.test(member))),
    );
  }
  return book;
}
function replaceRows(db, b) {
  // Called inside a single SQLite write transaction. Photos live in the same DB.
  check([2, 3, 4, 5, 6].includes(b.schema));
  db.exec(
    "delete from photos;delete from memberships;delete from members;delete from audit_log",
  );
  require("./store.cjs").configureMemberPhones(db, b.schema >= 6);
  db.exec("pragma user_version=" + b.schema);
  db.prepare("update settings set data=?,seq=? where id=1").run(
    JSON.stringify(b.s),
    b.seq,
  );
  const member = db.prepare(
      "insert into members(id,phone,profile) values(?,?,?)",
    ),
    plan = db.prepare(
      "insert into memberships(member,pos,receipt,data) values(?,?,?,?)",
    ),
    photo = db.prepare("insert into photos(member,data) values(?,?)"),
    event = db.prepare(
      "insert into audit_log(rowid,at,action,member) values(?,?,?,?)",
    );
  for (const m of b.ms) {
    member.run(
      m.id,
      m.phone.length === 10 ? m.phone : null,
      JSON.stringify({ ...m, photo: "", history: undefined }),
    );
    m.history.forEach((h, i) =>
      plan.run(m.id, i, h.receipt ?? null, JSON.stringify(h)),
    );
    if (m.photo) photo.run(m.id, m.photo);
  }
  for (const row of b.audit) event.run(...row);
  check(digest(snapshot(db)) === digest(b));
}
function assets(b) {
  const list = [];
  function add(key, data) {
    if (!data) return;
    const base = data.slice("data:image/jpeg;base64,".length),
      bytes = Buffer.from(base, "base64");
    check(
      bytes.toString("base64") === base &&
        bytes[0] === 255 &&
        bytes[1] === 216 &&
        bytes[2] === 255 &&
        bytes.at(-2) === 255 &&
        bytes.at(-1) === 217,
      "image",
    );
    list.push({ key, base, size: bytes.length, hash: sha(bytes) });
  }
  add("logo", b.s.logo);
  add("signature", b.s.signature);
  for (const m of b.ms) add(m.id, m.photo);
  return list;
}
function stage(dir, b) {
  const images = path.join(dir, "images");
  fs.mkdirSync(images);
  for (const a of assets(b)) {
    const file = path.join(images, a.key + ".jpg");
    fs.writeFileSync(file, Buffer.from(a.base, "base64"), { flag: "wx" });
    check(sha(fs.readFileSync(file)) === a.hash, "image");
  }
  const store = require("./store.cjs").open(dir, undefined, true);
  try {
    store.db.exec("begin immediate");
    replaceRows(store.db, b);
    store.db.exec("commit");
  } finally {
    store.db.close();
  }
  const staged = load(path.join(dir, "fitness.sqlite"));
  check(digest(staged) === digest(b));
  return digest(staged);
}
function counts(b) {
  let payments = 0,
    amount = 0,
    outstanding = 0,
    memberships = 0,
    inactive = 0,
    hidden = 0,
    lastPaid = "";
  for (const m of b.ms) {
    if (m.state !== "live") inactive++;
    if (m.sample) hidden++;
    else if (m.state === "live") outstanding += memberBalance(m);
    memberships += m.history.length;
    for (const p of m.history)
      for (const r of transactions(p)) {
        payments++;
        amount += r.amount;
        if (r.paid > lastPaid) lastPaid = r.paid;
      }
  }
  const members = b.ms.length,
    attachments = assets(b).length,
    events = b.audit.length;
  const records =
    members + memberships + b.ms.filter((m) => m.photo).length + events + 1;
  return {
    members,
    memberships,
    payments,
    receipts: payments,
    inactive,
    hidden,
    amount,
    outstanding,
    lastPaid,
    attachments,
    events,
    records,
  };
}
module.exports = {
  check,
  sha,
  digest,
  snapshot,
  load,
  validate,
  replaceRows,
  assets,
  stage,
  counts,
};

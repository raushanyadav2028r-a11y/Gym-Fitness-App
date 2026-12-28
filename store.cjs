const { DatabaseSync } = require("node:sqlite"),
  { z } = require("zod"),
  { today, end } = require("./dates.cjs"),
  fs = require("fs"),
  path = require("path");
const {
  balance,
  transactions,
  installments,
  validMobile,
  memberBalance,
  withoutPayment,
} = require("./billing.cjs");
const day = z.iso.date().refine((d) => d >= "2000-01-01" && d < "2100"),
  past = day.refine((d) => d <= today()),
  paymentDay = z.iso.date().refine((d) => d >= "0001-01-01" && d <= today()),
  createdAt = z.iso.datetime().optional(),
  str = z.string().max(1000),
  money = z.int().min(0).max(999999999),
  photo = z
    .string()
    .max(800000)
    .regex(/^(data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*)?$/);
const info = z.object({
  name: str.trim().min(1).max(100),
  phone: z.string().regex(/^(\d{10}|\d{4})?$/),
  joined: past,
  photo,
  address: str.default(""),
  notes: str.default(""),
});
const plan = z.object({
  start: z.iso.date().refine((d) => d >= "0001-01-01" && d < "2100"),
  months: z.int().min(1).max(120),
  anchor: z.int().min(1).max(31),
  fee: money,
  discount: money.optional(),
  paid: z.union([paymentDay, z.literal("")]),
  method: z.enum(["Cash", "UPI", "Bank", "Other"]),
});
const member = info.extend({
  id: z.string().regex(/^AG-\d{3,9}$/),
  sample: z.boolean(),
  state: z.enum(["live", "archive", "deleted"]).default("live"),
  history: z
    .array(
      plan.extend({
        reopened: z.literal(true).optional(),
        parts: z
          .array(
            plan.pick({ paid: true, method: true }).extend({
              paid: paymentDay,
              createdAt,
              amount: money.positive(),
              issuedBalance: money.optional(),
              receipt: z.string().uuid(),
            }),
          )
          .optional(),
        receipt: z.string().uuid().optional(),
        createdAt,
      }),
    )
    .min(1),
});
const settings = z
  .object({
    gym: str.trim().min(1),
    owner: str,
    mobile: str,
    address: str,
    logo: photo,
    signature: photo.optional(),
    terms: z.string().max(450).optional(),
    signer: str.max(80).optional(),
    fees: z.record(z.string().regex(/^([1-9]\d?|1[01]\d|120)$/), money),
    hi: z.boolean(),
    theme: z.enum(["light", "dark", "system"]),
    auto: z.boolean(),
    receipts: z.boolean(),
  })
  .refine((s) => [1, 3, 6, 12].every((k) => k in s.fees));
const defaults = {
  gym: "AG24 FITNESS GYM",
  owner: "",
  mobile: "",
  address: "Bodh Gaya, Bihar",
  logo: "",
  fees: { 1: 90000, 3: 240000, 6: 450000, 12: 800000 },
  hi: false,
  theme: "light",
  auto: true,
  receipts: true,
};
function check(ok) {
  if (!ok) throw Error("invalid");
}
function validate(m) {
  let prev;
  for (const p of m.history) {
    check(
      end(p) < "2100" &&
        (!prev || ((!balance(prev) || prev.reopened) && p.start >= end(prev))),
    );
    check(
      p.paid
        ? p.receipt
        : !p.receipt && !p.createdAt && (p.start <= today() || p.reopened),
    );
    if (p.parts?.length) {
      check(installments(p) < p.fee);
      for (const part of p.parts)
        if (part.issuedBalance !== undefined)
          check(p.reopened && part.issuedBalance + part.amount <= p.fee);
    }
    check(p.fee + (p.discount || 0) <= 999999999);
    prev = p;
  }
  check(m.sample || m.phone.length !== 4);
  return m;
}
function legacy(data) {
  check(
    data.format === "AG24-local-v2" &&
      data.register.v === 2 &&
      Array.isArray(data.register.members),
  );
  return data.register.members.map((m) =>
    validate(
      member.parse({
        ...m,
        state: "live",
        history: m.history.map((p) => {
          check(
            Number.isFinite(p.fee) &&
              Math.abs(p.fee * 100 - Math.round(p.fee * 100)) < 0.00001,
          );
          return {
            ...p,
            parts: undefined,
            discount: undefined,
            fee: Math.round(p.fee * 100),
            method: "Other",
            receipt: p.paid ? crypto.randomUUID() : undefined,
          };
        }),
      }),
    ),
  );
}
// SQLite cannot drop an inline UNIQUE constraint. Rebuild only the parent
// table, keeping its row order, member IDs and profile bytes intact. Run in
// the first shared-number transaction, or with empty tables during restore.
function configureMemberPhones(db, shared) {
  if (db.prepare("pragma user_version").get().user_version >= 6 === shared)
    return;
  check(
    !db.prepare("pragma foreign_keys").get().foreign_keys ||
      !db.prepare("select 1 from members limit 1").get(),
  );
  db.exec(`
    CREATE TABLE members_next(id TEXT PRIMARY KEY,phone TEXT ${shared ? "" : "UNIQUE"},profile TEXT NOT NULL);
    INSERT INTO members_next(rowid,id,phone,profile) SELECT rowid,id,phone,profile FROM members;
    DROP TABLE members;
    ALTER TABLE members_next RENAME TO members;
  `);
  if (shared)
    db.exec(
      "CREATE INDEX member_phone ON members(phone); PRAGMA user_version=6",
    );
}
function open(dir, decode = () => true, lazy = false) {
  // Reject calls from obsolete alternate-register clients before touching a file.
  check(
    arguments.length <= 3 ||
      (arguments.length === 4 && arguments[3] === "live"),
  );
  const checkWorkspace = (d) =>
    check(d.prepare("pragma application_id").get().application_id === 0);
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "fitness.sqlite"));
  // Wait briefly for a page-level read during the background SQLite copy.
  db.exec("PRAGMA busy_timeout=1000");
  const get = (sql, ...a) => db.prepare(sql).get(...a),
    run = (sql, ...a) => db.prepare(sql).run(...a);
  function withSharedPhones(fn) {
    // SQLite requires foreign keys off before BEGIN for a parent-table rebuild.
    // Check every reference before commit and restore enforcement on rollback.
    db.exec("PRAGMA foreign_keys=OFF");
    try {
      return tx(() => {
        configureMemberPhones(db, true);
        const result = fn();
        verifyDatabase(db);
        return result;
      });
    } finally {
      db.exec("PRAGMA foreign_keys=ON");
    }
  }
  function tx(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const fetchPhoto = (id) =>
    get("SELECT data FROM photos WHERE member=?", id)?.data || "";
  const put = (m) => {
    if (m.photo === "local") m = { ...m, photo: fetchPhoto(m.id) };
    validate(m);
    if (
      m.history.some((p) => p.reopened) &&
      get("pragma user_version").user_version < 5
    )
      db.exec("PRAGMA user_version=5");
    if (
      m.history.some((p) => p.discount) &&
      get("pragma user_version").user_version < 4
    )
      db.exec("PRAGMA user_version=4");
    if (
      m.history.some((p) => p.parts?.length) &&
      get("pragma user_version").user_version === 2
    )
      db.exec("PRAGMA user_version=3");
    check(!m.photo || decode(m.photo));
    run(
      "INSERT INTO members VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET phone=excluded.phone,profile=excluded.profile",
      m.id,
      m.phone.length === 10 ? m.phone : null,
      JSON.stringify({ ...m, photo: "", history: undefined }),
    );
    if (m.photo)
      run("INSERT OR REPLACE INTO photos VALUES(?,?)", m.id, m.photo);
    else run("delete from photos where member=?", m.id);
    run("DELETE FROM memberships WHERE member=?", m.id);
    m.history.forEach((p, i) =>
      run(
        "INSERT INTO memberships VALUES(?,?,?,?)",
        m.id,
        i,
        p.receipt || null,
        JSON.stringify(p),
      ),
    );
  };
  function verifyDatabase(d) {
    check(d.prepare("PRAGMA integrity_check").get().integrity_check === "ok");
    // SQLite's structural check excludes broken member relationships.
    check(!d.prepare("PRAGMA foreign_key_check").get());
  }
  function nextId(data) {
    return data.ms.reduce(
      (seq, m) => Math.max(seq, Number(m.id.slice(3)) + 1),
      data.seq,
    );
  }
  function readBackup(d) {
    checkWorkspace(d);
    verifyDatabase(d);
    const data = read(d);
    check(nextId(data) === data.seq);
    return data;
  }
  function read(d = db, light = false) {
    const version = d.prepare("pragma user_version").get().user_version;
    check([1, 2, 3, 4, 5, 6].includes(version));
    const receiptIds = new Set();
    const s = settings.parse(
      JSON.parse(d.prepare("select data from settings where id=1").get().data),
    );
    check(!s.logo || decode(s.logo));
    check(!s.signature || decode(s.signature));
    const rows = d.prepare("select * from members").all(),
      q = d.prepare("select data from memberships where member=? order by pos");
    const picture =
      version >= 2
        ? d.prepare(
            light
              ? "select 1 as data from photos where member=?"
              : "select data from photos where member=?",
          )
        : null;
    return {
      s,
      ms: rows.map((r) => {
        const info = JSON.parse(r.profile),
          image = picture?.get(r.id)?.data;
        check(r.id === info.id);
        const m = validate(
          member.parse({
            ...info,
            photo: picture ? (light ? "" : image || "") : info.photo,
            history: q.all(r.id).map((a) => JSON.parse(a.data)),
          }),
        );
        if (version >= 2)
          check(r.phone === (m.phone.length === 10 ? m.phone : null));
        if (version < 5) check(!m.history.some((p) => p.reopened));
        for (const p of m.history)
          for (const row of transactions(p)) {
            const key = row.receipt
              .replaceAll("-", "")
              .slice(0, 10)
              .toUpperCase();
            check(!receiptIds.has(key));
            receiptIds.add(key);
          }
        if (light && image) m.photo = "local";
        else if (m.photo) check(decode(m.photo));
        return m;
      }),
      seq: z
        .int()
        .min(101)
        .parse(d.prepare("select seq from settings where id=1").get().seq),
    };
  }
  if (!get("pragma user_version").user_version)
    tx(() => {
      db.exec(
        "CREATE TABLE members(id TEXT PRIMARY KEY,phone TEXT UNIQUE,profile TEXT NOT NULL);CREATE TABLE memberships(member TEXT REFERENCES members(id) ON DELETE CASCADE,pos INTEGER,receipt TEXT UNIQUE,data TEXT NOT NULL,PRIMARY KEY(member,pos));CREATE TABLE settings(id INTEGER PRIMARY KEY,data TEXT,seq INTEGER);CREATE TABLE audit_log(at TEXT,action TEXT,member TEXT);CREATE TABLE photos(member TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,data TEXT NOT NULL);PRAGMA user_version=2",
      );
      run("insert into settings values(1,?,113)", JSON.stringify(defaults));
    });
  checkWorkspace(db);
  verifyDatabase(db);
  if (get("pragma user_version").user_version === 1)
    tx(() => {
      const old = read();
      db.exec(
        "CREATE TABLE photos(member TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,data TEXT NOT NULL);PRAGMA user_version=2",
      );
      old.ms.forEach(put);
    });
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS receipt_number ON memberships(substr(replace(receipt,'-',''),1,10) COLLATE NOCASE)",
  );
  let book = read(db, lazy),
    rev = 0,
    undo;
  // Repair only a lagging counter. Do not recycle deleted IDs or mutate a backup.
  if (nextId(book) > book.seq) {
    book = tx(() => {
      run("UPDATE settings SET seq=max(seq,?) WHERE id=1", nextId(book));
      return read(db, lazy);
    });
  }
  const prefs = path.join(dir, "backup.json");
  let local = fs.existsSync(prefs)
    ? JSON.parse(fs.readFileSync(prefs, "utf8"))
    : { folder: path.join(dir, "Backups"), last: "" };
  function saveLocal(p) {
    fs.writeFileSync(prefs + ".tmp", JSON.stringify(p));
    // Windows can briefly lock the preferences file. Never delete the old
    // preferences to bypass a lock. Abort before the ledger change on failure.
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(prefs + ".tmp", prefs);
        break;
      } catch (error) {
        if (attempt >= 3 || !["EPERM", "EBUSY", "EACCES"].includes(error.code))
          throw error;
        Atomics.wait(
          new Int32Array(new SharedArrayBuffer(4)),
          0,
          0,
          20 * (attempt + 1),
        );
      }
    }
    local = p;
  }
  function backup(tag = "") {
    fs.mkdirSync(local.folder, { recursive: true });
    const file = path.join(
      local.folder,
      "AG24-" + today() + "-" + tag + crypto.randomUUID() + ".sqlite",
    );
    run("vacuum into ?", file);
    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      readBackup(copy);
    } finally {
      copy.close();
    }
    saveLocal({ ...local, last: today(), lastFile: file });
    return file;
  }
  function stage(file) {
    if (file.toLowerCase().endsWith(".json")) {
      check(fs.statSync(file).size <= 150 * 1024 * 1024);
      const data = JSON.parse(fs.readFileSync(file, "utf8")),
        ms = legacy(data);
      return {
        ms,
        imported: true,
        seq: z.int().min(101).max(999999999).parse(data.register.seq),
      };
    }
    const d = new DatabaseSync(file, { readOnly: true });
    try {
      d.exec("pragma trusted_schema=off");
      return readBackup(d);
    } finally {
      d.close();
    }
  }
  function paymentTarget(x, version) {
    check(version === rev);
    const m = book.ms.find((r) => r.id === x.id);
    check(m && !m.sample);
    const key = z.string().uuid().parse(x.receipt);
    for (const [pos, p] of m.history.entries()) {
      const row = transactions(p).find((t) => t.receipt === key);
      if (row)
        return {
          pos,
          row,
          name: m.name,
          state: m.state,
          hi: book.s.hi,
          after: balance(p) + row.amount,
        };
    }
    throw Error("Missing payment");
  }
  function change(action, x = {}, version = rev) {
    check(version === rev);
    check(!x.id || !book.ms.some((m) => m.id === x.id && m.sample));
    const m = structuredClone(book.ms.find((m) => m.id === x.id)),
      position =
        action === "collect" && x.periodStart !== undefined
          ? m?.history.findIndex((h) => h.start === x.periodStart)
          : (m?.history.length || 0) - 1,
      p = m?.history[position];
    let safety, target;
    if (action === "removePayment") {
      target = paymentTarget(x, version);
      safety = backup(
        "before-removal-R-" +
          x.receipt.replaceAll("-", "").slice(0, 10).toUpperCase() +
          "-",
      );
    }
    // Reject invalid dates before triggering any safety backup or migration.
    if (
      (action === "add" && (x.received || x.paid)) ||
      action === "collect" ||
      action === "renew" ||
      (action === "edit" && x.correct && (p?.paid || x.paid))
    )
      paymentDay.parse(x.paid);
    const changingPhone =
      action === "add" || (action === "edit" && x.phone !== m?.phone);
    if (changingPhone) check(validMobile(x.phone));
    const matches = () =>
      changingPhone && x.phone
        ? db
            .prepare("select id,profile from members where phone=? order by id")
            .all(x.phone)
        : [];
    const verifyMatches = (rows) => {
      const ids = rows
        .filter((r) => {
          const profile = JSON.parse(r.profile);
          return !profile.sample && profile.state !== "deleted";
        })
        .map((r) => r.id);
      if (ids.length || x.shareWith?.length)
        check(
          Array.isArray(x.shareWith) &&
            ids.length === x.shareWith.length &&
            ids.every((id, i) => id === x.shareWith[i]),
        );
    };
    const existing = matches();
    verifyMatches(existing);
    const migrate =
      existing.length > 0 && get("pragma user_version").user_version < 6;
    if (
      migrate ||
      action === "restore" ||
      (get("pragma user_version").user_version < 4 &&
        (x.discount || x.terms || x.signer || x.signature)) ||
      (action === "edit" && (x.correct || x.correctStart)) ||
      (action === "add" &&
        x.received === "partial" &&
        get("pragma user_version").user_version === 2) ||
      (action === "collect" &&
        p &&
        x.amount > 0 &&
        x.amount < balance(p) &&
        get("pragma user_version").user_version === 2)
    )
      safety = backup(
        migrate
          ? "before-shared-mobile-"
          : action === "restore"
            ? "before-restore-"
            : "",
      );
    const previous = m
      ? {
          ...m,
          photo: m.photo === "local" ? fetchPhoto(m.id) : m.photo,
          history: [...m.history],
        }
      : null;
    const undoId = action === "add" ? "AG-" + book.seq : m?.id;
    if (action === "edit" && x.photo === "local" && m?.photo === "local")
      x = { ...x, photo: fetchPhoto(m.id) };
    const next = (migrate ? withSharedPhones : tx)(() => {
      if (changingPhone) verifyMatches(matches());
      switch (action) {
        case "removePayment": {
          const pos = target.pos;
          const revised = withoutPayment(m.history[pos], x.receipt);
          validate({ ...m, history: m.history.with(pos, revised) });
          if (get("pragma user_version").user_version < 5)
            db.exec("PRAGMA user_version=5");
          check(
            run(
              "UPDATE memberships SET data=?,receipt=NULL WHERE member=? AND pos=?",
              JSON.stringify(revised),
              m.id,
              pos,
            ).changes === 1,
          );
          break;
        }
        case "undo": {
          check(undo && undo.until > Date.now());
          if (undo.previous) put(undo.previous);
          else run("DELETE FROM members WHERE id=?", undo.id);
          break;
        }
        case "restore": {
          if (!x.imported) {
            if (
              (x.s.signature || x.s.terms || x.s.signer) &&
              get("pragma user_version").user_version < 4
            )
              db.exec("PRAGMA user_version=4");
            db.exec("delete from memberships;delete from members");
            const numbers = x.ms
              .map((a) => a.phone)
              .filter((v) => v.length === 10);
            if (new Set(numbers).size !== numbers.length)
              configureMemberPhones(db, true);
            run(
              "update settings set data=?",
              JSON.stringify(settings.parse(x.s)),
            );
          } else if (book.ms.every((a) => a.sample))
            db.exec("delete from memberships;delete from members");
          const ids = new Set(
            db
              .prepare("select id from members")
              .all()
              .map((a) => a.id),
          );
          for (const a of x.ms) {
            check(!ids.has(a.id) && +a.id.slice(3) < x.seq);
            ids.add(a.id);
            put(a);
          }
          run("update settings set seq=max(seq,?)", x.seq);
          break;
        }
        case "settings": {
          const s = settings.parse(x);
          if (
            (s.signature || s.terms || s.signer) &&
            get("pragma user_version").user_version < 4
          )
            db.exec("PRAGMA user_version=4");
          check(!s.logo || decode(s.logo));
          check(!s.signature || decode(s.signature));
          run("update settings set data=?", JSON.stringify(s));
          break;
        }
        case "archive":
        case "deleted":
        case "live":
          put({ ...m, state: action });
          break;
        case "edit": {
          check(m?.state === "live");
          if (x.correctStart) {
            // A start correction must never replace a multi-receipt ledger.
            check(!x.correct && p.parts?.length);
            const start = plan.shape.start.parse(x.start);
            check(start <= today() || start === p.start);
            m.history[m.history.length - 1] = {
              ...p,
              start,
              anchor: start === p.start ? p.anchor : +start.slice(-2),
            };
          } else if (x.correct) {
            const a = plan.parse({
              ...x,
              anchor: x.start === p.start ? p.anchor : +x.start.slice(-2),
            });
            check(!p.parts?.length && !!a.paid === !!p.paid);
            m.history[m.history.length - 1] = {
              ...a,
              receipt: p.receipt,
              createdAt: p.createdAt,
            };
          }
          put({ ...m, ...info.parse(x) });
          break;
        }
        case "add":
        case "renew":
        case "collect": {
          check(action === "add" ? !x.id : m?.state === "live");
          let a = plan.parse({ ...x, anchor: 1 });
          // Payment dates can precede enrollment or earlier entries. Only the
          // register issues receipt IDs and UTC creation times, never the form.
          const issue = () => ({
            receipt: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
          });
          a.anchor = +a.start.slice(-2);
          if (action === "renew") {
            check(!memberBalance(m) && a.start >= end(p) && a.paid);
            if (a.start === end(p)) a.anchor = p.anchor;
          }
          if (action === "collect") {
            const remaining = balance(p),
              amount = money.positive().parse(x.amount ?? remaining);
            check(amount <= remaining && a.paid);
            if (amount === remaining)
              a = { ...p, paid: a.paid, method: a.method };
            else
              a = {
                ...p,
                parts: [
                  ...(p.parts || []),
                  {
                    paid: a.paid,
                    method: a.method,
                    amount,
                    ...issue(),
                  },
                ],
              };
            m.history.splice(position, 1);
          }
          if (action === "add" && x.received === "partial") {
            const amount = money.positive().parse(x.amount);
            check(a.paid && amount < a.fee);
            a = {
              ...a,
              paid: "",
              parts: [
                {
                  amount,
                  paid: a.paid,
                  method: a.method,
                  ...issue(),
                },
              ],
            };
          }
          if (a.paid) a = { ...a, ...issue() };
          if (action === "add") {
            // put() also serves edits. A stale registration must never reach the upsert.
            check(get("SELECT seq FROM settings WHERE id=1").seq === book.seq);
            check(!get("SELECT 1 FROM members WHERE id=?", "AG-" + book.seq));
            put(
              member.parse({
                ...info.parse(x),
                id: "AG-" + book.seq,
                history: [a],
                sample: false,
              }),
            );
            run("update settings set seq=seq+1");
          } else {
            if (action === "collect") m.history.splice(position, 0, a);
            else m.history.push(a);
            put(m);
          }
          break;
        }
        default:
          throw Error("action");
      }
      run(
        "insert into audit_log values(datetime('now'),?,?)",
        action,
        (action === "undo" ? undo.id : undoId) || null,
      );
      return read(db, lazy);
    });
    book = next;
    rev++;
    undo = [
      "add",
      "removePayment",
      "edit",
      "collect",
      "renew",
      "live",
      "archive",
      "deleted",
    ].includes(action)
      ? { id: undoId, previous, until: Date.now() + 12000 }
      : null;
    return safety;
  }
  function restoreExcel(stagedFile, expected, version) {
    check(rev === version);
    const excel = require("./excel-db.cjs");
    const incoming = excel.validate(excel.load(stagedFile));
    check(excel.digest(incoming) === expected);
    // SQLite is the sole durable store including photos. Verify the safety
    // copy against the locked source before replacing any row.
    const safety = backup("before-excel-");
    const saved = excel.digest(excel.load(safety));
    const next = tx(() => {
      check(saved === excel.digest(excel.snapshot(db)));
      excel.replaceRows(db, incoming);
      readBackup(db);
      return read(db, lazy);
    });
    book = next;
    undo = null;
    rev++;
    return safety;
  }
  return {
    db,
    restoreExcel,
    paymentTarget,
    fetchPhoto,
    backup,
    stage,
    change,
    describe(data = book) {
      const visible = data.ms.filter((r) => !r.sample);
      const summary = {
        members: visible.length,
        hidden: data.ms.length - visible.length,
        inactive: 0,
        payments: 0,
        amount: 0,
        lastPaid: "",
        outstanding: 0,
      };
      for (const r of visible) {
        if (r.state !== "live") summary.inactive++;
        else summary.outstanding += memberBalance(r);
        for (const period of r.history)
          for (const row of transactions(period)) {
            summary.payments++;
            summary.amount += row.amount;
            if (row.paid > summary.lastPaid) summary.lastPaid = row.paid;
          }
      }
      return summary;
    },
    folder: (folder) => saveLocal({ folder, last: "" }),
    view: () => ({
      ...book,
      ms: book.ms.filter((m) => !m.sample),
      events: db
        .prepare(
          // A restored register can reuse member IDs. Keep prior audit rows private.
          "SELECT at,action,member FROM audit_log WHERE rowid>=coalesce((SELECT rowid FROM audit_log WHERE action='restore' ORDER BY rowid DESC LIMIT 1),0) ORDER BY rowid DESC LIMIT 30",
        )
        .all()
        .filter(
          (event) =>
            !event.member ||
            book.ms.some((m) => !m.sample && m.id === event.member),
        )
        .slice(0, 6),
      ...local,
      rev,
      canUndo: !!undo && undo.until > Date.now(),
    }),
  };
}
function checkExcelFields(s, ms) {
  const equal = require("node:util").isDeepStrictEqual;
  check(equal(settings.parse(s), s));
  for (const m of ms) {
    const parsed = validate(member.parse(m));
    check(equal(parsed, { address: "", notes: "", state: "live", ...m }));
  }
}
module.exports = { open, legacy, checkExcelFields, configureMemberPhones };

// Non-reversible fingerprints of the 12 built-in v1.3.5 profiles, photos
// and payment shapes. Only the generated calendar dates and UUIDs vary.
const { createHash } = require("node:crypto");
const { end, shift, today } = require("./dates.cjs");
const { snapshot, load, digest, validate } = require("./excel-db.cjs");
const offsets = {
  "96ada00cf7518491c4d7c5ee8e56d3baf46e1bfb87a19c0a9b8177f5e6c0cff0": -4,
  fd6f03246a99d3847fa23e40aacf903971a23bd1c6577c8618362c4a124aeb7b: -2,
  d91be165756a0949b488e1277c4ea013c740758a13cd113dd3bd84bf8b046d36: 0,
  e6de98630d48aa07ef9fec77fa0647bc54ff2cf877bbd74b402b2b6a6bc272ad: 0,
  af82a14103ec5ef0aa24dd268c30a621472b5e9f01863e6e0bab723c92093d6b: 2,
  d8f6b4f5da15a1cdee1bb661a3fb61d63978fbcd7d83c200fdfa9781df7a8c5a: 3,
  "3c7045ae71ffeb595506e242a957c85264628fe4eaa45bf1b5c85d323c471e68": 7,
  f90dc52dbcb440b17bd4ee313e89fb7e7cd48b7c0ad0019360cbac69e9b71be5: 12,
  "86fd4ef17fc84c910049a434a956cac7b4ec6cc55b18a2724e3c2f9e72dc2ba6": 17,
  d84a0b711d0b9eeafbb75976710913732b85817f4e9035c4b015d0b057cc6c86: 28,
  "82d0cdd6f545bfa39df0c9c620c5be31c33ce27a81b33e9c9dfeffce87f7b472": 40,
  "25904ecd7686c581601997058d8a3166c0fead374c0ec194b468cb82a384e80f": 83,
};
function original(m) {
  if (
    !m.sample ||
    m.state !== "live" ||
    m.address ||
    m.notes ||
    !m.photo ||
    m.joined !== m.history[0].start
  )
    return false;
  const shape = m.history.map((p) => [p.months, p.fee, p.method, !!p.paid]);
  const key = createHash("sha256")
    .update(JSON.stringify([m.id, m.name, m.phone, m.photo, shape]))
    .digest("hex");
  const offset = offsets[key];
  if (offset === undefined) return false;
  const due = end(m.history.at(-1)),
    created = shift(due, -offset);
  if (created > today()) return false;
  return m.history.every((p, i) => {
    const target = m.history[i + 1]?.start ?? due;
    return (
      p.anchor === Number(target.slice(-2)) &&
      p.start === end({ start: target, months: -p.months }) &&
      !("parts" in p || "discount" in p || "reopened" in p) &&
      (!p.paid ||
        (p.paid === (offset === 28 ? created : p.start) &&
          p.receipt[14] === "4"))
    );
  });
}
// Only the desktop entrypoint calls this, never staging / loading backups.
// A sample flag or an ID alone is insufficient. Preserve modified samples.
function clean(store) {
  if (!store.describe().hidden) return 0;
  const db = store.db;
  const before = validate(snapshot(db));
  const touched = new Set(before.audit.map((row) => row[3]));
  const ids = new Set(
    before.ms.filter((m) => !touched.has(m.id) && original(m)).map((m) => m.id),
  );
  if (!ids.size) return 0;
  const hash = digest(before);
  const copy = store.backup("before-sample-cleanup-");
  if (digest(load(copy)) !== hash)
    throw Error("Sample recovery verification failed");
  db.exec("BEGIN IMMEDIATE");
  try {
    if (digest(snapshot(db)) !== hash) throw Error("Register changed");
    const photos = db.prepare("delete from photos where member=?"),
      plans = db.prepare("delete from memberships where member=?"),
      profiles = db.prepare("delete from members where id=?");
    for (const id of ids) {
      photos.run(id);
      plans.run(id);
      profiles.run(id);
    }
    before.ms = before.ms.filter((m) => !ids.has(m.id));
    if (digest(snapshot(db)) !== digest(before))
      throw Error("Unexpected cleanup result");
    db.exec("COMMIT");
    return ids.size;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
module.exports = { clean };

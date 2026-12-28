// AG24 v1. Owner-facing sheets are read-only views of a lossless data stream.
// Rebuild all parts on import and require byte equality, including formatting,
// relationships, headers and every cell. No general XML evaluator or external I/O.
const {
  check,
  sha,
  digest,
  validate,
  counts,
  assets,
} = require("./excel-db.cjs");
const { pack, unpack } = require("./excel-zip.cjs");
const { transactions, memberBalance, balance } = require("./billing.cjs");
const { end } = require("./dates.cjs");
const office =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const styles =
  xml +
  `<styleSheet xmlns="${ns}"><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;₹&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="dd mmm yyyy"/></numFmts>
<fonts count="2"><font><sz val="11"/><color rgb="FF182942"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF122641"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>${[164, 165, 49, 49].map((id) => '<xf numFmtId="' + id + '" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>').join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const escape = (t) =>
  String(t)
    .replace(/_x[0-9a-f]{4}_/gi, (m) => "_x005F_" + m.slice(1))
    .replace(
      /[\x00-\x08\x0b-\x1f\ufffe\uffff]/g,
      (c) => "_x" + c.charCodeAt(0).toString(16).padStart(4, "0") + "_",
    )
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\r", "&#13;");
const cash = (n) => ({ style: 2, n: (n / 100).toFixed(2) }),
  // Excel's early serial dates include a fictitious leap day.
  date = (d) =>
    !d || d < "1900-03-01"
      ? d || ""
      : { style: 3, n: Date.parse(d) / 86400000 + 25569 };
const col = (i) => String.fromCharCode(65 + i);
function sheet(labels, rows, hidden = false) {
  const head = labels.split("|"),
    range = "A1:" + col(head.length - 1) + (rows.length + 1);
  check(head.length <= 26 && rows.length < 1048576, "size");
  const widths = head.map((h) =>
    Math.max(
      h.length + 5,
      /Address|Notes|Name|Details|Value|Data|SHA|Transaction|Identifier|Recorded/.test(h)
        ? 42
        : 18,
    ),
  );
  const cells = [head, ...rows]
    .map((row, i) => {
      check(row.length === head.length);
      return (
        '<row r="' +
        (i + 1) +
        '" ht="' +
        (i ? 19 : 26) +
        '" customHeight="1">' +
        row
          .map((v, j) => {
            const ref = col(j) + (i + 1);
            if (typeof v === "number" || (v && typeof v === "object")) {
              const n = typeof v === "number" ? v : v.n;
              check(Number.isFinite(+n));
              return (
                '<c r="' +
                ref +
                '" s="' +
                (v.style || 0) +
                '"><v>' +
                n +
                "</v></c>"
              );
            }
            const text = escape(v ?? "");
            check(text.length <= 32767, "size");
            return (
              '<c r="' +
              ref +
              '" s="' +
              (!i ? 1 : hidden && j === 2 ? 5 : 4) +
              '" t="inlineStr"><is><t xml:space="preserve">' +
              text +
              "</t></is></c>"
            );
          })
          .join("") +
        "</row>"
      );
    })
    .join("");
  return (
    xml +
    '<worksheet xmlns="' +
    ns +
    '"><dimension ref="' +
    range +
    '"/><sheetViews><sheetView showGridLines="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
    widths
      .map(
        (w, i) =>
          '<col min="' +
          (i + 1) +
          '" max="' +
          (i + 1) +
          '" width="' +
          w +
          '" customWidth="1"/>',
      )
      .join("") +
    "</cols><sheetData>" +
    cells +
    '</sheetData><autoFilter ref="' +
    range +
    '"/></worksheet>'
  );
}
function chunks(b, meta) {
  const rows = [];
  function add(id, data) {
    for (let i = 0; i < data.length; i += 30000)
      rows.push([id, i / 30000 + 1, data.slice(i, i + 30000)]);
  }
  const record = {
    ...b,
    s: { ...b.s, logo: "" },
    ms: b.ms.map((m) => ({ ...m, photo: "" })),
  };
  if (record.s.signature) record.s.signature = "";
  add(
    "Snapshot",
    Buffer.from(JSON.stringify({ meta, record })).toString("base64"),
  );
  for (const file of assets(b)) add(file.key, file.base);
  return rows;
}
function parts(b, meta) {
  const { ms, s, audit } = b,
    c = counts(b),
    files = assets(b),
    sheets = [];
  const add = (name, columns, rows, hidden = false) =>
    sheets.push({
      name,
      body: sheet(columns, rows, hidden),
      count: rows.length,
      hidden,
    });
  // Original workbooks are checked byte for byte on restore. Keep their
  // original columns when no receipt carries a creation timestamp.
  const showRecorded = ms.some((m) =>
    m.history.some((p) => p.createdAt || p.parts?.some((x) => x.createdAt)),
  );
  const history = [],
    payments = [],
    receipts = [],
    outstanding = [],
    renewals = [];
  for (const m of ms) {
    const due = memberBalance(m);
    if (due)
      outstanding.push([
        m.id,
        m.name,
        m.state,
        cash(due),
        m.state === "live" && !m.sample ? "Yes" : "No",
      ]);
    m.history.forEach((p, i) => {
      const k = [m.id, m.name, i + 1];
      history.push([
        ...k,
        p.months,
        date(p.start),
        date(end(p)),
        p.anchor,
        cash(p.fee + (p.discount || 0)),
        cash(p.discount || 0),
        cash(p.fee),
        cash(p.fee - balance(p)),
        cash(balance(p)),
        p.reopened ? "Yes" : "No",
      ]);
      if (i)
        renewals.push([
          ...k,
          date(end(m.history[i - 1])),
          date(p.start),
          date(end(p)),
          p.months,
          cash(p.fee),
        ]);
      for (const r of transactions(p)) {
        const receipt =
          "R-" + r.receipt.replaceAll("-", "").slice(0, 10).toUpperCase();
        payments.push([
          ...k,
          date(r.paid),
          r.method,
          cash(r.amount),
          cash(r.remaining),
          receipt,
          r.receipt,
          ...(showRecorded ? [r.createdAt || ""] : []),
        ]);
        receipts.push([
          receipt,
          r.receipt,
          ...k,
          date(r.paid),
          date(p.start),
          date(end(p)),
          cash(r.amount),
          cash(r.remaining),
          r.method,
        ]);
      }
    });
  }
  add("Summary", "AG24 Fitness|Value", [
    ["Gym", s.gym],
    ["Workspace", "Register"],
    ["Created (UTC)", meta.created],
    ["Member records", c.members],
    ["Archived or deleted", c.inactive],
    ["Membership periods", c.memberships],
    ["Payment receipts", c.payments],
    ["All recorded payments", cash(c.amount)],
    ["Outstanding · current register", cash(c.outstanding)],
    ["SQLite rows", c.records],
    ["Files included", files.length],
    ["Restore", "Keep the original file unchanged."],
    ["Privacy", "Contains private records and photos."],
  ]);
  add("Gym Information", "Gym Name|Owner|Phone|Address|Signer|Receipt terms", [
    [s.gym, s.owner, s.mobile, s.address, s.signer, s.terms],
  ]);
  add(
    "All Members",
    "Member ID|Name|Phone|Address|Joined|Status|Sample|Notes|Current plan (mo)|Next renewal|Balance",
    ms.map((m) => [
      m.id,
      m.name,
      m.phone,
      m.address,
      date(m.joined),
      m.state,
      m.sample ? "Yes" : "No",
      m.notes,
      m.history.at(-1).months,
      date(end(m.history.at(-1))),
      cash(memberBalance(m)),
    ]),
  );
  add(
    "Membership Plans",
    "Months|Standard fee",
    Object.entries(s.fees).map(([n, f]) => [+n, cash(f)]),
  );
  add(
    "Membership History",
    "Member ID|Name|Period|Months|Start|Next renewal|Anchor day|List fee|Discount|Net fee|Paid|Balance|Reopened",
    history,
  );
  add(
    "Payment History",
    "Member ID|Name|Period|Paid on|Method|Amount|Balance at issue|Receipt|Transaction ID" +
      (showRecorded ? "|Recorded (UTC)" : ""),
    payments,
  );
  add(
    "Outstanding Fees",
    "Member ID|Name|Status|Outstanding|Included in total",
    outstanding,
  );
  add(
    "Renewals",
    "Member ID|Name|Period|Previous due|Start|Next renewal|Months|Net fee",
    renewals,
  );
  add(
    "Receipts",
    "Receipt|Transaction ID|Member ID|Name|Period|Paid on|Start|Next renewal|Received|Balance at issue|Method",
    receipts,
  );
  add(
    "Application Settings",
    "Setting|Value",
    Object.entries(s)
      .filter(([key]) => !["logo", "signature", "fees"].includes(key))
      .map(([k, v]) => [k, String(v)])
      .concat([["Next member ID", "AG-" + b.seq]]),
  );
  add(
    "Activity Log",
    "Event ID|Timestamp (UTC)|Action|Member ID",
    audit.map(([id, ...a]) => [String(id), ...a]),
  );
  add(
    "Profile Photos and Attachments",
    "Identifier|File type|Bytes|Chunks|SHA-256",
    files.map((f) => [
      f.key,
      "image/jpeg",
      f.size,
      Math.ceil(f.base.length / 30000),
      f.hash,
    ]),
  );
  add("Data", "Identifier|Part|Data (Base64)", chunks(b, meta), true);
  add("Backup Metadata", "Property|Value|SHA-256", [
    ["Application", "AG24 Fitness", ""],
    ["App version", meta.app, ""],
    ["Format", meta.format, ""],
    ["Schema", b.schema, ""],
    ["Created UTC", meta.created, ""],
    ["Backup ID", meta.id, ""],
    ["Next ID", String(b.seq), ""],
    ["Snapshot", c.records, digest({ meta, b })],
    ...sheets.map((a) => [a.name, a.count, sha(a.body)]),
  ]);
  const out = new Map(),
    types = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const rel = (i, type, target) =>
    '<Relationship Id="rId' +
    i +
    '" Type="' +
    office +
    "/" +
    type +
    '" Target="' +
    target +
    '"/>';
  const relationships = (body) =>
    xml +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    body +
    "</Relationships>";
  const override = (file, type) =>
    '<Override PartName="/xl/' +
    file +
    '" ContentType="' +
    types +
    type +
    '+xml"/>';
  const file = (i) => "worksheets/sheet" + (i + 1) + ".xml";
  out.set(
    "[Content_Types].xml",
    xml +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      override("workbook.xml", "sheet.main") +
      override("styles.xml", "styles") +
      sheets.map((_, i) => override(file(i), "worksheet")).join("") +
      "</Types>",
  );
  out.set(
    "_rels/.rels",
    relationships(rel(1, "officeDocument", "xl/workbook.xml")),
  );
  out.set(
    "xl/workbook.xml",
    xml +
      '<workbook xmlns="' +
      ns +
      '" xmlns:r="' +
      office +
      '"><bookViews><workbookView activeTab="0"/></bookViews><sheets>' +
      sheets
        .map(
          (a, i) =>
            '<sheet name="' +
            a.name +
            '" sheetId="' +
            (i + 1) +
            '" ' +
            (a.hidden ? 'state="hidden" ' : "") +
            'r:id="rId' +
            (i + 1) +
            '"/>',
        )
        .join("") +
      "</sheets></workbook>",
  );
  out.set(
    "xl/_rels/workbook.xml.rels",
    relationships(
      sheets.map((_, i) => rel(i + 1, "worksheet", file(i))).join("") +
        rel(sheets.length + 1, "styles", "styles.xml"),
    ),
  );
  out.set("xl/styles.xml", styles);
  sheets.forEach((a, i) => out.set("xl/" + file(i), a.body));
  return out;
}
function encode(b, meta) {
  return pack(parts(validate(b), meta));
}
function decode(input) {
  const data = unpack(input);
  const body = data.get("xl/worksheets/sheet13.xml")?.toString("utf8");
  check(body);
  const groups = new Map();
  for (const match of body.matchAll(
    /<c r="A\d+" s="4" t="inlineStr"><is><t xml:space="preserve">(Snapshot|logo|signature|AG-\d{3,9})<\/t><\/is><\/c><c r="B\d+" s="0"><v>\d+<\/v><\/c><c r="C\d+" s="5" t="inlineStr"><is><t xml:space="preserve">([A-Za-z0-9+/=]{1,30000})<\/t>/g,
  )) {
    if (!groups.has(match[1])) groups.set(match[1], []);
    groups.get(match[1]).push(match[2]);
  }
  check(groups.has("Snapshot"));
  const payload = JSON.parse(
    Buffer.from(groups.get("Snapshot").join(""), "base64").toString("utf8"),
  );
  const { record: b, meta } = payload;
  check(meta?.format === 1, "version");
  check(
    Object.keys(meta).sort().join() === "app,created,format,id" &&
      /^\d+\.\d+\.\d+$/.test(meta.app) &&
      typeof meta.created === "string" &&
      new Date(meta.created).toISOString() === meta.created &&
      /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(meta.id),
  );
  check(Array.isArray(b.ms) && b.ms.length < 1048576, "size");
  const image = (id) => "data:image/jpeg;base64," + groups.get(id).join("");
  for (const k of ["logo", "signature"]) if (groups.has(k)) b.s[k] = image(k);
  for (const m of b.ms)
    if (groups.has(m.id)) {
      check(/^AG-\d{3,9}$/.test(m.id));
      m.photo = image(m.id);
      groups.delete(m.id);
    }
  validate(b);
  const required = parts(b, meta);
  check(required.size === data.size);
  for (const [file, xml] of required)
    check(data.get(file)?.equals(Buffer.from(xml)));
  return { b, meta };
}
module.exports = { encode, decode };

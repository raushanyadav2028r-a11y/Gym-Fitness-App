// QA fixture for isolated backup and date tests. Never packaged or loaded by AG24.
// All money is in paise. Contacts use masked suffixes or are blank.
const { today, shift, end, days } = require("./dates.cjs");
const portraits = require("./test-tiles.cjs");
const first =
  "Aarav Ananya Aditya Avni Akash Bina Ansh Charu Abhay Diya Deepak Esha Dev Farah Gaurav Garima Harsh Hina Ishaan Isha Jatin Juhi Kishan Kavya Laksh Leena Manish Meera Naman Naina Om Nidhi Parth Pallavi Rajat Priti Rohit Riya Sagar Sakshi Shivani Sameer Tanvi Suraj Urvi Tarun Vidya Yash".split(
    " ",
  );
const last =
  "Mehta Jha Jain Yadav Sharma Mishra Khan Patel Sen Thakur Chaudhary Tiwari Prasad Gupta Verma Sinha".split(
    " ",
  );
const hindi = [
  "आरव मिश्रा",
  "अनन्या सिंह",
  "रितेश कुमार",
  "नेहा वर्मा",
  "आयुष यादव",
  "मीना गुप्ता",
  "मनोज राज",
  "दीपा कुमारी",
];
const localities = [
  "Bodh Gaya",
  "Gaya",
  "Sujata Bypass",
  "Magadh Colony",
  "Gaya College Road",
  "Station Road",
];
const methods = [
  "Cash",
  "UPI",
  "UPI",
  "Cash",
  "Bank",
  "UPI",
  "Cash",
  "Other",
  "Cash",
  "UPI",
];
// Keep a few easy-to-find examples reliable across dates. The first twelve
// use synthetic colour tiles and fixture labels.
const examples = {
  101: [-5, 1, "paid"],
  102: [0, 1, "paid"],
  103: [1, 3, "paid"],
  104: [12, 1, "partial"],
  105: [7, 1, "partial"],
  106: [null, 1, "paid"],
  107: [-8, 1, "partial"],
  108: [20, 3, "free"],
  109: [10, 1, "unpaid"],
  110: [19, 3, "earlier"],
  111: [-4, 3, "unpaid"],
  112: [3, 3, "split"],
  113: [15, 1, "discount"],
  114: [0, 1, "unpaid"],
  115: [-65, 6, "paid"],
  116: [17, 3, "settled"],
  117: [-1, 1, "paid"],
  118: [null, 12, "paid"],
  119: [9, 3, "both"],
  120: [2, 1, "paid"],
};
function createMembers(fees, day = today()) {
  // Use a reproducible shuffle so plans, payments and dates do not cycle together.
  let seed = 241320;
  const pick = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
  const receipt = () => require("node:crypto").randomUUID();
  const names = new Set(portraits.map((x) => x.name));
  const phones = new Set(portraits.map((x) => x.phone));
  const chooseMethod = () => methods[pick(methods.length)];
  return Array.from({ length: 330 }, (_, i) => {
    const num = 101 + i,
      id = "AG-" + num,
      portrait = portraits.find((x) => x.id === id);
    let name = portrait?.name || hindi[i - 12];
    if (!name) {
      const cursor = (i * 137) % (first.length * last.length);
      name =
        first[cursor % first.length] +
        " " +
        last[Math.floor(cursor / first.length)];
      if (names.has(name)) name += " K";
    }
    names.add(name);
    let phone = portrait?.phone || "";
    if (!portrait && i % 19 !== 0) {
      let suffix = (1000 + 197 * i) % 10000;
      while (phones.has(String(suffix).padStart(4, "0")))
        suffix = (suffix + 1) % 10000;
      phone = String(suffix).padStart(4, "0");
      phones.add(phone);
    }
    const selected = examples[num];
    const months = selected
      ? selected[1]
      : [1, 1, 1, 1, 1, 3, 3, 3, 6, 6, 12][pick(11)];
    const score = pick(100);
    const kind = selected
      ? selected[2]
      : score < 3
        ? "free"
        : score < 9
          ? "unpaid"
          : score < 18
            ? "partial"
            : score < 22
              ? "split"
              : score < 34
                ? "settled"
                : score < 46
                  ? "discount"
                  : "paid";
    const offset = selected
      ? selected[0]
      : i % 11 === 0
        ? -(1 + pick(36))
        : i % 23 === 0
          ? 0
          : i % 9 === 0
            ? 1 + pick(7)
            : 8 + pick(months * 27 - 8);
    const target = offset === null ? null : shift(day, offset);
    const start = target ? end({ start: target, months: -months }) : day;
    const anchor = Number((target || day).slice(-2));
    const discount =
      kind === "free"
        ? fees[months]
        : kind === "discount"
          ? num === 113
            ? 12550
            : 5000
          : 0;
    const fee = fees[months] - discount;
    const h = {
      months,
      start,
      anchor,
      fee,
      method: chooseMethod(),
      paid: "",
      ...(discount ? { discount } : {}),
    };
    if (target && end(h) !== target) throw Error("Unexpected demo date");
    const later = shift(start, Math.min(4, days(day, start)));
    if (["partial", "split", "settled", "both"].includes(kind)) {
      h.parts = [
        {
          receipt: receipt(),
          amount: Math.round(fee / 3000) * 1000,
          paid: start,
          method: "Cash",
        },
      ];
      if (kind === "split" || kind === "settled")
        h.parts.push({
          receipt: receipt(),
          amount: Math.round(fee / 4),
          paid: later,
          method: "UPI",
        });
    }
    if (["paid", "discount", "settled", "earlier"].includes(kind)) {
      h.paid =
        kind === "settled"
          ? shift(start, Math.min(9, days(day, start)))
          : start;
      h.receipt = receipt();
    }
    const history = [h];
    const count =
      kind === "both" || kind === "earlier"
        ? 1
        : offset === null || !h.paid
          ? 0
          : pick(4);
    for (let j = 0; j < count; j++) {
      const due = history[0].start;
      const priorMonths = j === 0 ? 1 : [1, 1, 3, 6][pick(4)];
      const prior = end({ start: due, months: -priorMonths });
      const older = {
        months: priorMonths,
        start: prior,
        anchor: Number(due.slice(-2)),
        fee: fees[priorMonths],
        method: chooseMethod(),
        paid: prior,
        receipt: receipt(),
      };
      if (j === 0 && (kind === "both" || kind === "earlier")) {
        older.reopened = true;
        older.paid = "";
        delete older.receipt;
        older.parts = [
          {
            receipt: receipt(),
            amount: 35000,
            paid: prior,
            method: "Cash",
            issuedBalance: 55000,
          },
        ];
      }
      history.unshift(older);
    }
    return {
      id,
      name,
      phone,
      photo: portrait?.photo || "",
      sample: true,
      joined: history[0].start,
      history,
      state: i < 320 ? "live" : i < 326 ? "archive" : "deleted",
      address: i % 4 === 0 ? "" : localities[pick(localities.length)],
      notes: i % 5 === 0 ? "" : i % 2 ? "Morning batch" : "Evening batch",
    };
  });
}
function openTestRegister(dir, decode) {
  if (
    require("node:fs").existsSync(
      require("node:path").join(dir, "fitness.sqlite"),
    )
  )
    throw Error("Test fixture requires a fresh database");
  const { open } = require("./store.cjs");
  const db = open(dir, decode, true);
  try {
    const s = db.view().s;
    const ms = createMembers(s.fees).map((m) => ({
      ...m,
      phone: "",
      sample: false,
    }));
    db.change("restore", { ms, seq: 431, s });
    const day = today();
    for (const [id, method] of [
      ["AG-117", "UPI"],
      ["AG-112", "Cash"],
      ["AG-109", "UPI"],
    ]) {
      const member = db.view().ms.find((m) => m.id === id);
      const plan = member.history.at(-1);
      const data = {
        id,
        start: plan.start,
        months: plan.months,
        fee: plan.fee,
        method,
        paid: day,
      };
      if (id === "AG-117") db.change("renew", { ...data, start: day });
      else if (id === "AG-112")
        db.change("collect", { ...data, amount: 10000 });
      else
        db.change("edit", {
          id,
          name: member.name,
          phone: member.phone,
          photo: member.photo,
          joined: member.joined,
          address: member.address,
          notes: "Evening batch · 6 PM",
        });
    }
  } finally {
    db.db.close();
  }
  return open(dir, decode, true);
}
module.exports = { openTestRegister };

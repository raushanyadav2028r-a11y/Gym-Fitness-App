import React, { useState as state, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Users,
  Wallet,
  RefreshCw,
  DatabaseBackup,
  Settings,
  PanelLeft,
  Search,
  CalendarDays,
  Sun,
  Moon,
  UserRound,
  Phone,
  CreditCard,
  CalendarClock,
  BadgeCheck,
  AlertCircle,
  AlarmClock,
  Clock,
  CalendarCheck,
  Plus,
  ArrowRight,
  UserRoundCheck,
  Clock3,
  UserRoundX,
  ChevronRight,
  ChevronLeft,
  Ellipsis,
  X,
  Printer,
  Download,
  Camera,
  ArrowUpDown,
  MapPin,
  ReceiptText,
  IndianRupee,
  Check,
  Languages,
  ArrowUpRight,
  SlidersHorizontal,
  Trash2,
  Banknote,
  Landmark,
  QrCode,
  History,
  ChartPie,
  Copy,
  FileText,
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "@fontsource/noto-sans-devanagari/devanagari-400.css";
import "@fontsource/noto-sans-devanagari/devanagari-600.css";
import "./style.css";
import { validity, watchDay } from "./validity.cjs";
import { reminderContext, whatsappNumber } from "./whatsapp.cjs";
import { today, days, end, renewal, shift } from "./dates.cjs";
import {
  report,
  sum,
  inPeriod,
  methods,
  distribution,
  businessMonth,
} from "./finance.cjs";
import {
  balance,
  transactions,
  validMobile,
  paymentState,
  memberBalance,
} from "./billing.cjs";
type Period = {
  parts?: { amount: number; paid: string; method: string; receipt: string }[];
  remaining?: number;
  amount?: number;
  start: string;
  months: number;
  anchor: number;
  fee: number;
  discount?: number;
  paid: string;
  method: string;
  receipt?: string;
};
type Member = {
  id: string;
  name: string;
  joined: string;
  phone: string;
  photo: string;
  address: string;
  notes: string;
  state: string;
  history: Period[];
};
type SettingsData = {
  gym: string;
  owner: string;
  address: string;
  mobile: string;
  logo: string;
  terms?: string;
  signer?: string;
  signature?: string;
  hi: boolean;
  auto: boolean;
  receipts: boolean;
  theme: string;
  fees: Record<number, number>;
};
type ExcelStatus = {
  folder: string;
  auto: boolean;
  running: boolean;
  warning: boolean;
  recovery?: string;
  last?: { file: string; at: string; records: number };
};
type Book = {
  excel: ExcelStatus;
  events: Activity[];
  canUndo: boolean;
  ms: Member[];
  s: SettingsData;
  seq: number;
  last: string;
  folder: string;
  rev: number;
  warning: boolean;
  removalBackup?: string;
  lastFile?: string;
};
const ipc = (window as any).gym,
  base = [1, 3, 6, 12],
  last = (m: Member) => m.history.at(-1)!,
  due = (m: Member) => end(last(m));
let hi = false,
  now = today();
const t = (a: string, b: string) => (hi ? b : a);
const date = (s: string) =>
  s
    ? new Date(s).toLocaleDateString(hi ? "hi-IN" : "en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "—";
const money = (n: number) =>
  "₹" +
  (n / 100).toLocaleString("en-IN", {
    minimumFractionDigits: n % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });
const term = (n: number) => n + t(n === 1 ? " Month" : " Months", " माह");
const way = (s: string) =>
  ({
    Cash: t("Cash", "नकद"),
    UPI: "UPI",
    Bank: t("Bank transfer", "बैंक ट्रांसफ़र"),
    Other: t("Other", "अन्य"),
  })[s] || s;
const digits = (v: string) =>
  v.replace(/[०-९]/g, (x) => String(x.charCodeAt(0) - 2406));
const searchKey = (v: string) =>
  digits(v.normalize("NFKC").trim().toLowerCase()).replace(/[ ()+-]/g, "");
const queryKey = (v: string) =>
  searchKey(v).replace(/^(?:91|0)(?=\d{10}$)/, "");
type FeeState = "paid" | "partial" | "unpaid" | "free";
const stateLabel = (kind: FeeState) =>
  ({
    paid: t("Fees Cleared", "पूरी फ़ीस जमा"),
    partial: t("Partially Paid", "आंशिक भुगतान"),
    unpaid: t("Unpaid", "फ़ीस जमा नहीं"),
    free: t("No Payment Required", "फ़ीस देय नहीं"),
  })[kind];
function StateMark({ kind }: { kind: FeeState }) {
  return (
    <span className={"feeMark " + kind} aria-hidden="true">
      {kind === "paid" ? (
        <Check />
      ) : kind === "unpaid" ? (
        "!"
      ) : kind === "free" ? (
        "–"
      ) : null}
    </span>
  );
}
function openPlans(r: Member) {
  return r.history.filter((h) => balance(h) > 0);
}
function accountState(r: Member): FeeState {
  const open = openPlans(r);
  return open.length
    ? open.some((h) => h.parts?.length)
      ? "partial"
      : "unpaid"
    : paymentState(last(r));
}
const soon = (d: number) => d >= 1 && d <= 3;
function attentionRank(d: number, owed: number) {
  return owed > 0 ? 0 : d < 0 ? 1 : d === 0 ? 2 : soon(d) ? 3 : 4;
}
// Use the same quote as the renewal form, including the custom-plan fallback.
const renewalPrice = (plan: Period, fees: SettingsData["fees"]) =>
  fees[plan.months] ?? plan.fee + (plan.discount || 0);
const renewalRequired = () => t("Renewal Required", "रिन्यूअल ज़रूरी");
const renewNow = () => t("Renew Now", "अभी रिन्यू करें");
const collectFee = () => t("Collect Fee", "फ़ीस लें");
function MemberHeadings({ balances = false }: { balances?: boolean }) {
  const columns: [typeof UserRound, string][] = [
    [UserRound, t("Member Details", "सदस्य विवरण")],
    ...(balances
      ? ([
          [CreditCard, t("Plan", "प्लान")],
          [IndianRupee, t("Total Fee", "कुल फ़ीस")],
          [ReceiptText, t("Paid", "जमा राशि")],
          [Wallet, t("Balance", "बाकी राशि")],
        ] as [typeof UserRound, string][])
      : ([
          [Phone, t("Contact Number", "मोबाइल नंबर")],
          [CreditCard, t("Plan & Fee", "प्लान और फ़ीस")],
          [ReceiptText, t("Last Paid On", "पिछला भुगतान")],
          [CalendarClock, t("Renewal Due", "रिन्यूअल तारीख")],
          [BadgeCheck, t("Account Status", "खाते की स्थिति")],
        ] as [typeof UserRound, string][])),
    [Ellipsis, t("Actions", "विकल्प")],
  ];
  return (
    <tr className="memberHead">
      {columns.map(([Icon, label]) => (
        <th key={label} scope="col">
          <span>
            <Icon aria-hidden="true" />
            {label}
          </span>
        </th>
      ))}
    </tr>
  );
}

function RenewalCell({
  info,
  start,
  showDate = true,
}: {
  showDate?: boolean;
  info: ReturnType<typeof validity>;
  start: string;
}) {
  if (!info)
    return (
      <span className="unknownDates">{t("Check dates", "तारीख जाँचें")}</span>
    );
  const { renewal, left: d, percent, tone, total, future } = info;
  const Icon = {
    expired: AlertCircle,
    due: AlarmClock,
    urgent: Clock,
    upcoming: CalendarClock,
    active: CalendarDays,
    healthy: CalendarCheck,
  }[tone as "expired" | "due" | "urgent" | "upcoming" | "active" | "healthy"];
  const label =
    d < 0
      ? t(
          "Expired · " + -d + (d === -1 ? " day ago" : " days ago"),
          -d + " दिन पहले समाप्त",
        )
      : d === 0
        ? t("Renew Today", "आज रिन्यू करें")
        : d === 1
          ? t("Expires Tomorrow", "कल समाप्त")
          : t(d + " days left", d + " दिन बाकी");
  const desc = future
    ? t("Starts ", "शुरू ") + date(start)
    : t(
        Math.max(0, d) + " of " + total + " days remaining",
        total + " में से " + Math.max(0, d) + " दिन बाकी",
      );
  return (
    <div className={"validity band-" + tone} title={desc}>
      {showDate && (
        <time dateTime={renewal}>
          <CalendarDays aria-hidden="true" />
          {date(renewal)}
        </time>
      )}
      <span className="countdown">
        <Icon aria-hidden="true" />
        {future && !showDate ? desc : label}
      </span>
      <progress
        max={100}
        value={percent}
        aria-label={t("Membership validity remaining", "सदस्यता की बची अवधि")}
        aria-valuetext={desc}
      />
    </div>
  );
}

function MembershipBadge({ daysLeft: d }: { daysLeft: number }) {
  const [tone, label, Icon] = !Number.isFinite(d)
    ? (["free", t("Check dates", "तारीख जाँचें"), AlertCircle] as const)
    : d < 0
      ? ([
          "expired",
          t("Expired Membership", "सदस्यता समाप्त"),
          AlertCircle,
        ] as const)
      : d === 0
        ? (["today", t("Due Today", "आज रिन्यू करें"), AlarmClock] as const)
        : d <= 7
          ? (["soon", t("Expiring Soon", "जल्द समाप्त"), CalendarClock] as const)
          : ([
              "valid",
              t("Active Membership", "सक्रिय सदस्यता"),
              UserRoundCheck,
            ] as const);
  return (
    <span className={"accountBadge membershipBadge " + tone}>
      <Icon aria-hidden="true" />
      {label}
    </span>
  );
}

function PaymentBadge({ kind }: { kind: FeeState }) {
  const Icon = {
    paid: BadgeCheck,
    partial: ChartPie,
    unpaid: Wallet,
    free: CreditCard,
  }[kind];
  return (
    <span className={"accountBadge paymentBadge " + kind}>
      <Icon aria-hidden="true" />
      {stateLabel(kind)}
    </span>
  );
}

function MemberStatus({
  record,
  remainingDays: d,
}: {
  record: Member;
  remainingDays: number;
}) {
  const owed = memberBalance(record),
    kind = accountState(record);
  const expired = d < 0,
    pendingStart = last(record).start > now;
  const paid = kind === "free" ? stateLabel(kind) : t("Plan paid", "फ़ीस मिली");
  const title = owed
    ? money(owed) + t(" Outstanding", " बाकी")
    : expired
      ? renewalRequired()
      : d <= 3 || pendingStart
        ? paid
        : kind === "free"
          ? t("Active · No fee", "सक्रिय · निःशुल्क")
          : t("Active · Paid", "सक्रिय · फ़ीस मिली");
  const Icon = owed ? Wallet : expired ? RefreshCw : Check;
  return (
    <div
      className={
        "memberStatus planStatus " +
        (owed || expired
          ? "urgent"
          : d <= 3 || pendingStart
            ? "neutral"
            : "current")
      }
    >
      <strong>
        <Icon aria-hidden="true" />
        {title}
      </strong>
      {expired ? (
        <small className={owed ? "urgent" : undefined}>
          {owed
            ? renewalRequired()
            : kind === "free"
              ? paid
              : t("Previous plan paid", "पिछली फ़ीस मिली")}
        </small>
      ) : owed > 0 ? (
        <small>{stateLabel(kind)}</small>
      ) : null}
      {pendingStart && (
        <small>
          {t("Starts ", "शुरू ")}
          {date(last(record).start)}
        </small>
      )}
    </div>
  );
}

function PlanStatus({
  period,
  showAmount = true,
  account,
}: {
  period: Period;
  account?: Member;
  showAmount?: boolean;
}) {
  const kind = account ? accountState(account) : paymentState(period),
    due = account ? memberBalance(account) : balance(period);
  return (
    <div className={"planStatus " + kind}>
      <span className="feeLabel">
        <StateMark kind={kind} />
        {stateLabel(kind)}
      </span>
      {showAmount && due > 0 && (
        <small className="owing">
          {money(due)} {t("due", "बाकी")}
        </small>
      )}
    </div>
  );
}
// This label describes only the instant the receipt was issued.
function ReceiptState({ row }: { row: Period }) {
  return (
    <small className={"receiptState " + (row.remaining ? "partial" : "paid")}>
      {!row.fee
        ? stateLabel("free")
        : row.remaining
          ? t("Balance then ", "तब बाकी ") + money(row.remaining)
          : t("Settled", "पूरा भुगतान")}
    </small>
  );
}
function badge(d: number) {
  return (
    <span className={"badge " + (d < 0 ? "red" : d <= 7 ? "gold" : "green")}>
      {d === 0
        ? t("Renew today", "आज रिन्यू करें")
        : d < 0
          ? t("Expired · " + -d + "d", -d + " दिन पहले समाप्त")
          : Math.abs(d) +
            t(Math.abs(d) === 1 ? " day" : " days", " दिन") +
            t(" left", " बाकी")}
    </span>
  );
}
function LocalImage({ src, id, ...props }: any) {
  const [image, load] = state("");
  useEffect(() => {
    let active = true;
    if (src === "local")
      ipc("photo", id).then((v: string) => {
        if (active) load(v);
      });
    return () => {
      active = false;
    };
  }, [src, id, revision]);
  return <img {...props} src={(src === "local" ? image : src) || undefined} />;
}
let revision = 0;
function Face({ m, large = false, zoom }: any) {
  return (
    <button
      type="button"
      className={"face " + (large ? "large" : "")}
      title={m.name}
      aria-label={
        (m.photo
          ? t("View photo", "फ़ोटो देखें")
          : t("View profile", "प्रोफ़ाइल देखें")) +
        " · " +
        m.name
      }
      onClick={(e) => {
        e.stopPropagation();
        zoom(m);
      }}
    >
      {m.photo ? (
        <LocalImage id={m.id} loading="lazy" src={m.photo} alt={m.name} />
      ) : (
        m.name
          .split(" ")
          .slice(0, 2)
          .map((x: string) => x[0])
          .join("")
          .toUpperCase()
      )}
    </button>
  );
}
function Photo({ src, change, id }: any) {
  const file = useRef<HTMLInputElement>(null),
    [img, set] = state<HTMLImageElement>(),
    [vals, move] = state([1, 50, 50]);
  async function load(f: File) {
    if (!f) return;
    try {
      if (
        !["image/jpeg", "image/png", "image/webp"].includes(f.type) ||
        f.size > 12582912
      )
        throw Error();
      let a = new Image();
      a.src = URL.createObjectURL(f);
      try {
        await a.decode();
      } finally {
        URL.revokeObjectURL(a.src);
      }
      if (a.width * a.height > 65000000) throw Error();
      set(a);
      crop(a, [1, 50, 50]);
    } catch {
      alert(
        t(
          "Choose JPG, PNG or WebP up to 12 MB",
          "12 MB तक JPG, PNG या WebP चुनें",
        ),
      );
    }
  }
  function crop(a: HTMLImageElement, v: number[]) {
    move(v);
    let c = document.createElement("canvas");
    c.width = c.height = 480;
    let g = c.getContext("2d")!,
      w = Math.min(a.width, a.height) / v[0];
    g.fillStyle = "white";
    g.fillRect(0, 0, 480, 480);
    g.drawImage(
      a,
      ((a.width - w) * v[1]) / 100,
      ((a.height - w) * v[2]) / 100,
      w,
      w,
      0,
      0,
      480,
      480,
    );
    change(c.toDataURL("image/jpeg", 0.88));
  }
  return (
    <div
      className="photo flex"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        load(e.dataTransfer.files[0]);
      }}
    >
      {src ? (
        <LocalImage id={id} className={img ? "crop" : "large"} src={src} />
      ) : (
        <div className="face large">
          <Camera />
        </div>
      )}
      <div>
        <div className="flex">
          <button type="button" onClick={() => file.current?.click()}>
            {src ? t("Replace", "बदलें") : t("Upload photo", "फोटो लगाएँ")}
          </button>
          {src && (
            <button
              type="button"
              onClick={() => {
                set(undefined);
                change("");
              }}
            >
              {t("Remove", "हटाएँ")}
            </button>
          )}
        </div>
        <small>
          {t("or drop a JPG, PNG or WebP here", "या यहाँ JPG, PNG या WebP डालें")}
        </small>
        <input
          hidden
          type="file"
          ref={file}
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            load(e.target.files![0]);
            e.target.value = "";
          }}
        />
        {img &&
          [
            t("Zoom", "ज़ूम"),
            t("Horizontal", "दाएँ-बाएँ"),
            t("Vertical", "ऊपर-नीचे"),
          ].map((k, i) => (
            <label key={k}>
              {k}
              <input
                type="range"
                min={i ? 0 : 1}
                max={i ? 100 : 4}
                step={i ? 1 : 0.01}
                value={vals[i]}
                onChange={(e) => crop(img, vals.with(i, +e.target.value))}
              />
            </label>
          ))}
      </div>
    </div>
  );
}
function receiptMoney(n: number) {
  return (
    "₹" +
    (n / 100).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}
function ReceiptPaper({
  s,
  m,
  h,
  number,
  size,
}: {
  s: SettingsData;
  m: Member;
  h: Period;
  number: string;
  size: string;
}) {
  const discount = h.discount || 0,
    prior = h.fee - h.remaining! - h.amount!,
    renew = end(h);
  const entry = (label: string, value: string) => (
    <div>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
  const status = h.remaining
    ? t("Partially paid", "आंशिक भुगतान")
    : t("Paid in full", "पूरा भुगतान");
  return (
    <section className={"paper size" + size}>
      <div className="receiptHead">
        <div className="receiptGym">
          {s.logo && <img src={s.logo} alt="" />}
          <div>
            <h2>{s.gym}</h2>
            {s.address && <div>{s.address}</div>}
            {s.mobile && (
              <div>
                {t("Contact", "संपर्क")} · {s.mobile}
              </div>
            )}
          </div>
        </div>
        <div className="receiptId">
          <strong>{t("Fee receipt", "फ़ीस की रसीद")}</strong>
          <b>{number}</b>
          <div>
            {t("Payment date", "भुगतान की तारीख")} · {date(h.paid)}
          </div>
        </div>
      </div>
      <div className="receiptFields">
        {entry(t("Member name", "सदस्य का नाम"), m.name)}
        {entry(t("Member ID", "सदस्य ID"), m.id)}
        {entry(
          t("Mobile", "मोबाइल"),
          m.phone.length === 4 ? "•••••• " + m.phone : m.phone || "—",
        )}
      </div>
      <div className="receiptPlan">
        <h3>
          {t("Membership period", "सदस्यता अवधि")} <b>{term(h.months)}</b>
        </h3>
        <div className="receiptFields">
          {entry(t("Start date", "शुरू की तारीख"), date(h.start))}
          {entry(t("Expiry date", "अंतिम तारीख"), date(shift(renew, -1)))}
          {entry(t("Next renewal", "अगला रिन्यूअल"), date(renew))}
        </div>
      </div>
      <div className="receiptAmounts">
        <div className="receiptHero">
          <span>{t("Amount received", "मिली राशि")}</span>
          <strong>{receiptMoney(h.amount!)}</strong>
          <div>
            {t("Payment method", "भुगतान का तरीका")} · <b>{way(h.method)}</b>
          </div>
          <div>
            {t("Status", "स्थिति")} · <b>{status}</b>
          </div>
        </div>
        <div className="receiptMath">
          {entry(t("Total fees", "कुल फ़ीस"), receiptMoney(h.fee + discount))}
          {entry(t("Discount", "छूट"), receiptMoney(discount))}
          {prior > 0 &&
            entry(t("Previously paid", "पहले जमा"), receiptMoney(prior))}
          {entry(
            t("Outstanding balance", "बाकी राशि"),
            receiptMoney(h.remaining!),
          )}
        </div>
      </div>
      <div className="receiptFoot">
        <div>
          {s.terms && (
            <>
              <b>{t("Terms & conditions", "नियम और शर्तें")}</b>
              <div className="terms">{s.terms}</div>
            </>
          )}
        </div>
        <div className="signed">
          {s.signature && <img src={s.signature} alt="" />}
          <b>{s.signer}</b>
          <div>{t("Authorized signature", "अधिकृत हस्ताक्षर")}</div>
        </div>
      </div>
    </section>
  );
}
type Activity = { action: string; at: string; member: string | null };
const shortMonth = (day: string) =>
  new Date(day).toLocaleDateString(hi ? "hi-IN" : "en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const percent = (n: number) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: 1 }) + "%";
function PaymentRing({
  mix,
  total,
}: {
  mix: ReturnType<typeof report>["mix"];
  total: number;
}) {
  let offset = 0;
  return (
    <svg className="donut" viewBox="0 0 120 120" aria-hidden="true">
      <circle
        cx="60"
        cy="60"
        r="49"
        stroke="var(--edge)"
        strokeWidth="13"
        fill="none"
      />
      {mix.map((x) => {
        const start = offset;
        offset += x.share;
        return (
          <circle
            key={x.method}
            className={methodStyle(x.method).color}
            cx="60"
            cy="60"
            r="49"
            fill="none"
            pathLength={100}
            stroke="var(--ink)"
            strokeWidth="13"
            strokeDasharray={x.share + " " + (100 - x.share)}
            strokeDashoffset={-start}
            transform="rotate(-90 60 60)"
          />
        );
      })}
      <text x="60" y="58">
        {total}
      </text>
      <text x="60" y="74">
        {t("Receipts", "रसीदें")}
      </text>
    </svg>
  );
}
function ActivityList({ book }: { book: Book }) {
  const titles: Record<string, string> = {
    add: t("Member added", "सदस्य जोड़ा"),
    edit: t("Profile updated", "प्रोफ़ाइल बदली"),
    renew: t("Membership renewed", "सदस्यता रिन्यू हुई"),
    collect: t("Payment recorded", "भुगतान दर्ज हुआ"),
    removePayment: t("Payment removed", "भुगतान हटाया गया"),
    archive: t("Member archived", "सदस्य संग्रह में"),
    deleted: t("Member deleted", "सदस्य हटाया"),
    live: t("Member restored", "सदस्य वापस आया"),
    settings: t("Settings updated", "सेटिंग्स बदलीं"),
    restore: t("Register restored or imported", "रजिस्टर रिस्टोर या आयात हुआ"),
    undo: t("Change undone", "बदलाव वापस हुआ"),
    remove: t("Register cleaned", "रजिस्टर की सफ़ाई हुई"),
  };
  return (
    <article className="activity pad">
      <h2>
        <History />
        {t("Recent activity", "हाल की गतिविधि")}
      </h2>
      {!book.events.length && (
        <p>{t("Saved changes will appear here.", "सेव किए बदलाव यहाँ दिखेंगे।")}</p>
      )}
      {book.events.slice(0, 5).map((x, i) => (
        <div className={"event " + x.action} key={x.at + x.action + i}>
          <span>
            {titles[x.action] || x.action}{" "}
            {x.member && (
              <b>
                {" "}
                · {book.ms.find((m) => m.id === x.member)?.name || x.member}
              </b>
            )}
          </span>
          <small>
            {new Date(x.at.replace(" ", "T") + "Z").toLocaleString(
              hi ? "hi-IN" : "en-IN",
              {
                timeZone: "Asia/Kolkata",
                day: "numeric",
                month: "short",
                hour: "numeric",
                minute: "2-digit",
              },
            )}
          </small>
        </div>
      ))}
    </article>
  );
}
function Distribution({ all }: { all: Member[] }) {
  return (
    <article className="pad distribution">
      <h2>
        <ChartPie />
        {t("Membership plans", "सदस्यता प्लान")}
      </h2>
      {!all.length && (
        <p>
          {t(
            "Add members to see plan distribution.",
            "प्लान का विवरण देखने के लिए सदस्य जोड़ें।",
          )}
        </p>
      )}
      {distribution(all).map(({ months, count }) => (
        <div className="planRow" key={months}>
          <span>{term(months)}</span>
          <div className="track">
            <div style={{ width: (count / all.length) * 100 + "%" }} />
          </div>
          <b>{count}</b>
          <small>{percent((count / all.length) * 100)}</small>
        </div>
      ))}
    </article>
  );
}
function RenewalCalendar({
  all,
  showMember,
}: {
  all: Member[];
  showMember: (r: Member) => void;
}) {
  const [selected, set] = state(now);
  const first = selected.slice(0, 7) + "-01",
    start = shift(first, -new Date(first).getUTCDay());
  const byDate = React.useMemo(() => {
    const groups = new Map<string, Member[]>();
    for (const member of all) {
      const day = due(member);
      if (!groups.has(day)) groups.set(day, []);
      groups.get(day)!.push(member);
    }
    return groups;
  }, [all]);
  const bucket = (day: string) => byDate.get(day) || [];
  const list = bucket(selected);
  return (
    <article className="calendar">
      <div>
        <div className="spread">
          <button
            aria-label={t("Previous month", "पिछला महीना")}
            onClick={() => set(end({ start: first, anchor: 1, months: -1 }))}
          >
            <ChevronLeft />
          </button>
          <b>{shortMonth(first)}</b>
          <button className="bare" onClick={() => set(now)}>
            {t("Today", "आज")}
          </button>
          <button
            aria-label={t("Next month", "अगला महीना")}
            onClick={() => set(end({ start: first, anchor: 1, months: 1 }))}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="days">
          {Array.from({ length: 7 }, (_, i) => (
            <small key={i}>
              {new Date(shift(start, i)).toLocaleDateString(
                hi ? "hi-IN" : "en-GB",
                { weekday: "short", timeZone: "UTC" },
              )}
            </small>
          ))}
          {Array.from({ length: 42 }, (_, i) => {
            const day = shift(start, i),
              count = bucket(day).length;
            return day.slice(0, 7) !== first.slice(0, 7) ? (
              <span key={day} />
            ) : (
              <button
                aria-pressed={selected === day}
                aria-label={date(day) + " · " + count}
                onClick={() => set(day)}
                key={day}
              >
                {+day.slice(-2)}
                {count > 0 && (
                  <em
                    className={
                      day < now ? "red" : day === now ? "gold" : "blue"
                    }
                  >
                    {count}
                  </em>
                )}
              </button>
            );
          })}
        </div>
        <div className="legend">
          <span className="red">{t("Overdue", "समाप्त")}</span>
          <span className="gold">{t("Due today", "आज देय")}</span>
          <span className="blue">{t("Upcoming", "आगामी")}</span>
        </div>
      </div>
      <div className="dayList">
        <h2>
          {date(selected)} <em>{list.length}</em>
        </h2>
        {list.map((m) => (
          <button className="spread" key={m.id} onClick={() => showMember(m)}>
            <span>
              {m.name}
              <small>
                {m.id} · {term(last(m).months)}
              </small>
            </span>
            {badge(days(selected, now))}
          </button>
        ))}
        {!list.length && (
          <p>
            {t("No renewals due on this date.", "इस तारीख को कोई रिन्यूअल नहीं।")}
          </p>
        )}
      </div>
    </article>
  );
}
function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        d="M3.6 17.1a9.9 9.9 0 1 1 3.6 3.5L2 22z"
      />
      <path d="M8.1 6.6c.4-.1.8 0 .95.4l1.1 2.5c.13.31.06.55-.13.8l-.84 1.03c-.14.17-.12.33 0 .53a8.3 8.3 0 0 0 3.94 3.37c.23.1.43.06.57-.12l1.09-1.37c.18-.23.42-.27.72-.14l2.48 1.17c.27.13.38.26.35.6-.08 1.43-1.17 2.55-2.71 2.72-1.14.13-3.1-.56-4.72-1.62-2.03-1.33-4.6-4.15-4.63-6.6-.02-1.46.96-3.17 1.83-3.27Z" />
    </svg>
  );
}

function WhatsAppDraft({
  member,
  book,
  preferred,
  run,
  edited,
  resetError,
  error,
}: {
  member: Member;
  book: Book;
  preferred?: string;
  run: (a: string, x: any) => Promise<void>;
  edited: () => void;
  resetError: () => void;
  error: string;
}) {
  const [day] = state(now);
  const {
    owed,
    left,
    payments,
    kinds,
  }: {
    owed: number;
    left: number;
    payments: (Period & { amount: number; receipt: string })[];
    kinds: string[];
  } = React.useMemo(() => reminderContext(member, day), [member, day]);
  const number = whatsappNumber(member.phone);
  const [paymentId, setPaymentId] = state(
    () =>
      payments.find((h) => h.receipt === preferred)?.receipt ||
      payments[0]?.receipt,
  );
  const [kind, setKind] = state<string>(() =>
    preferred && paymentId === preferred
      ? "confirmation"
      : kinds[0] || "custom",
  );
  const [edits, setEdits] = state<Record<string, string>>({});
  const row = payments.find((h) => h.receipt === paymentId);
  const key = kind === "confirmation" ? paymentId! : kind;
  const gym = book.s.gym,
    name = member.name,
    plan = last(member),
    renewalDay = date(due(member)),
    validThrough = date(shift(due(member), -1));
  const labels: Record<string, string> = {
    welcome: t("Welcome", "स्वागत संदेश"),
    confirmation: t("Payment confirmation", "भुगतान की पुष्टि"),
    pending: t("Pending payment", "बाकी फ़ीस की याद दिलाएँ"),
    renew:
      left === 0
        ? t("Renewal due today", "आज रिन्यूअल है")
        : t("Upcoming renewal", "आने वाला रिन्यूअल"),
    expired: t("Expired membership", "सदस्यता समाप्त"),
  };
  function template() {
    switch (kind) {
      case "welcome":
        return t(
          `Welcome to ${gym}, ${name}! Your member ID is ${member.id}. Your ${plan.months}-month membership runs from ${date(plan.start)} through ${validThrough}. See you at the gym!`,
          `${name}, ${gym} में आपका स्वागत है! आपकी सदस्य आईडी ${member.id} है। आपकी ${term(plan.months)} की सदस्यता ${date(plan.start)} से ${validThrough} तक मान्य है।`,
        );
      case "pending":
        return t(
          `Hello ${name}, your outstanding balance at ${gym} is ${money(owed)}. Please pay the balance when you visit. If you’ve already paid, please let us know. Thank you!`,
          `नमस्ते ${name}, ${gym} में आपकी कुल ${money(owed)} फ़ीस बाकी है। कृपया अगली बार जिम आने पर जमा करें। अगर आपने भुगतान कर दिया है तो हमें बताएँ। धन्यवाद!`,
        );
      case "confirmation":
        if (!row) return "";
        return t(
          `Hello ${name}, we received ${money(row.amount)} on ${date(row.paid)} at ${gym} for the plan starting ${date(row.start)}. Receipt ${receiptNoFor(row)}. Your current total balance is ${money(owed)}. Thank you!`,
          `नमस्ते ${name}, ${gym} में ${date(row.start)} से शुरू होने वाले प्लान के लिए ${date(row.paid)} को ${money(row.amount)} मिले। रसीद ${receiptNoFor(row)}। अभी कुल बकाया ${money(owed)} है। धन्यवाद!`,
        );
      case "renew":
        return t(
          `Hello ${name}, your ${gym} membership is due for renewal ${left === 0 ? "today (" + renewalDay + ")" : "on " + renewalDay}. Please let us know if you’d like to renew.`,
          `नमस्ते ${name}, ${gym} में आपकी सदस्यता का रिन्यूअल ${left === 0 ? "आज (" + renewalDay + ")" : renewalDay + " को"} है। रिन्यू कराने के लिए कृपया हमें बताएँ।`,
        );
      case "expired":
        return t(
          `Hello ${name}, your ${gym} membership was valid through ${validThrough} and has expired. Please contact us if you’d like to renew.`,
          `नमस्ते ${name}, ${gym} में आपकी सदस्यता ${validThrough} तक मान्य थी और अब समाप्त हो गई है। रिन्यू कराने के लिए कृपया हमसे संपर्क करें।`,
        );
      default:
        return "";
    }
  }
  const message = edits[key] ?? template();
  const blocked = !number
    ? t(
        "Add a valid Indian mobile number in Edit Member, or copy this draft.",
        "सदस्य का विवरण बदलकर सही भारतीय मोबाइल नंबर जोड़ें या संदेश कॉपी करें।",
      )
    : day !== now
      ? t(
          "The date changed. Reopen the draft to refresh it.",
          "तारीख बदल गई है। संदेश फिर से खोलें।",
        )
      : "";
  return (
    <>
      {kinds.length > 0 && (
        <label>
          {t("Message type", "संदेश का प्रकार")}
          <select
            className="draftKind"
            value={kind}
            onChange={(e) => {
              resetError();
              setKind(e.target.value);
            }}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === "confirmation" && payments.length > 1 && (
        <label>
          {t("Recorded payment", "दर्ज भुगतान")}
          <select
            className="draftReceipt"
            value={paymentId}
            onChange={(e) => {
              resetError();
              setPaymentId(e.target.value);
            }}
          >
            {payments.map((h) => (
              <option key={h.receipt} value={h.receipt}>
                {date(h.paid)} · {money(h.amount)} · {receiptNoFor(h)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {t("Review and edit", "संदेश जाँचें और बदलें")}
        <textarea
          rows={5}
          maxLength={3000}
          value={message}
          onChange={(e) => {
            edited();
            setEdits({ ...edits, [key]: e.target.value });
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <p id="chatHint">
        {number &&
          book.ms.some(
            (r) => r.id !== member.id && r.phone === member.phone,
          ) && (
            <strong>
              {t(
                "Shared number. Check the recipient before sending. ",
                "यह नंबर साझा है। भेजने से पहले प्राप्तकर्ता जाँचें। ",
              )}
            </strong>
          )}
        {blocked ||
          t(
            "Check +" + number + " in WhatsApp. Only you can press Send.",
            "WhatsApp में +" + number + " की चैट जाँचें। संदेश भेजने के लिए खुद ‘भेजें’ दबाएँ।",
          )}
      </p>
      <div className="flex">
        <button
          className="primary openChat"
          aria-describedby="chatHint"
          disabled={!!blocked || !message.trim()}
          onClick={() =>
            run("openWhatsApp", { id: member.id, number, message, day })
          }
        >
          <WhatsAppIcon />
          {t("Open in WhatsApp", "WhatsApp में खोलें")}
        </button>
        <button
          className="copyDraft"
          disabled={!message.trim()}
          onClick={() => run("copyDraft", message)}
        >
          <Copy />
          {t("Copy draft", "संदेश कॉपी करें")}
        </button>
      </div>
    </>
  );
}
function MonthReport({
  book,
  financial,
  run,
}: {
  book: Book;
  financial: ReturnType<typeof report>;
  run: (a: string, x: any) => void;
}) {
  const [month, set] = state(now.slice(0, 7)),
    s = book.s;
  const data = businessMonth(book.ms, financial.ledger, month, now);
  const title = t("Monthly business report", "मासिक व्यवसाय रिपोर्ट");
  const summary: [string, number, boolean][] = [
    [t("Collected", "कुल वसूली"), data.collected, true],
    [t("Receipts", "रसीदें"), data.items.length, false],
    [t("Previous month", "पिछला महीना"), data.previous, true],
    [t("Joined", "नए सदस्य"), data.newMembers, false],
    [t("Renewals started", "रिन्यूअल शुरू"), data.renewals, false],
    [t("Plan discounts", "प्लान छूट"), data.discounts, true],
  ];
  const csv = [
    [s.gym, month, title],
    ...summary.map(([k, v, rupees]) => [
      k,
      rupees ? (v / 100).toFixed(2) : String(v),
    ]),
    ...data.mix.map((x) => [way(x.method), (x.amount / 100).toFixed(2)]),
    [],
    [
      t("Receipt", "रसीद"),
      t("Date", "तारीख"),
      "ID",
      t("Member", "सदस्य"),
      t("Method", "तरीका"),
      t("Plan", "प्लान"),
      "INR",
    ],
    ...data.items.map(
      ({ h, r }: { h: Period & { amount: number }; r: Member }) => [
        receiptNoFor(h),
        h.paid,
        r.id,
        r.name,
        way(h.method),
        term(h.months),
        (h.amount / 100).toFixed(2),
      ],
    ),
  ];
  return (
    <>
      <div className="reportSelect">
        <label>
          {t("Report month", "रिपोर्ट का महीना")}
          <input
            type="month"
            value={month}
            min="0001-01"
            max={now.slice(0, 7)}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                set(e.target.value);
            }}
          />
        </label>
      </div>
      <section className="paper businessReport">
        <div className="receiptHead">
          <div className="receiptGym">
            {s.logo && <img src={s.logo} />}
            <div>
              <h2>{s.gym}</h2>
              {s.address}
            </div>
          </div>
          <div className="receiptId">
            <strong>{shortMonth(month + "-01")}</strong>
            {title}
          </div>
        </div>
        <p>
          {t("Generated", "तैयार किया")} · {date(now)}{" "}
          {month === now.slice(0, 7) && t(" · Month to date", " · आज तक")}
        </p>
        <div className="reportGrid">
          {summary.map(([key, value, currency]) => (
            <div key={key}>
              <small>{key}</small>
              <b>{currency ? receiptMoney(value) : value}</b>
            </div>
          ))}
        </div>
        <h3>{t("Collections by method", "तरीके के अनुसार वसूली")}</h3>
        {data.mix.map((x) => (
          <div className="spread line" key={x.method}>
            {way(x.method)}
            <b>{receiptMoney(x.amount)}</b>
          </div>
        ))}
        <h3>{t("Daily collections", "दैनिक वसूली")}</h3>
        <div className="dailyReport">
          {Array.from({ length: 31 }, (_, i) => shift(month + "-01", i))
            .filter((day) => day.startsWith(month) && day <= now)
            .map((day) => (
              <div key={day}>
                <span>{day.slice(-2)}</span>
                {money(data.byDay[day] || 0)}
              </div>
            ))}
        </div>
        <p>
          {t(
            "Collections use payment dates. Renewals and discounts use plan start dates. CSV includes individual receipts.",
            "वसूली भुगतान तारीख के अनुसार है। रिन्यूअल और छूट प्लान की शुरुआत के अनुसार हैं। CSV में हर रसीद है।",
          )}
        </p>
      </section>
      <footer>
        <button onClick={() => run("csv", { report: month, rows: csv })}>
          <Download />
          CSV
        </button>
        <button
          className="primary"
          onClick={() => run("pdf", { number: "Report-" + month, size: "A4" })}
        >
          <Download />
          {t("Save as PDF", "PDF सेव करें")}
        </button>
      </footer>
    </>
  );
}
function Figure({ value }: { value: number }) {
  return (
    <span key={value} className="figure">
      {money(value)}
    </span>
  );
}
const receiptNoFor = (h: Period) =>
  "R-" + h.receipt?.replaceAll("-", "").slice(0, 10).toUpperCase();
const methodStyle = (method: string) =>
  ({
    Cash: { Icon: Banknote, color: "cash" },
    UPI: { Icon: QrCode, color: "upi" },
    Bank: { Icon: Landmark, color: "bank" },
    Other: { Icon: Wallet, color: "other" },
  })[method]!;
function Method({ method }: { method: string }) {
  const { Icon, color } = methodStyle(method);
  return (
    <span className={"method " + color}>
      <Icon />
      {way(method)}
    </span>
  );
}
function FinanceOverview({
  data,
  onDebt,
  onRange,
  onBucket,
  onReport,
}: {
  data: ReturnType<typeof report>;
  onDebt: () => void;
  onRange: (range: number) => void;
  onReport: () => void;
  onBucket: (from: string, to: string) => void;
}) {
  const [weekly, setWeekly] = state(false);
  const buckets = weekly ? data.daily : data.monthly;
  const peak = Math.max(...buckets.map((x) => x.amount));
  const short = (d: string, options: Intl.DateTimeFormatOptions) =>
    new Date(d).toLocaleDateString(hi ? "hi-IN" : "en-GB", {
      ...options,
      timeZone: "UTC",
    });
  const monthLabel = short(now, { month: "long", year: "numeric" });
  const cards = [
    {
      label: t("Today's collection", "आज की वसूली"),
      value: data.today,
      context: date(now),
      Icon: Wallet,
      tone: "green",
    },
    {
      label: t("Monthly revenue", "मासिक आय"),
      value: data.month,
      context: monthLabel,
      Icon: CalendarDays,
      tone: "green",
    },
    {
      label: t("Lifetime collection", "अब तक कुल वसूली"),
      value: data.lifetime,
      context:
        t("All time", "अब तक") +
        " · " +
        data.ledger.length +
        " " +
        t("receipts", "रसीदें"),
      Icon: Landmark,
      tone: "blue",
    },
    {
      label: t("Outstanding fees", "बाकी फ़ीस"),
      value: data.outstanding,
      context:
        data.pending +
        " " +
        t(data.pending === 1 ? "member" : "members", "सदस्य"),
      Icon: Clock3,
      tone: "gold",
    },
  ];
  const start = buckets[0].start;
  return (
    <>
      <div className="financeCards">
        {cards.map(({ label, value, context, Icon, tone }, i) => {
          const body = (
            <>
              <span className={"tile " + tone}>
                <Icon />
              </span>
              <span className="metricLabel">{label}</span>
              <strong className={value >= 1e9 ? "largeValue" : ""}>
                <Figure value={value} />
              </strong>
              <small>
                {context}
                <ArrowRight />
              </small>
            </>
          );
          return (
            <button
              className={
                "metric " + (i === 3 ? "outstanding" : i < 2 ? "earned" : "")
              }
              key={label}
              title={
                i === 3
                  ? t("View pending balances", "बकाया देखें")
                  : t("View transactions", "लेनदेन देखें")
              }
              onClick={i === 3 ? onDebt : () => onRange([1, 3, 0][i])}
            >
              {body}
            </button>
          );
        })}
      </div>
      <div className="periodStrip">
        <span>
          {t("This week", "इस सप्ताह")} <b>{money(data.week)}</b>
        </span>
        <span>
          {t("This year", "इस साल")}{" "}
          <b>
            <Figure value={data.year} />
          </b>
        </span>
        <span>
          {t(
            "This month so far vs full previous month",
            "इस महीने अब तक बनाम पूरा पिछला महीना",
          )}{" "}
          <b>{money(data.previous)}</b>
          {data.change !== null && (
            <em className={data.change < 0 ? "red" : "green"}>
              {data.change > 0 ? "+" : ""}
              {percent(data.change)}
            </em>
          )}
        </span>
        <button onClick={onReport}>
          <FileText />
          {t("Monthly report", "मासिक रिपोर्ट")}
        </button>
      </div>
      <div className="financialInsights">
        <article className="trend">
          <div className="spread">
            <div>
              <h2>{t("Revenue trend", "आय का रुझान")}</h2>
              <small>
                {weekly
                  ? short(start, { day: "numeric", month: "short" })
                  : short(start, { month: "short", year: "numeric" })}{" "}
                – {date(now)}
              </small>
            </div>
            <div className="timeSwitch">
              {[true, false].map((v) => (
                <button
                  key={+v}
                  aria-pressed={weekly === v}
                  onClick={() => setWeekly(v)}
                >
                  {v ? t("Weekly", "साप्ताहिक") : t("Monthly", "मासिक")}
                </button>
              ))}
            </div>
          </div>
          <div className="bars">
            {!peak ? (
              <p className="noRevenue">
                {t("No collections in this period", "इस अवधि में कोई वसूली नहीं")}
              </p>
            ) : (
              buckets.map(({ start, amount }, i) => {
                const finish = weekly
                  ? start
                  : buckets[i + 1]
                    ? shift(buckets[i + 1].start, -1)
                    : now;
                const caption = weekly
                  ? short(start, { day: "numeric", month: "short" })
                  : short(start, { month: "short" });
                const title =
                  (weekly
                    ? date(start)
                    : short(start, { month: "long", year: "numeric" })) +
                  " · " +
                  money(amount);
                return (
                  <button
                    key={start}
                    title={title}
                    aria-label={title}
                    onClick={() => onBucket(start, finish)}
                  >
                    <span className="barArea">
                      <span
                        className="column"
                        style={{
                          height: (peak ? (amount / peak) * 100 : 0) + "%",
                        }}
                      >
                        <b>
                          {amount >= 10000000
                            ? "₹" +
                              (amount / 100).toLocaleString("en-IN", {
                                notation: "compact",
                                maximumFractionDigits: 1,
                              })
                            : money(amount)}
                        </b>
                      </span>
                    </span>
                    <span>{caption}</span>
                  </button>
                );
              })
            )}
          </div>
        </article>
        <article className="mix">
          <div className="spread">
            <h2>{t("Payment methods", "भुगतान के तरीके")}</h2>
            <small>{t("All time", "अब तक")}</small>
          </div>
          <div className="mixBody">
            <PaymentRing mix={data.mix} total={data.ledger.length} />
            <div className="mixRows">
              {data.mix.map(({ method, share, amount }) => (
                <div
                  key={method}
                  className={"mixRow " + methodStyle(method).color}
                >
                  <div className="spread">
                    <Method method={method} />
                    <b>{money(amount)}</b>
                    <span>
                      {share.toLocaleString("en-IN", {
                        maximumFractionDigits: 1,
                      })}
                      %
                    </span>
                  </div>
                  <div className="track">
                    <div style={{ width: share + "%" }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </article>
      </div>
    </>
  );
}
function App({ initial }: { initial: Book }) {
  const [size, setSize] = state("A4"),
    [printing, setPrinting] = state(false);
  async function signature(file?: File) {
    if (!file) return;
    try {
      if (
        !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size > 12582912
      )
        throw Error();
      const img = await createImageBitmap(file);
      const scale = Math.min(1, 600 / img.width, 200 / img.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.close();
      if (
        dialog.current?.open &&
        dialog.current.querySelector(".signatureUpload")
      ) {
        dirty.current = true;
        const signature = canvas.toDataURL("image/jpeg", 0.94);
        write((current: any) => ({ ...current, signature }));
      }
    } catch {
      err(
        t(
          "Choose a JPG, PNG or WebP under 12 MB.",
          "12 MB तक JPG, PNG या WebP चुनें।",
        ),
      );
    }
  }
  const [calendar, setCalendar] = state(false),
    [b, update] = state(initial),
    [excelAction, setExcelAction] = state(""),
    [page, nav] = state(0),
    [fold, toggle] = state(false),
    [q, search] = state(""),
    [plan, filter] = state(0),
    [status, choose] = state(0),
    [feeFilter, setFeeFilter] = state<FeeState | "all">("all"),
    [order, sort] = state(0),
    [offset, skip] = state(0),
    [range, period] = state(0),
    [method, payBy] = state(""),
    [from, startAt] = state(now),
    [to, endAt] = state(now),
    [modal, show] = state(""),
    [id, focus] = state(""),
    [draft, write] = state<any>({}),
    [attempted, validateForm] = state(false),
    [justAdded, markAdded] = state(false),
    [error, err] = state(""),
    [toast, say] = state(""),
    [receipt, select] = state<Period>(),
    [zoom, enlarge] = state(""),
    [todayKey, refresh] = state(today()),
    [dark, system] = state(matchMedia("(prefers-color-scheme:dark)").matches);
  const busy = useRef(false),
    dirty = useRef(false),
    dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const { ms, s, excel } = b;
  const excelBusy = !!excelAction || excel.running;
  const excelDate = (at: string) =>
    new Date(at).toLocaleString(hi ? "hi-IN" : "en-IN", {
      dateStyle: "medium",
      timeStyle: "medium",
      timeZone: "Asia/Kolkata",
    }) + " IST";
  useEffect(() => {
    const sync = (e: Event) =>
      update((old) => ({
        ...old,
        excel: (e as CustomEvent<ExcelStatus>).detail,
      }));
    window.addEventListener("excel-status", sync);
    return () => window.removeEventListener("excel-status", sync);
  }, []);
  revision = b.rev;
  hi = s.hi;
  now = todayKey;
  document.documentElement.lang = hi ? "hi" : "en";
  const night = s.theme === "dark" || (s.theme === "system" && dark);
  const all = React.useMemo(() => ms.filter((m) => m.state === "live"), [ms]),
    m = ms.find((a) => a.id === id)!,
    p =
      m &&
      (modal === "collect"
        ? m.history.find((h) => h.start === draft.start) || last(m)
        : last(m));
  const labels = [
    t("Dashboard", "डैशबोर्ड"),
    t("Members", "सदस्य"),
    t("Payments", "भुगतान"),
    t("Renewals", "रिन्यूअल"),
    t("Backup & Restore", "बैकअप और रिस्टोर"),
    t("Settings", "सेटिंग्स"),
  ];
  const icons = [
    LayoutDashboard,
    Users,
    Wallet,
    RefreshCw,
    DatabaseBackup,
    Settings,
  ];
  const add = t("Add Member", "सदस्य जोड़ें"),
    renew = t("Renew", "रिन्यू करें"),
    collect = t("Collect Payment", "भुगतान लें"),
    edit = t("Edit Member", "विवरण बदलें"),
    profile = t("Member profile", "सदस्य प्रोफ़ाइल"),
    dailyBackupState = s.auto ? t("On", "चालू") : t("Off", "बंद"),
    totalFee = t("Total fee", "कुल फ़ीस"),
    paidAmount = t("Paid amount", "मिली राशि"),
    remaining = t("Remaining balance", "बाकी राशि"),
    next = t("Next due", "अगला रिन्यूअल"),
    joined = t("Joining date", "जुड़ने की तारीख"),
    name = t("Full name", "पूरा नाम"),
    phone = t("Mobile number", "मोबाइल नंबर"),
    start = t("Plan start", "प्लान शुरू"),
    fee = t("Plan fee", "प्लान शुल्क"),
    payment = t("Payment date", "भुगतान की तारीख"),
    mode = t("Payment method", "भुगतान का तरीका"),
    receiptTitle = t("Receipt", "रसीद"),
    save = t("Save changes", "सेव करें"),
    cancel = t("Cancel", "रद्द करें"),
    archive = t("Archive", "संग्रह करें"),
    remove = t("Delete", "हटाएँ"),
    restore = t("Restore", "वापस लाएँ"),
    address = t("Address", "पता"),
    notes = t("Notes", "नोट्स"),
    duration = t("Plan", "प्लान"),
    member = t("Member", "सदस्य"),
    amount = t("Amount", "राशि"),
    clear = t("Clear filters", "फ़िल्टर हटाएँ"),
    backup = t("Create backup", "बैकअप बनाएँ"),
    folder = t("Backup folder", "बैकअप फ़ोल्डर"),
    saved = t("Saved", "सेव हो गया");
  const discard = () =>
    !dirty.current ||
    confirm(t("Discard unsaved changes?", "बिना सेव किए बदलाव हटाएँ?"));
  function close() {
    if (busy.current || !discard()) return;
    if (modal === "restorePreview") void ipc("cancelRestore", {}, b.rev);
    dirty.current = false;
    show("");
    err("");
    enlarge("");
  }
  function go(i: number, st = 0) {
    nav(i);
    setCalendar(false);
    choose(st);
    setFeeFilter("all");
    filter(0);
    search("");
    skip(0);
    period(0);
    payBy("");
    sort(i === 1 ? 6 : 0);
    document.querySelector("main")?.scrollTo(0, 0);
  }
  function open(a: string, r?: Member, h?: Period, period?: Period) {
    dirty.current = false;
    say("");
    err("");
    validateForm(false);
    markAdded(false);
    show(a);
    focus(r?.id || "");
    select(h);
    dialog.current?.scrollTo(0, 0);
    const old = r && (a === "collect" ? period || openPlans(r)[0] : last(r)),
      months = old?.months || (plan > 0 ? plan : 1);
    write(
      a === "settings"
        ? structuredClone(s)
        : {
            preferred: a === "draft" ? receipt?.receipt : undefined,
            name: r?.name || "",
            photo: r?.photo || "",
            joined: r?.joined || now,
            phone: r?.phone || "",
            address: r?.address || "",
            notes: r?.notes || "",
            months,
            discount:
              a === "edit" || a === "collect" ? (old?.discount || 0) / 100 : 0,
            ...(a === "edit" && old
              ? {
                  start: old.start,
                  fee: (old.fee + (old.discount || 0)) / 100,
                  paid: old.paid,
                  method: old.method,
                  received: !!old.paid,
                }
              : {
                  start: old
                    ? a === "collect"
                      ? old.start
                      : renewal(old)
                    : now,
                  amount:
                    a === "collect" && old ? balance(old) / 100 : undefined,
                  fee:
                    (a === "collect"
                      ? (old?.fee || 0) + (old?.discount || 0)
                      : old
                        ? renewalPrice(old, s.fees)
                        : (s.fees[months] ?? 0)) / 100,
                  paid: now,
                  method: "Cash",
                  received: a === "add" ? undefined : true,
                }),
          },
    );
  }
  function change(v: any) {
    dirty.current = true;
    write({ ...draft, ...v });
    err("");
  }
  async function run(a: string, x: any = {}) {
    if (busy.current) return;
    busy.current = true;
    err("");
    if (a.startsWith("excel") || (a === "restore" && draft.excel))
      setExcelAction(a);
    try {
      if (a === "pdf" || a === "print") {
        setPrinting(true);
        await document.fonts.ready;
        await Promise.all(
          Array.from(
            document.querySelectorAll<HTMLImageElement>(".paper img"),
          ).map((i) => i.decode().catch(() => {})),
        );
      }
      const res = await ipc(a, x, b.rev);
      if (res.excelDone) {
        if (a === "excelExport")
          say(t("Excel backup verified and saved", "Excel बैकअप जाँचकर सेव हुआ"));
        return;
      }
      if (res.opened) {
        dirty.current = false;
        say(t("Check WhatsApp and press Send", "WhatsApp में जाँचें और खुद भेजें"));
        return;
      }
      if (res.copied) {
        dirty.current = false;
        say(t("Draft copied", "संदेश कॉपी हुआ"));
        return;
      }
      if (res.cancel) return;
      if (res.error) {
        if (a.startsWith("excel")) {
          const errors: Record<string, string> = {
            exists: t(
              "File already exists. Choose a new name.",
              "फ़ाइल पहले से है। दूसरा नाम चुनें।",
            ),
            version: t(
              "Unsupported backup version. Use the matching or a newer AG24 release.",
              "यह बैकअप संस्करण नहीं खुलता। सही या नया AG24 संस्करण इस्तेमाल करें।",
            ),
            workspace: t(
              "Choose a compatible AG24 register backup.",
              "इस रजिस्टर के लिए सही AG24 बैकअप चुनें।",
            ),
            size: t(
              "Workbook too large or invalid. Use the SQLite backup option.",
              "फ़ाइल बड़ी या अमान्य है। SQLite बैकअप विकल्प इस्तेमाल करें।",
            ),
            busy: t(
              "Wait for the current backup to finish.",
              "मौजूदा बैकअप पूरा होने दें।",
            ),
            image: t(
              "A photo or logo is damaged. Choose an intact copy.",
              "फ़ोटो या लोगो खराब है। सही कॉपी चुनें।",
            ),
          };
          err(
            errors[res.reason] ||
              (a === "excelImport"
                ? t(
                    "Cannot verify this workbook. Choose an original, unedited AG24 Excel backup.",
                    "फ़ाइल की जाँच विफल। बिना बदलाव वाला मूल AG24 Excel बैकअप चुनें।",
                  )
                : t(
                    "Excel operation failed. Check the drive, permissions and free space.",
                    "Excel का काम नहीं हुआ। ड्राइव, अनुमति और खाली जगह जाँचें।",
                  )),
          );
          return;
        }
        if (a === "openWhatsApp" || a === "copyDraft") {
          err(
            a === "openWhatsApp"
              ? t(
                  "Couldn’t open WhatsApp. Check the number or use Copy draft.",
                  "WhatsApp नहीं खुला। नंबर जाँचें या संदेश कॉपी करें।",
                )
              : t(
                  "Couldn’t copy. Select the message and press Ctrl+C.",
                  "कॉपी नहीं हुआ। संदेश चुनें और Ctrl+C दबाएँ।",
                ),
          );
          return;
        }
        err(
          a === "restore"
            ? t(
                "Restore stopped. Check the backup location and available space, then choose the backup again.",
                "रिस्टोर नहीं हुआ। बैकअप फ़ोल्डर और खाली जगह जाँचें, फिर बैकअप चुनें।",
              )
            : a === "reviewLast"
              ? t(
                  "Cannot open the last backup. Choose another verified copy.",
                  "पिछला बैकअप नहीं खुला। दूसरी जाँची हुई कॉपी चुनें।",
                )
              : a === "choose"
                ? t(
                    "Cannot read this backup. Check the file and register format.",
                    "बैकअप नहीं खुला। फ़ाइल और रजिस्टर का फ़ॉर्मेट जाँचें।",
                  )
                : a === "removePayment"
                  ? t(
                      "Payment kept. Check the backup folder and disk space, then reopen the receipt.",
                      "भुगतान नहीं हटा। बैकअप फ़ोल्डर और खाली जगह जाँचकर रसीद फिर खोलें।",
                    )
                  : a === "pdf" || a === "print"
                    ? t(
                        "Receipt output failed. Check the destination or printer.",
                        "रसीद नहीं निकली। फ़ोल्डर या प्रिंटर जाँचें।",
                      )
                    : res.duplicate
                      ? t(
                          "The mobile number changed in the register. Reopen the form and check it.",
                          "रजिस्टर में नंबर बदल गया है। फ़ॉर्म फिर से खोलकर जाँचें।",
                        )
                      : t(
                          "Could not save. Check dates, amounts, backup format and duplicate IDs.",
                          "सेव नहीं हुआ। तारीख, राशि, बैकअप और ID जाँचें।",
                        ),
        );
        return;
      }
      if (res.summary) {
        open("restorePreview");
        write(res.summary);
        return;
      }
      update(res);
      if (a === "removePayment") {
        open("removed");
        say(saved);
        return;
      }
      if (a === "print") {
        say(t("Sent to printer", "प्रिंटर को भेजा"));
        return;
      }
      if (a === "pdf" || a === "csv") {
        say(t("File saved", "फ़ाइल सेव हो गई"));
        return;
      }
      dirty.current = false;
      show("");
      say(
        a === "settings" && !modal
          ? ""
          : a === "backup"
            ? t("Backup saved", "बैकअप सेव हुआ")
            : saved,
      );
      if (["add", "renew", "collect", "edit"].includes(a)) {
        const r = res.ms.find(
          (r: Member) => r.id === (a === "add" ? "AG-" + b.seq : id),
        );
        if (a === "add") {
          go(1);
          if (plan) filter(base.includes(draft.months) ? draft.months : -1);
        }
        open("profile", r);
        markAdded(a === "add");
        say(saved);
        if (a !== "edit")
          select(
            transactions(
              a === "collect"
                ? r.history.find((h: Period) => h.start === x.periodStart)
                : last(r),
            ).at(-1),
          );
      }
    } finally {
      setExcelAction("");
      setPrinting(false);
      busy.current = false;
    }
  }
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme:dark)"),
      sync = () => system(mq.matches),
      stopWatching = watchDay(refresh);
    mq.addEventListener("change", sync);
    return () => {
      stopWatching();
      mq.removeEventListener("change", sync);
    };
  }, []);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => say(""), b.canUndo ? 11500 : 3000);
      return () => clearTimeout(timer);
    }
  }, [toast, b.rev]);
  useEffect(() => {
    if (modal || zoom) {
      dialog.current?.showModal();
      if (!zoom)
        dialog.current
          ?.querySelector<HTMLElement>(
            'input[name="name"],input[name="amount"],.plans .on,.postSave button,.renewGate button.primary,.draft select,.draft textarea',
          )
          ?.focus({ preventScroll: true });
    } else dialog.current?.close();
  }, [modal, zoom]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        dialog.current?.querySelector("form")?.requestSubmit();
      }
      if (modal || zoom) return;
      if (k === "k") {
        e.preventDefault();
        if (![1, 2, 3].includes(page)) go(1);
        input.current?.select();
      }
      if (k === "n") {
        e.preventDefault();
        open("add");
      }
    }
    function exit(e: BeforeUnloadEvent) {
      if (!discard()) e.preventDefault();
    }
    window.addEventListener("keydown", key);
    window.addEventListener("beforeunload", exit);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("beforeunload", exit);
    };
  });
  const statuses = [
    t("All members", "सभी सदस्य"),
    t("Active · 8+ days", "सक्रिय · 8+ दिन"),
    t("Expires in 1–7 days", "1–7 दिन में समाप्त"),
    t("Membership expired", "सदस्यता समाप्त"),
    t("Renew today", "आज रिन्यू करें"),
    t("Fees outstanding", "फ़ीस बाकी"),
    t("New members", "नए सदस्य"),
    t("Existing members", "पुराने सदस्य"),
    t("Archived", "संग्रह"),
    t("Deleted", "हटाए गए"),
    t("Expires in 1–3 days", "1–3 दिन में समाप्त"),
  ];
  const index = React.useMemo(
    () =>
      new Map(
        ms.map((r) => {
          const info = validity(last(r), todayKey);
          return [
            r,
            {
              info,
              left: info?.left ?? NaN,
              owed: memberBalance(r),
              keys: [r.name, r.phone, r.id].map(searchKey),
            },
          ] as const;
        }),
      ),
    [ms, todayKey],
  );
  const left = (r: Member) => index.get(r)!.left;
  const query = queryKey(q);
  const matchesMember = (r: Member) =>
    !query || index.get(r)!.keys.some((x) => x.includes(query));
  function showPayments(range: number) {
    if (page !== 2) go(2);
    search("");
    payBy("");
    skip(0);
    period(range);
    requestAnimationFrame(() => {
      const table = document.querySelector(".transactions");
      table?.scrollIntoView({ block: "start" });
      table?.querySelector("select")?.focus({ preventScroll: true });
    });
  }
  function showResults() {
    requestAnimationFrame(() =>
      document
        .querySelector(page === 2 ? ".transactions" : ".membersPage > article")
        ?.scrollIntoView({ block: "start" }),
    );
  }
  function test(r: Member, i: number) {
    const d = left(r);
    switch (i) {
      case 1:
        return d > 7;
      case 2:
        return d > 0 && d <= 7;
      case 3:
        return d < 0;
      case 4:
        return d === 0;
      case 5:
        return index.get(r)!.owed > 0;
      case 6:
        return days(todayKey, r.joined) < 30;
      case 7:
        return days(todayKey, r.joined) >= 30;
      case 10:
        return soon(d);
      default:
        return true;
    }
  }
  const groups = React.useMemo(() => {
    const counts = [all.length, 0, 0, 0, 0, 0];
    for (const r of all) {
      const { left: d, owed } = index.get(r)!;
      if (d > 7) counts[1]++;
      else if (d > 0) counts[2]++;
      else if (d < 0) counts[3]++;
      else if (d === 0) counts[4]++;
      if (owed > 0) counts[5]++;
    }
    return counts;
  }, [index, all]);
  const quotes = React.useMemo(() => {
    const values = { expired: 0, soon: 0, count: 0 };
    if (page === 1)
      for (const r of all) {
        const d = left(r);
        if (d < 0) values.expired += renewalPrice(last(r), s.fees);
        if (soon(d)) {
          values.soon += renewalPrice(last(r), s.fees);
          values.count++;
        }
      }
    return values;
  }, [all, index, s.fees, page]);
  const pool = React.useMemo(
    () =>
      page === 2 || page > 3
        ? []
        : ms.filter(
            (r) =>
              r.state ===
                (status === 8
                  ? "archive"
                  : status === 9
                    ? "deleted"
                    : "live") &&
              matchesMember(r) &&
              test(r, status) &&
              (page !== 3 || left(r) <= 7 || index.get(r)!.owed > 0),
          ),
    [index, query, page, status],
  );
  const matchesPlan = (h: Period, k: number) =>
    !k || (k < 0 ? !base.includes(h.months) : h.months === k);
  const fits = (r: Member, k: number) =>
    status === 5
      ? openPlans(r).some((h) => matchesPlan(h, k))
      : matchesPlan(last(r), k);
  const planDebts = (r: Member) =>
    openPlans(r).filter((h) => matchesPlan(h, plan));
  const shownDebts = (r: Member) =>
    planDebts(r).filter(
      (h) => feeFilter === "all" || paymentState(h) === feeFilter,
    );
  // A reopened older plan and a newer plan can have different balances.
  const filterStates = (r: Member): Set<FeeState> =>
    new Set(
      status === 5
        ? planDebts(r).map((h) => paymentState(h))
        : [accountState(r)],
    );
  const periodPaid = (h: Period) =>
    (h.parts || []).reduce(
      (latest, part) => (part.paid > latest ? part.paid : latest),
      h.paid,
    );
  const latest = (r: Member) =>
    r.history.reduce(
      (date, h) => (periodPaid(h) > date ? periodPaid(h) : date),
      "",
    );
  const matchingPlans = React.useMemo(() => {
    const compare: ((a: Member, b: Member) => number)[] = [
      (a, b) => left(a) - left(b),
      (a, b) => a.name.localeCompare(b.name),
      (a, b) => days(b.joined, a.joined),
      (a, b) => latest(b).localeCompare(latest(a)),
      (a, b) => last(a).months - last(b).months,
      (a, b) => left(b) - left(a),
      (a, b) =>
        attentionRank(left(a), index.get(a)!.owed) -
          attentionRank(left(b), index.get(b)!.owed) ||
        left(a) - left(b) ||
        a.name.localeCompare(b.name),
    ];
    return pool
      .filter((r) => fits(r, plan))
      .sort(compare[page === 0 ? 6 : order]);
  }, [pool, plan, order, page]);
  const counts = React.useMemo(() => {
    const n = {
      paid: 0,
      partial: 0,
      unpaid: 0,
      free: 0,
      all: matchingPlans.length,
    };
    for (const r of matchingPlans)
      for (const kind of filterStates(r)) n[kind]++;
    return n;
  }, [matchingPlans]);
  const rows = React.useMemo(
    () =>
      feeFilter === "all"
        ? matchingPlans
        : matchingPlans.filter((r) => filterStates(r).has(feeFilter)),
    [feeFilter, matchingPlans],
  );
  const financial = React.useMemo(() => report(ms, todayKey), [ms, todayKey]);
  const ledger: { r: Member; h: Period & { amount: number } }[] =
    financial.ledger;
  const recentReceipt =
    modal === "profile" && m ? ledger.find(({ r }) => r === m)?.h : undefined;
  const invalidRange = range === 5 && (!from || !to || from > to);
  const receiptQuery = searchKey(q);
  const entries = React.useMemo(
    () =>
      page !== 2 || invalidRange
        ? []
        : ledger.filter(
            ({ r, h }) =>
              (!method || h.method === method) &&
              inPeriod(h.paid, range, todayKey, from, to) &&
              (matchesMember(r) ||
                searchKey(receiptNoFor(h)).includes(receiptQuery)),
          ),
    [page, ledger, method, range, todayKey, from, to, q],
  );
  const totals = [financial.today, financial.month, financial.outstanding].map(
    money,
  );
  const totalNames = [
    t("Today's collection", "आज की वसूली"),
    t("This month", "इस महीने"),
    t("Outstanding fees", "बाकी फ़ीस"),
  ];

  const empty = (
    <div className="empty">
      <Users />
      <h3>
        {page === 2 && !ledger.length
          ? t("No payments recorded yet", "अभी भुगतान दर्ज नहीं हैं")
          : page === 3 && !q && !status && !plan && feeFilter === "all"
            ? t("No renewals due in the next 7 days", "अगले 7 दिन में रिन्यूअल नहीं")
            : t("No matching records", "कोई रिकॉर्ड नहीं मिला")}
      </h3>
      {page === 2 && !ledger.length ? (
        <p>
          {t(
            "Payments will appear here when you record a fee.",
            "फ़ीस दर्ज करने पर भुगतान यहाँ दिखेगा।",
          )}
        </p>
      ) : !all.length && page !== 2 ? (
        <button className="primary" onClick={() => open("add")}>
          {add}
        </button>
      ) : (
        <button onClick={() => go(page)}>{clear}</button>
      )}
    </div>
  );
  const photo = (r: Member, big = false) => (
    <Face
      m={r}
      large={big}
      zoom={async (r: Member) =>
        r.photo
          ? enlarge(r.photo === "local" ? await ipc("photo", r.id) : r.photo)
          : open("profile", r)
      }
    />
  );
  const identity = (r: Member) => (
    <div className="flex">
      {photo(r)}
      <button
        className="bare identity"
        title={page === 1 ? t("View Details", "विवरण देखें") : undefined}
        onClick={() => open("profile", r)}
      >
        {r.name}
        <small>{r.id}</small>
        {page === 1 && r.phone && (
          <span className="compactMobile">
            {r.phone.length === 4 ? "••••• " + r.phone : r.phone}
          </span>
        )}
      </button>
    </div>
  );
  function memberActions(r: Member, period?: Period) {
    const d = left(r),
      owed = memberBalance(r);
    if (!Number.isFinite(d))
      return (
        <button onClick={() => open("profile", r)}>
          {t("View Details", "विवरण देखें")}
        </button>
      );
    const showProfile = !owed && d > 7;
    const label = owed
      ? collectFee()
      : d < 0
        ? renewNow()
        : d === 0
          ? t("Renew Today", "आज रिन्यू करें")
          : showProfile
            ? t("View Profile", "प्रोफ़ाइल देखें")
            : renew;
    const intent = owed ? "collect" : showProfile ? "profile" : "renew";
    const ActionIcon = owed ? Wallet : showProfile ? UserRound : RefreshCw;
    const tone = owed
      ? "collectFee"
      : d < 0
        ? "renewNow"
        : d === 0
          ? "renewToday"
          : showProfile
            ? "viewProfile"
            : "renewSoon";
    const remind = t("Remind", "याद दिलाएँ");
    return (
      <div className="memberActions">
        <button
          className={"quick " + tone}
          aria-label={label + " · " + r.name + " · " + r.id}
          onClick={() => open(intent, r, undefined, period)}
        >
          <ActionIcon aria-hidden="true" />
          {label}
        </button>
        {(owed > 0 || d <= 7) && !(owed && d <= 0) && (
          <button
            className="bare remind"
            aria-label={remind + " · " + r.name + " · " + r.id}
            onClick={() => open("draft", r)}
          >
            <WhatsAppIcon />
            {remind}
          </button>
        )}
        {owed > 0 && d <= 0 && (
          <button
            className="bare renewalSteps"
            aria-label={renewNow() + " · " + r.name + " · " + r.id}
            onClick={() => open("renewGate", r)}
          >
            {renewNow()}
            <ChevronRight aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }
  const action = (r: Member, period?: Period) =>
    page === 1 && r.state === "live" ? (
      memberActions(r, period)
    ) : r.state === "live" ? (
      <button
        aria-label={
          (memberBalance(r) ? collect : renew) + " · " + r.name + " · " + r.id
        }
        className={memberBalance(r) ? "quick payNow" : "quick"}
        onClick={() =>
          open(memberBalance(r) ? "collect" : "renew", r, undefined, period)
        }
      >
        {memberBalance(r)
          ? status === 5
            ? collect
            : t("Collect", "लें")
          : renew}
      </button>
    ) : (
      <button onClick={() => run("live", { id: r.id })}>{restore}</button>
    );
  const limit = 30,
    count = page === 2 ? entries.length : rows.length,
    pos = offset >= count ? 0 : offset;
  const feeChoices: ("all" | FeeState)[] =
    status === 5
      ? ["all", "partial", "unpaid"]
      : ["all", "paid", "partial", "unpaid"];
  if (counts.free || feeFilter === "free") feeChoices.push("free");
  const feeControls = (
    <div
      className="feeFilters"
      role="group"
      aria-label={t("Filter by payment status", "भुगतान की स्थिति से छाँटें")}
    >
      {feeChoices.map((kind) => (
        <button
          key={kind}
          className={kind}
          aria-pressed={kind === feeFilter}
          onClick={() => {
            setFeeFilter(kind);
            skip(0);
          }}
        >
          {kind !== "all" && <StateMark kind={kind} />}
          {kind === "all" ? t("All", "सभी") : stateLabel(kind)}{" "}
          <b>{counts[kind]}</b>
        </button>
      ))}
      <span className="feeCount" role="status">
        {rows.length} {t(rows.length === 1 ? "member" : "members", "सदस्य")}
        {status === 5 &&
          counts.partial + counts.unpaid > counts.all &&
          t(
            " · Different plans can appear in both filters",
            " · अलग प्लान के कारण सदस्य दोनों सूचियों में हो सकता है",
          )}
      </span>
    </div>
  );
  const rowTone = (r: Member) =>
    left(r) < 0
      ? "expiredRow"
      : left(r) === 0
        ? "todayRow"
        : soon(left(r))
          ? "soonRow"
          : "activeRow";
  function list(data: Member[], compact = false) {
    if (!compact && !data.length && feeFilter !== "all" && matchingPlans.length)
      return (
        <div className="empty">
          <h3>
            {t("No matches for ", "कोई सदस्य नहीं मिला · ")}
            {stateLabel(feeFilter)}
          </h3>
          <button
            onClick={() => {
              setFeeFilter("all");
              skip(0);
            }}
          >
            {t("Show all payment states", "सभी भुगतान स्थितियाँ देखें")}
          </button>
        </div>
      );
    if (status === 5 && !compact)
      return data.length ? (
        <table className="balances">
          <thead>
            {page === 1 ? (
              <MemberHeadings balances />
            ) : (
              <tr>
                {[member, duration, totalFee, paidAmount, remaining, ""].map(
                  (k) => (
                    <th key={k}>{k}</th>
                  ),
                )}
              </tr>
            )}
          </thead>
          <tbody>
            {data.flatMap((r) =>
              shownDebts(r).map((h) => {
                const owed = balance(h);
                return (
                  <tr
                    className={page === 1 ? rowTone(r) : undefined}
                    key={r.id + h.start}
                    onClick={() => open("profile", r)}
                  >
                    <td>{identity(r)}</td>
                    <td>
                      {term(h.months)}
                      <small>
                        {date(h.start)} – {date(shift(end(h), -1))}
                      </small>
                      {badge(days(end(h), now))}
                    </td>
                    <td>{money(h.fee)}</td>
                    <td>{money(h.fee - owed)}</td>
                    <td className="balanceCell">
                      <b>{money(owed)}</b>
                      <PlanStatus period={h} showAmount={false} />
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>{action(r, h)}</td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      ) : (
        <div className="empty">
          {q || plan || feeFilter !== "all"
            ? t("No matching balances", "कोई मिलती राशि नहीं")
            : t("No outstanding fees", "कोई फ़ीस बाकी नहीं")}
        </div>
      );
    const prioritise = page === 1 && status !== 8 && status !== 9;
    return data.length ? (
      <table
        className={
          prioritise ? "priorityList" : page === 1 ? "inactiveList" : undefined
        }
      >
        <thead>
          {page === 1 ? (
            <MemberHeadings />
          ) : (
            <tr>
              {[
                member,
                ...(compact ? [] : [phone]),
                duration,
                ...(compact ? [] : [t("Last payment", "पिछला भुगतान")]),
                next,
                t("Payment", "भुगतान"),
                "",
              ].map((a) => (
                <th key={a}>{a}</th>
              ))}
            </tr>
          )}
        </thead>
        <tbody>
          {data.map((r) => (
            <tr
              key={r.id}
              className={prioritise ? rowTone(r) : undefined}
              onClick={() => open("profile", r)}
            >
              <td>{identity(r)}</td>
              {!compact && (
                <td>
                  {r.phone.length === 4 ? "••••• " + r.phone : r.phone || "—"}
                </td>
              )}
              <td>
                {term(last(r).months)}
                {!compact && (
                  <small className="planAmount">
                    {money(last(r).fee)}
                    {prioritise && index.get(r)!.owed > 0 && (
                      <span className="planDue">
                        {" "}
                        · {money(index.get(r)!.owed)}{" "}
                        {index.get(r)!.owed > balance(last(r))
                          ? balance(last(r))
                            ? t("total due", "कुल बाकी")
                            : t("prior due", "पुराना बकाया")
                          : t("Due", "बाकी")}
                      </span>
                    )}
                  </small>
                )}
              </td>
              {!compact && <td>{date(latest(r))}</td>}
              <td className="dueCell">
                {page === 1 ? (
                  <RenewalCell
                    info={index.get(r)!.info}
                    start={last(r).start}
                  />
                ) : (
                  <>
                    {date(due(r))}
                    <div>{badge(left(r))}</div>
                  </>
                )}
              </td>
              <td>
                {prioritise ? (
                  <div
                    className={
                      "accountPair planStatus memberStatus " +
                      (left(r) < 0
                        ? "urgent"
                        : left(r) > 7 && !index.get(r)!.owed
                          ? "current"
                          : "")
                    }
                  >
                    <MembershipBadge daysLeft={left(r)} />
                    <PaymentBadge kind={accountState(r)} />
                  </div>
                ) : r.state === "live" && left(r) <= 3 ? (
                  <MemberStatus record={r} remainingDays={left(r)} />
                ) : (
                  <PlanStatus period={last(r)} account={r} />
                )}
              </td>
              <td onClick={(e) => e.stopPropagation()}>
                <div className="flex">
                  {action(r)}
                  {!compact && (
                    <button
                      className="bare"
                      title={t("More actions", "अन्य विकल्प")}
                      aria-label={
                        t("More actions", "अन्य विकल्प") + " · " + r.name
                      }
                      onClick={() => open("more", r)}
                    >
                      <Ellipsis />
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : (
      empty
    );
  }
  const header = [receiptTitle, member, payment, amount, mode, duration];
  const attention = React.useMemo(
    () =>
      page === 0
        ? rows.filter((r) => left(r) <= 7 || index.get(r)!.owed > 0)
        : [],
    [rows, page],
  );
  const selectBox = (
    label: string,
    items: string[],
    value: number,
    set: (i: number) => void,
  ) => (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => {
        skip(0);
        set(+e.target.value);
      }}
    >
      {items.map((a, i) => (
        <option key={i} value={i}>
          {a}
        </option>
      ))}
    </select>
  );
  const addButton = (
    <button className="primary" onClick={() => open("add")}>
      <Plus />
      {add}
    </button>
  );

  const d = draft,
    isSettings = modal === "settings",
    isAdd = modal === "add",
    isEdit = modal === "edit",
    isCollect = modal === "collect",
    isRenew = modal === "renew";
  const mobile = digits(d.phone || "")
    .replace(/[ ()+-]/g, "")
    .replace(/^91(?=\d{10}$)/, "")
    .replace(/^0(?=\d{10}$)/, "");
  const phoneMatches =
    (isAdd || (isEdit && mobile !== m.phone)) && mobile && validMobile(mobile)
      ? ms.filter((r) => r.id !== id && r.phone === mobile)
      : [];
  const shared = phoneMatches.filter((r) => r.state !== "deleted");
  const phoneHint = shared.length
    ? t("Also used by ", "यह नंबर इनके पास भी है · ") +
      shared
        .slice(0, 2)
        .map(
          (r) =>
            r.name +
            " (" +
            r.id +
            (r.state === "archive" ? " · " + statuses[8] : "") +
            ")",
        )
        .join(", ") +
      (shared.length > 2 ? " +" + (shared.length - 2) : "")
    : phoneMatches.length
      ? t(
          "Previously used by a deleted member. You can reuse it.",
          "हटाए गए सदस्य का नंबर है। इसे फिर से इस्तेमाल कर सकते हैं।",
        )
      : "";
  const net = Math.round(+d.fee * 100) - Math.round(+d.discount * 100);
  const firstPart = isAdd && d.received === "partial";
  const collecting = isCollect || firstPart;
  const outstanding = isCollect ? balance(p) : net;
  const maxCollection = firstPart ? net - 1 : outstanding;
  const issues: Record<string, string> = {};
  const billing = isAdd || isRenew || isCollect || (isEdit && d.correct);
  const amountOK = (v: any) =>
    v !== "" &&
    Number.isFinite(+v) &&
    +v >= 0 &&
    +v <= 9999999.99 &&
    Math.round(+v * 100) / 100 === +v;
  if (isAdd || isEdit) {
    if (!d.name.trim())
      issues.name = t("Enter the member’s name.", "सदस्य का नाम लिखें।");
    if (isAdd || d.phone !== m.phone) {
      if (!validMobile(mobile) || (d.phone.trim() && !mobile))
        issues.phone = t(
          "Use 10 digits starting with 6–9, not all alike, or leave blank.",
          "6–9 से शुरू होने वाले 10 अंक दें। सभी अंक एक जैसे न हों। खाली भी छोड़ सकते हैं।",
        );
    }
    if (
      !d.joined ||
      d.joined.length !== 10 ||
      d.joined < "2000-01-01" ||
      d.joined > now
    )
      issues.joined =
        t("Choose a joining date by ", "इस दिन तक की तारीख चुनें ") + date(now);
  }
  const startOnly = isEdit && d.correctStart;
  const previousPlan = isRenew ? p : isEdit ? m.history.at(-2) : undefined;
  const minStart = previousPlan ? end(previousPlan) : "0001-01-01";
  const maxStart = isCollect
    ? p.start
    : isRenew
      ? renewal(p)
      : isEdit && p.start > now
        ? p.start
        : now;
  if (billing || startOnly) {
    if (
      !d.start ||
      d.start.length !== 10 ||
      d.start < minStart ||
      d.start > maxStart
    )
      issues.start =
        previousPlan && d.start && d.start < minStart
          ? t(
              "Plans cannot overlap. Earliest start is ",
              "प्लान एक साथ नहीं चल सकते। सबसे पहले शुरू करें ",
            ) + date(minStart)
          : t(
              "Choose a valid plan start on or before ",
              "प्लान की शुरुआत इस तारीख तक चुनें ",
            ) + date(maxStart);
  }
  if (billing) {
    if (!Number.isInteger(d.months) || d.months < 1 || d.months > 120)
      issues.months = t(
        "Select a plan or enter 1–120 whole months.",
        "प्लान चुनें या 1 से 120 पूरे महीने लिखें।",
      );
    if (!amountOK(d.fee))
      issues.fee = t(
        "Enter ₹0–99,99,999.99, up to two decimals.",
        "₹0–99,99,999.99 लिखें, दो दशमलव तक।",
      );
    if (
      d.invalidDiscount ||
      (d.discount !== "" && !amountOK(d.discount)) ||
      net < 0
    )
      issues.discount = t(
        "Discount must be between zero and the plan fee.",
        "छूट शून्य से प्लान शुल्क तक रखें।",
      );
    if (
      collecting &&
      (!amountOK(d.amount) ||
        +d.amount <= 0 ||
        Math.round(+d.amount * 100) > maxCollection)
    )
      issues.amount =
        firstPart && maxCollection < 1
          ? t("Choose full payment for this fee.", "इस फ़ीस के लिए पूरा भुगतान चुनें।")
          : t("Enter ₹0.01 to ", "₹0.01 से ") +
            money(maxCollection) +
            t(" only.", " तक लिखें।");
    if (isAdd && d.received === false && net === 0)
      issues.received = t(
        "Nothing is due. Check the fee and discount before saving.",
        "कुछ बाकी नहीं है। फ़ीस और छूट जाँचें।",
      );
    if (isAdd && d.received === undefined)
      issues.received = t(
        "Choose whether you received the fee.",
        "बताएँ कि फ़ीस मिली या बाकी है।",
      );
    if (d.received && (!d.paid || d.paid.length !== 10 || d.paid > now))
      issues.paid = t(
        "Choose today or an earlier payment date.",
        "भुगतान के लिए आज या उससे पहले की तारीख चुनें।",
      );
  }
  const showIssue = (key: string) =>
    !!issues[key] &&
    (attempted ||
      (isCollect && key === "amount") ||
      (key === "start" && !!d.start));
  const hint = (key: string) =>
    showIssue(key) ? (
      <span className="fieldIssue" id={"issue-" + key}>
        {issues[key]}
      </span>
    ) : null;
  const attrs = (key: string) => ({
    name: key,
    "aria-invalid": showIssue(key),
    "aria-describedby": showIssue(key)
      ? "issue-" + key
      : key === "phone" && phoneHint
        ? "phone-match"
        : undefined,
  });
  const field = (
    key: string,
    title: string,
    type = "text",
    extra: any = {},
  ) => (
    <label>
      {title}
      {!isSettings &&
        !extra.disabled &&
        (extra.required ? (
          " *"
        ) : (
          <span className="optional"> {t("(optional)", "(वैकल्पिक)")}</span>
        ))}
      <input
        {...attrs(key)}
        type={type}
        value={d[key] ?? ""}
        maxLength={key === "name" ? 100 : 1000}
        onChange={(e) =>
          change({
            [key]: e.target.value,
            ...(key === "discount"
              ? { invalidDiscount: e.target.validity.badInput }
              : {}),
          })
        }
        {...extra}
      />
      {hint(key)}
      {key === "phone" && phoneHint && (
        <small id="phone-match" role="status">
          {phoneHint}
        </small>
      )}
    </label>
  );
  const dayProps = { min: "2000-01-01", max: now, required: true };
  const planStartField = () =>
    field("start", start, "date", {
      min: minStart,
      max: maxStart,
      required: true,
    });
  const feeProps = { min: 0, max: 9999999.99, step: ".01", required: true };
  const check = (key: string, title: string) => (
    <label className="check">
      <input
        type="checkbox"
        checked={!!d[key]}
        onChange={() => change({ [key]: !d[key] })}
      />
      {title}
    </label>
  );
  const choosePlan = (n: number, custom = false) =>
    change({
      custom,
      discount: 0,
      months: n,
      fee: s.fees[n] != null ? s.fees[n] / 100 : "",
    });
  let expiry = "";
  if ((billing || startOnly) && d.start && !issues.start && !issues.months)
    expiry = end({
      ...d,
      anchor:
        (isRenew && d.start === end(p)) ||
        ((isCollect || isEdit) && d.start === p.start)
          ? p.anchor
          : undefined,
    });
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (isSettings) return run("settings", d);
    validateForm(true);
    if (Object.keys(issues).length) {
      requestAnimationFrame(() => {
        const first = dialog.current?.querySelector<HTMLElement>(
          '[aria-invalid="true"]',
        );
        first?.focus({ preventScroll: true });
        first?.scrollIntoView({ block: "center" });
      });
      return;
    }
    if (
      isRenew &&
      expiry <= now &&
      !confirm(
        t(
          "This period is already due. Save this past payment anyway?",
          "इस अवधि का रिन्यूअल पहले ही देय है। पुराना भुगतान सेव करें?",
        ),
      )
    )
      return;
    if (
      isEdit &&
      (d.correct || startOnly) &&
      !confirm(
        startOnly
          ? t(
              "Update the plan dates on all its receipts? Payments stay unchanged. A safety backup will be created.",
              "इस प्लान की सभी रसीदों पर अवधि बदलें? भुगतान नहीं बदलेंगे। पहले बैकअप बनेगा।",
            )
          : t(
              "Correct the latest plan and its receipt? A safety backup will be created.",
              "अंतिम प्लान और रसीद बदलें? पहले बैकअप बनेगा।",
            ),
      )
    )
      return;
    if (
      shared.length &&
      !confirm(
        mobile +
          " · " +
          phoneHint +
          "\n\n" +
          t("Use this number for ", "क्या यह नंबर इनके लिए भी इस्तेमाल करें · ") +
          d.name.trim() +
          t(
            "? Memberships and payments will stay separate.",
            "? सदस्यता और भुगतान अलग रहेंगे।",
          ),
      )
    ) {
      dialog.current
        ?.querySelector<HTMLInputElement>('input[name="phone"]')
        ?.focus();
      return;
    }
    run(modal, {
      ...d,
      id,
      phone: mobile,
      shareWith: shared.map((r) => r.id).sort(),
      fee: Math.round(+d.fee * 100) - Math.round(+d.discount * 100),
      discount: Math.round(+d.discount * 100) || undefined,
      amount: collecting ? Math.round(+d.amount * 100) : undefined,
      periodStart: isCollect ? p.start : undefined,
      paid: d.received ? d.paid : "",
    });
  }
  const details = (items: any[][]) => (
    <dl>
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );
  const bio = m && (
    <div className="flex bio">
      {photo(m, true)}
      <div>
        <h2>{m.name}</h2>
        <small>
          {m.id} ·{" "}
          {m.phone.length === 4 ? "••••• " + m.phone : m.phone || "—"}{" "}
        </small>
        {modal !== "profile" && modal !== "more" && (
          <div>
            {isCollect && p !== last(m) ? (
              <>
                <b>
                  {t("Earlier plan", "पुराना प्लान")} · {term(p.months)}
                </b>
                <small>
                  {date(p.start)} – {date(shift(end(p), -1))}
                </small>
              </>
            ) : (
              <>
                {term(p.months)} · {next} {date(due(m))} {badge(left(m))}
                {isCollect && (
                  <small>
                    {date(p.start)} – {date(shift(end(p), -1))}
                  </small>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
  const config = isSettings && (
    <>
      <h3>{t("Gym details", "जिम की जानकारी")}</h3>
      <small>
        {t("Gym logo for receipts and sidebar", "रसीद और मेनू के लिए जिम का लोगो")}
      </small>
      <Photo src={d.logo} change={(logo: string) => change({ logo })} />
      <div className="grid">
        {field("gym", t("Gym name", "जिम का नाम"), "text", { required: true })}
        {field("owner", t("Owner", "मालिक"))}
        {field("mobile", t("Contact number", "संपर्क नंबर"))}
        {field("address", t("Full address", "पूरा पता"))}
      </div>
      <h3>{t("Default fees", "सामान्य फ़ीस")} · ₹</h3>
      <div className="grid">
        {Object.keys(d.fees).map((n) => (
          <label key={n}>
            {term(+n)}
            <input
              type="number"
              {...feeProps}
              defaultValue={d.fees[n] / 100}
              onChange={(e) =>
                change({
                  fees: { ...d.fees, [n]: Math.round(+e.target.value * 100) },
                })
              }
            />
          </label>
        ))}
      </div>
      <div className="flex">
        {field("customMonths", t("Months (1–120)", "माह (1–120)"), "number", {
          min: 1,
          max: 120,
        })}
        <button
          type="button"
          disabled={
            !Number.isInteger(+d.customMonths) ||
            +d.customMonths < 1 ||
            +d.customMonths > 120 ||
            d.customMonths in d.fees
          }
          onClick={() =>
            change({
              fees: { ...d.fees, [+d.customMonths]: 0 },
              customMonths: "",
            })
          }
        >
          <Plus />
          {t("Custom plan", "अन्य प्लान")}
        </button>
      </div>
      <h3>{t("Receipt details", "रसीद की जानकारी")}</h3>
      <div className="signatureUpload">
        {field("signer", t("Authorized signatory", "अधिकृत व्यक्ति"), "text", {
          maxLength: 80,
        })}
        <label>
          {t("Signature image (optional)", "हस्ताक्षर की फोटो (वैकल्पिक)")}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              signature(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {d.signature ? (
          <div className="flex">
            {d.signature && (
              <>
                <img src={d.signature} />
                <button type="button" onClick={() => change({ signature: "" })}>
                  {t("Remove signature", "हस्ताक्षर हटाएँ")}
                </button>
              </>
            )}
          </div>
        ) : null}
        <label>
          {t("Terms & conditions", "नियम और शर्तें")}
          <textarea
            rows={4}
            maxLength={450}
            value={d.terms || ""}
            onChange={(e) => change({ terms: e.target.value })}
          />
        </label>
      </div>
      <h3>{t("Preferences", "पसंद")}</h3>
      <div className="grid">
        <label>
          {t("Language", "भाषा")}
          {selectBox("Language", ["English", "हिन्दी"], +d.hi, (i) =>
            change({ hi: !!i }),
          )}
        </label>
        <label>
          {t("Theme", "थीम")}
          {selectBox(
            "Theme",
            [t("Light", "हल्की"), t("Dark", "गहरी"), t("System", "सिस्टम")],
            ["light", "dark", "system"].indexOf(d.theme),
            (i) => change({ theme: ["light", "dark", "system"][i] }),
          )}
        </label>
      </div>
      {check("auto", t("Automatic daily backup", "रोज़ बैकअप बनाएँ"))}
      {check(
        "receipts",
        t("Offer receipt after payment", "भुगतान के बाद रसीद दिखाएँ"),
      )}
    </>
  );
  const savedBefore = isCollect ? p.fee - outstanding : 0;
  const proposed =
    issues.amount || issues.fee || issues.discount || d.received === undefined
      ? null
      : collecting
        ? Math.round(+d.amount * 100)
        : d.received
          ? net
          : 0;
  const form = (
    <form onSubmit={submit} noValidate={!isSettings}>
      <section>
        {isSettings ? (
          config
        ) : (
          <>
            <small>{t("* Required", "* ज़रूरी")}</small>
            {isEdit || isAdd ? (
              <>
                <Photo
                  id={id}
                  src={d.photo}
                  change={(photo: string) => change({ photo })}
                />
                <div className="grid">
                  {field("name", name, "text", {
                    required: true,
                    autoFocus: true,
                  })}
                  {field("phone", phone, "tel")}
                  {field("joined", joined, "date", dayProps)}
                  <label>
                    {t("Member ID", "सदस्य ID")}
                    <input disabled value={id || "AG-" + b.seq} />
                  </label>
                </div>
                <details>
                  <summary>
                    {address} & {notes}
                  </summary>
                  <div className="grid">
                    {field("address", address)}
                    {field("notes", notes)}
                  </div>
                </details>
              </>
            ) : (
              bio
            )}
            {isEdit && p.parts?.length ? (
              <>
                {check(
                  "correctStart",
                  t("Correct latest plan start", "अंतिम प्लान की शुरुआत सुधारें"),
                )}
                {startOnly && (
                  <div className="grid">
                    {planStartField()}
                    {expiry && (
                      <div className="summary" aria-live="polite">
                        <b>{next + " · " + date(expiry)}</b>
                        {badge(days(expiry, now))}
                      </div>
                    )}
                  </div>
                )}
                <small>
                  {t(
                    "Instalments are locked to protect other receipts. For a mistaken entry, open that receipt and choose Remove payment.",
                    "अन्य रसीदें सुरक्षित रखने के लिए किस्तें लॉक हैं। गलत प्रविष्टि हटाने के लिए उसकी रसीद खोलें और भुगतान हटाएँ चुनें।",
                  )}
                </small>
              </>
            ) : null}
            {isEdit &&
              !p.parts?.length &&
              check(
                "correct",
                t("Correct latest plan or payment", "अंतिम प्लान या भुगतान सुधारें"),
              )}
            {(!isEdit || d.correct) && (
              <>
                {isCollect ? (
                  <div className="beforePayment">
                    <div className="spread">
                      <strong>
                        {t("Saved for this plan", "इस प्लान में दर्ज")}
                      </strong>
                      <PaymentBadge kind={paymentState(p)} />
                    </div>
                    <div>
                      {t("Total membership fee", "कुल सदस्यता फ़ीस")}
                      <strong>{money(p.fee)}</strong>
                    </div>
                    <div>
                      {t("Previously paid", "पहले से जमा")}
                      <b>{money(savedBefore)}</b>
                    </div>
                    <div>
                      {t("Current outstanding", "अभी बाकी")}
                      <b>{money(outstanding)}</b>
                    </div>
                  </div>
                ) : (
                  <h3>{t("Membership", "सदस्यता")} *</h3>
                )}
                {!isCollect && (
                  <>
                    <div className="plans">
                      {Object.keys(s.fees)
                        .map(Number)
                        .map((n) => (
                          <button
                            type="button"
                            aria-pressed={d.months === n}
                            className={d.months === n ? "on" : ""}
                            key={n}
                            onClick={() => choosePlan(n)}
                          >
                            {term(n)}
                          </button>
                        ))}
                      <input
                        type="number"
                        min="1"
                        max="120"
                        {...attrs("months")}
                        aria-label={t("Custom months", "अन्य माह")}
                        placeholder={t("Other", "अन्य")}
                        value={
                          !d.custom && d.months in s.fees ? "" : d.months || ""
                        }
                        onChange={(e) => choosePlan(+e.target.value, true)}
                        onFocus={(e) => e.target.select()}
                      />
                    </div>
                    {hint("months")}
                    {isRenew && (
                      <div className="renewStart">
                        {end(p) < now ? (
                          <>
                            <div className="flex">
                              {[now, end(p)].map((day, i) => (
                                <button
                                  key={day}
                                  type="button"
                                  aria-pressed={day === d.start}
                                  onClick={() => change({ start: day })}
                                >
                                  {i
                                    ? t("Previous due", "पिछली देय तारीख")
                                    : t("Today", "आज")}{" "}
                                  · {date(day)}
                                </button>
                              ))}
                            </div>
                            <small>
                              {d.start === now
                                ? t(
                                    "Start fresh today. The gap is excluded.",
                                    "आज से शुरू करें। बीच के दिन नहीं गिने जाएँगे।",
                                  )
                                : d.start && d.start < now
                                  ? t(
                                      "Days since the selected start count toward this plan.",
                                      "चुनी तारीख से बीते दिन प्लान में गिने जाएँगे।",
                                    )
                                  : null}
                            </small>
                          </>
                        ) : (
                          <small>
                            {end(p) > now
                              ? t(
                                  "Early renewal keeps all remaining days. The next plan starts ",
                                  "बचे दिन सुरक्षित हैं। नया प्लान शुरू होगा ",
                                )
                              : t("Renewal starts today · ", "आज से रिन्यूअल · ")}
                            {date(end(p))}
                          </small>
                        )}
                      </div>
                    )}
                  </>
                )}
                <div className={isCollect ? "grid collectionFields" : "grid"}>
                  {!isCollect && (
                    <>
                      {planStartField()}
                      {field("fee", fee + " (₹)", "number", {
                        ...feeProps,
                      })}
                      {field(
                        "discount",
                        t("Discount (₹)", "छूट (₹)"),
                        "number",
                        {
                          ...feeProps,
                          max: +d.fee,
                          required: false,
                          placeholder: "0",
                        },
                      )}
                      <label>
                        {t("Net fees", "छूट के बाद फ़ीस")}
                        <input
                          disabled
                          value={money(
                            Math.round(+d.fee * 100) -
                              Math.round(+d.discount * 100),
                          )}
                        />
                      </label>
                    </>
                  )}
                  {isAdd && (
                    <fieldset className="feeChoice">
                      <legend>{t("Payment status", "भुगतान की स्थिति")} *</legend>
                      <div className="flex">
                        {[true, "partial", false].map((value) => (
                          <label key={String(value)}>
                            <input
                              type="radio"
                              {...attrs("received")}
                              required
                              value={String(value)}
                              checked={d.received === value}
                              onChange={() => change({ received: value })}
                            />
                            {value === true &&
                            !issues.fee &&
                            !issues.discount &&
                            net === 0
                              ? t("No fee", "कोई फ़ीस नहीं")
                              : value === "partial"
                                ? t("Part payment", "किस्त मिली")
                                : value
                                  ? t("Full fee received", "पूरी फ़ीस मिली")
                                  : t("Unpaid", "फ़ीस बाकी")}
                          </label>
                        ))}
                      </div>
                      {hint("received")}
                    </fieldset>
                  )}
                  {collecting && (
                    <>
                      {field(
                        "amount",
                        firstPart
                          ? t("This instalment (₹)", "यह किस्त (₹)")
                          : t("Collect now (₹)", "अभी लें (₹)"),
                        "number",
                        { ...feeProps, min: 0.01, max: maxCollection / 100 },
                      )}
                      {!isCollect && (
                        <label>
                          {t("Balance after payment", "भुगतान के बाद बाकी")}
                          <input
                            disabled
                            value={
                              issues.amount || issues.fee || issues.discount
                                ? "—"
                                : money(
                                    outstanding - Math.round(+d.amount * 100),
                                  )
                            }
                          />
                        </label>
                      )}
                    </>
                  )}
                  {d.received && (
                    <>
                      {field("paid", payment, "date", {
                        required: true,
                        max: now,
                      })}
                      <label>
                        {mode} *
                        {selectBox(
                          mode,
                          methods.map(way),
                          methods.indexOf(d.method),
                          (i) => change({ method: methods[i] }),
                        )}
                      </label>
                    </>
                  )}
                </div>
                {expiry && (
                  <div className="summary" aria-live="polite">
                    {!isCollect && (
                      <>
                        <div className="spread">
                          <b>{next + " · " + date(expiry)}</b>
                          {badge(days(expiry, now))}
                        </div>
                        {isRenew && expiry <= now && (
                          <span className="fieldIssue">
                            {t(
                              "This renewal will still be due. Check the start date.",
                              "इस अवधि के बाद भी रिन्यूअल देय रहेगा। तारीख जाँचें।",
                            )}
                          </span>
                        )}
                        <small>
                          {term(d.months)} · {date(d.start)} –{" "}
                          {date(shift(expiry, -1))} · {totalFee}{" "}
                          {issues.fee || issues.discount ? "—" : money(net)}
                        </small>
                      </>
                    )}
                    <div
                      className={
                        isCollect
                          ? "projection collectProjection"
                          : "projection"
                      }
                    >
                      <strong>
                        {t("Preview · not saved", "पूर्वावलोकन · अभी सेव नहीं हुआ")}
                      </strong>
                      <div className="projectionGrid">
                        {!isEdit && (
                          <div>
                            {isCollect
                              ? t("Collecting now", "अभी ले रहे हैं")
                              : collecting
                                ? t("This instalment", "यह किस्त")
                                : t("This payment", "यह भुगतान")}
                            <b>{proposed === null ? "—" : money(proposed)}</b>
                          </div>
                        )}
                        <div>
                          {t("Total paid after save", "सेव के बाद कुल जमा")}
                          <b>
                            {proposed === null
                              ? "—"
                              : money(savedBefore + proposed)}
                          </b>
                        </div>
                        <div
                          className={
                            proposed === null
                              ? ""
                              : outstanding === proposed
                                ? "settled"
                                : "hasDue"
                          }
                        >
                          {t("Balance after save", "सेव के बाद बाकी")}
                          <b>
                            {proposed === null
                              ? "—"
                              : money(outstanding - proposed)}
                          </b>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>
      <footer>
        <button type="button" onClick={close}>
          {cancel}
        </button>
        <button className="primary" type="submit">
          <Check />
          {firstPart
            ? t("Save part payment", "किस्त सेव करें")
            : isAdd
              ? d.received === false
                ? t("Save unpaid", "बाकी दर्ज करें")
                : t("Save member", "सदस्य सेव करें")
              : isEdit || isSettings
                ? save
                : t("Save payment", "भुगतान सेव करें")}
          {billing &&
            !issues.fee &&
            !issues.discount &&
            !issues.amount &&
            " · " + money(collecting ? Math.round(+d.amount * 100) : net)}
        </button>
      </footer>
    </form>
  );
  const receiptNo = receiptNoFor;
  const removalButton = (row: Period, compact = false) => (
    <button
      type="button"
      className="removePayment"
      disabled={printing}
      title={t("Remove payment", "भुगतान हटाएँ")}
      aria-label={t("Remove payment", "भुगतान हटाएँ") + " " + receiptNo(row)}
      onClick={() => run("removePayment", { id, receipt: row.receipt })}
    >
      <Trash2 />
      {!compact && t("Remove payment", "भुगतान हटाएँ")}
    </button>
  );
  const viewReceipt = (r: Member, h: Period) => open("receipt", r, h);
  const settingsButtons = (
    <>
      <button
        title={hi ? "Switch to English" : "हिन्दी में देखें"}
        aria-label={hi ? "English" : "हिन्दी"}
        onClick={() => run("settings", { ...s, hi: !hi })}
      >
        <Languages />
        {hi ? "EN" : "हिन्दी"}
      </button>
      <button
        title={
          night
            ? t("Switch to light mode", "हल्की थीम चुनें")
            : t("Switch to dark mode", "गहरी थीम चुनें")
        }
        onClick={() =>
          run("settings", { ...s, theme: night ? "light" : "dark" })
        }
      >
        {night ? <Sun /> : <Moon />}
      </button>
    </>
  );
  const notice = toast && (
    <div role="status" key={b.rev} className="toast">
      <Check />
      {toast === saved && m && modal === "profile"
        ? m.name +
          " · " +
          (receipt
            ? money(receipt.amount!) + " " + t("recorded", "दर्ज")
            : saved)
        : toast}
      {b.canUndo && toast === saved && (
        <button onClick={() => run("undo")}>{t("Undo", "वापस लें")}</button>
      )}
    </div>
  );
  return (
    <div className={"shell " + (night ? "dark " : "") + (fold ? "fold" : "")}>
      <aside>
        {s.logo || s.gym !== "AG24 FITNESS GYM" ? (
          <div className="gymBrand" title={s.gym}>
            {s.logo ? <img src={s.logo} /> : <b>{s.gym.slice(0, 2)}</b>}
            <span>{s.gym}</span>
          </div>
        ) : (
          <div className="brand">
            <div>
              AG<i>24</i>
              <span>FITNESS GYM</span>
            </div>
          </div>
        )}
        {labels.map((label, i) => {
          const Icon = icons[i];
          return (
            <button
              title={label}
              key={i}
              aria-current={page === i ? "page" : undefined}
              aria-label={label}
              className={page === i ? "active" : ""}
              onClick={() => go(i)}
            >
              <Icon />
              <span>{label}</span>
            </button>
          );
        })}
        <div className="location">
          <MapPin />
          <span title={s.address}>{s.address}</span>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <button
            title={t("Toggle menu", "मेनू छोटा या बड़ा करें")}
            onClick={() => toggle(!fold)}
          >
            <PanelLeft />
          </button>
          <h1>{labels[page]}</h1>
          <div className="search">
            <Search />
            <input
              aria-label={
                page === 2
                  ? t("Search transactions", "लेनदेन खोजें")
                  : t("Search", "खोजें")
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && q) showResults();
              }}
              type="search"
              ref={input}
              placeholder={t(
                page === 2
                  ? "Name, mobile, ID or receipt"
                  : "Search name, mobile or ID",
                page === 2
                  ? "नाम, मोबाइल या ID या रसीद"
                  : "नाम, मोबाइल या ID खोजें",
              )}
              value={q}
              onChange={(e) => {
                if (![1, 2, 3].includes(page)) go(1);
                search(e.target.value);
                skip(0);
                if (page === 2) showResults();
                else document.querySelector("main")?.scrollTo(0, 0);
              }}
            />
            {!q && <kbd>Ctrl K</kbd>}
          </div>
          <span className="flex date">
            <CalendarDays />
            {date(now)}
          </span>
          {settingsButtons}
          <button
            className="owner"
            title={s.owner || labels[5]}
            onClick={() => go(5)}
          >
            {s.owner ? s.owner[0] : <UserRound />}
          </button>
        </header>
        <main
          className={
            page === 2
              ? "financePage"
              : page === 1 || page === 3
                ? "membersPage"
                : ""
          }
        >
          {error && !modal && <p role="alert">{error}</p>}
          {excel.warning && (
            <p role="alert">
              {t(
                "Automatic Excel backup failed. Check the backup drive and available space in Settings.",
                "Excel का ऑटो बैकअप नहीं बना। सेटिंग्स में ड्राइव और खाली जगह जाँचें।",
              )}
            </p>
          )}
          {b.warning && (
            <p role="alert">
              {t(
                "Daily backup failed. Check backup folder.",
                "बैकअप नहीं बना। फ़ोल्डर जाँचें।",
              )}
            </p>
          )}
          {page === 0 && (
            <>
              <div className="stats">
                {[0, 1, 2, 4, 3].map((i) => {
                  const l = [
                    t("Total members", "कुल सदस्य"),
                    t("Active · 8+ days", "सक्रिय · 8+ दिन"),
                    t("Renew in 1–7 days", "1–7 दिन में रिन्यू"),
                    t("Expired", "समाप्त"),
                    t("Renew today", "आज रिन्यू करें"),
                  ][i];
                  const Icon = [
                    Users,
                    UserRoundCheck,
                    Clock3,
                    UserRoundX,
                    CalendarDays,
                  ][i];
                  return (
                    <button className="card" key={i} onClick={() => go(1, i)}>
                      <div
                        className={
                          "tile " + ["blue", "green", "gold", "red", "gold"][i]
                        }
                      >
                        <Icon />
                      </div>
                      <div>
                        {l}
                        <strong>{groups[i]}</strong>
                      </div>
                      <ArrowUpRight />
                    </button>
                  );
                })}
              </div>
              <div className="dashboard">
                <article>
                  <div className="bar">
                    <h2>
                      {t("Today's attention", "आज ध्यान दें")}{" "}
                      <em>{attention.length}</em>
                    </h2>
                    <button className="bare" onClick={() => go(3)}>
                      {t("View all", "सभी देखें")}
                      <ArrowRight />
                    </button>
                  </div>
                  {attention.length ? (
                    list(attention.slice(0, 8), true)
                  ) : (
                    <div className="empty">
                      {all.length
                        ? t(
                            "No pending fees or renewals within 7 days.",
                            "कोई फ़ीस बाकी नहीं। अगले 7 दिन में रिन्यूअल नहीं।",
                          )
                        : t(
                            "Add your first member to start tracking renewals.",
                            "रिन्यूअल देखने के लिए पहला सदस्य जोड़ें।",
                          )}
                    </div>
                  )}
                </article>
                <div className="stack">
                  <article className="pad overview">
                    <h2>{t("Daily summary", "आज का सारांश")}</h2>
                    <div className="income earned">
                      <button
                        className="todayLink"
                        title={t("View today's payments", "आज के भुगतान देखें")}
                        onClick={() => showPayments(1)}
                      >
                        <small>
                          {totalNames[0]} · {date(now)}
                        </small>
                        <strong>
                          <Figure value={financial.today} />
                        </strong>
                        <IndianRupee />
                      </button>
                      <div
                        className="daySummary"
                        title={t(
                          "Today’s receipts, join dates and renewal starts",
                          "आज की रसीदें, सदस्य और रिन्यूअल शुरू",
                        )}
                      >
                        {[
                          [financial.todayCount, t("Receipts", "रसीदें")],
                          [financial.joined, t("Joined", "नए सदस्य")],
                          [financial.renewals, t("Renewals", "रिन्यूअल")],
                        ].map(([n, l]) => (
                          <div key={l}>
                            <b>{n}</b>
                            <small>{l}</small>
                          </div>
                        ))}
                      </div>
                    </div>
                    <button
                      className="spread line earned periodLink"
                      onClick={() => showPayments(3)}
                    >
                      {totalNames[1]}
                      <b className="flex">
                        <Figure value={financial.month} />
                        <ChevronRight />
                      </b>
                    </button>
                    <button
                      className="spread line outstanding"
                      onClick={() => go(1, 5)}
                    >
                      {totalNames[2]}
                      <b className="flex">
                        <Figure value={financial.outstanding} />
                        <ChevronRight />
                      </b>
                    </button>
                    <button
                      className="spread line periodLink"
                      onClick={() => showPayments(6)}
                    >
                      {t("This week", "इस सप्ताह")}
                      <b className="flex">
                        <Figure value={financial.week} />
                        <ChevronRight />
                      </b>
                    </button>
                    <button className="bare" onClick={() => go(2)}>
                      {t("View payments", "भुगतान देखें")}
                      <ArrowRight />
                    </button>
                  </article>
                  <article className="pad stack">
                    <h2>{t("Quick actions", "मुख्य काम")}</h2>
                    {addButton}
                    <button
                      onClick={() => {
                        go(1);
                        input.current?.focus();
                      }}
                    >
                      <RefreshCw />
                      {t("Renew", "रिन्यू करें")}
                    </button>
                    <button onClick={() => go(1, 5)}>
                      <Wallet />
                      {collect}
                    </button>
                  </article>
                </div>
              </div>
              <div className="lowerDashboard">
                <Distribution all={all} />
                <ActivityList book={b} />
              </div>
            </>
          )}
          {(page === 1 || page === 3) && (
            <>
              {page === 3 && (
                <>
                  <div className="dueSummary">
                    {[3, 4, 2, 5].map((st, i) => {
                      const count = groups[st];
                      return (
                        <button
                          key={st}
                          aria-pressed={status === st}
                          onClick={() => {
                            setCalendar(false);
                            choose(status === st ? 0 : st);
                            setFeeFilter("all");
                            skip(0);
                            filter(0);
                            search("");
                          }}
                        >
                          <span
                            className={
                              "tile " + ["red", "gold", "blue", "gold"][i]
                            }
                          >
                            {count}
                          </span>
                          {st === 5 ? totalNames[2] : statuses[st]}
                          {st === 5 && <b>{totals[2]}</b>}
                        </button>
                      );
                    })}
                    <button
                      aria-pressed={calendar && !query}
                      disabled={!!query}
                      onClick={() => setCalendar(!calendar)}
                    >
                      <CalendarDays />
                      {t("Calendar", "कैलेंडर")}
                    </button>
                  </div>
                  {calendar && !query && (
                    <RenewalCalendar
                      all={all}
                      showMember={(r) => open("profile", r)}
                    />
                  )}
                </>
              )}
              {page === 1 && (
                <>
                  <div className="registerScope">
                    {t(
                      "All current members · Totals before filters",
                      "सभी मौजूदा सदस्य · फ़िल्टर से पहले के आँकड़े",
                    )}
                  </div>
                  <div
                    className="memberAttention"
                    role="group"
                    aria-label={t("All live members", "सभी मौजूदा सदस्य")}
                  >
                    {[
                      {
                        st: 3,
                        title: renewalRequired(),
                        count: groups[3],
                        amount: quotes.expired,
                        Icon: RefreshCw,
                      },
                      {
                        st: 10,
                        title: t("Expiring Soon", "जल्द समाप्त"),
                        count: quotes.count,
                        amount: quotes.soon,
                        Icon: Clock3,
                      },
                      {
                        st: 5,
                        title: t("Outstanding Fees", "बाकी फ़ीस"),
                        count: financial.pending,
                        amount: financial.outstanding,
                        Icon: Wallet,
                      },
                    ].map(({ st, title, count, amount, Icon }) => (
                      <button
                        key={st}
                        className={"summaryAction group" + st}
                        aria-pressed={status === st}
                        onClick={() => {
                          choose(status === st ? 0 : st);
                          skip(0);
                          setFeeFilter("all");
                          filter(0);
                          search("");
                        }}
                      >
                        <span className="attentionIcon">
                          <Icon aria-hidden="true" />
                        </span>
                        <span>
                          <span className="attentionHeading">
                            {title}{" "}
                            {st === 10 && (
                              <span>{t("· 1–3 days", "· 1–3 दिन")}</span>
                            )}
                          </span>
                          <span className="attentionValue">
                            {st === 5
                              ? t("Actual dues", "वास्तविक बकाया")
                              : t("Est. renewal", "अनुमानित रिन्यूअल")}{" "}
                            <b>{money(amount)}</b>
                          </span>
                        </span>
                        <strong>
                          {count}
                          <span>
                            {t(count === 1 ? "member" : "members", "सदस्य")}
                          </span>
                        </strong>
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="spread tools">
                <div className="tabs">
                  {[
                    0,
                    ...base,
                    ...(pool.some((r) => fits(r, -1)) || plan < 0 ? [-1] : []),
                  ].map((n) => (
                    <button
                      key={n}
                      aria-pressed={plan === n}
                      className={plan === n ? "on" : ""}
                      onClick={() => {
                        filter(n);
                        skip(0);
                      }}
                    >
                      {!n
                        ? t("All plans", "सभी प्लान")
                        : n < 0
                          ? t("Other", "अन्य")
                          : term(n)}
                      <em>{pool.filter((r) => fits(r, n)).length}</em>
                    </button>
                  ))}
                </div>
                {addButton}
              </div>
              <article>
                <div className="bar">
                  <div className="flex">
                    <SlidersHorizontal />
                    <span>{t("Filter", "फ़िल्टर")}</span>
                    {selectBox(
                      t("Member filter", "सदस्य फ़िल्टर"),
                      page === 3
                        ? [
                            t("All reminders", "सभी रिमाइंडर"),
                            ...statuses.slice(1, 8),
                          ]
                        : statuses,
                      status,
                      (st) => {
                        choose(st);
                        setFeeFilter("all");
                      },
                    )}
                    {status === 5 && (
                      <b>
                        {money(
                          rows.reduce(
                            (n, r) =>
                              n +
                              shownDebts(r).reduce((v, h) => v + balance(h), 0),
                            0,
                          ),
                        )}
                      </b>
                    )}
                    {q ||
                    status ||
                    plan ||
                    order !== (page === 1 ? 6 : 0) ||
                    feeFilter !== "all" ? (
                      <button className="bare" onClick={() => go(page)}>
                        {clear}
                      </button>
                    ) : null}
                  </div>
                  <div className="flex">
                    <ArrowUpDown />
                    {selectBox(
                      t("Sort", "क्रम"),
                      [
                        next,
                        name,
                        joined,
                        payment,
                        duration,
                        t("Days left ↓", "बाकी दिन ↓"),
                        ...(page === 1
                          ? [t("Attention first", "ज़रूरी काम पहले")]
                          : []),
                      ],
                      order,
                      sort,
                    )}
                  </div>
                </div>
                {feeControls}
                {list(rows.slice(pos, pos + limit))}
              </article>
            </>
          )}
          {page === 2 && (
            <>
              <FinanceOverview
                onReport={() => open("report")}
                data={financial}
                onDebt={() => go(1, 5)}
                onRange={showPayments}
                onBucket={(from, to) => {
                  startAt(from);
                  endAt(to);
                  showPayments(5);
                }}
              />
              <article className="transactions">
                <div className="bar">
                  <div className="transactionTitle">
                    <h2>
                      {t("Transactions", "लेनदेन")} <em>{entries.length}</em>
                    </h2>
                    <div>
                      {t("Filtered total", "चुनी हुई कुल राशि")}{" "}
                      <b>
                        {invalidRange ? "—" : <Figure value={sum(entries)} />}
                      </b>
                    </div>
                  </div>
                  <div className="flex wrap">
                    {selectBox(
                      payment,
                      [
                        t("All dates", "सभी तारीख"),
                        t("Today", "आज"),
                        t("Yesterday", "कल"),
                        totalNames[1],
                        t("Previous month", "पिछला महीना"),
                        t("Custom dates", "तारीख चुनें"),
                        t("This week", "इस सप्ताह"),
                        t("This year", "इस साल"),
                      ],
                      range,
                      period,
                    )}
                    {range === 5 && (
                      <>
                        <input
                          type="date"
                          value={from}
                          aria-label={t("From", "से")}
                          max={to}
                          onChange={(e) => {
                            startAt(e.target.value);
                            skip(0);
                          }}
                        />
                        <input
                          type="date"
                          value={to}
                          aria-label={t("Through", "तक")}
                          min={from}
                          onChange={(e) => {
                            endAt(e.target.value);
                            skip(0);
                          }}
                        />
                      </>
                    )}
                    {selectBox(
                      mode,
                      [t("All methods", "सभी तरीके"), ...methods.map(way)],
                      methods.indexOf(method) + 1,
                      (i) => payBy(methods[i - 1] || ""),
                    )}
                    {(q || method || range !== 0) && (
                      <button
                        className="bare"
                        title={clear}
                        aria-label={clear}
                        onClick={() => go(2)}
                      >
                        <X /> {clear}
                      </button>
                    )}
                    <button
                      disabled={invalidRange || !entries.length}
                      onClick={() =>
                        run("csv", [
                          header,
                          ...entries.map(({ r, h }) => [
                            receiptNo(h),
                            r.name,
                            h.paid,
                            String(h.amount / 100),
                            way(h.method),
                            term(h.months),
                          ]),
                        ])
                      }
                    >
                      <Download />
                      CSV
                    </button>
                  </div>
                </div>
                {invalidRange ? (
                  <p role="alert">
                    {t(
                      "Choose both dates. The end date must be on or after the start date.",
                      "दोनों तारीखें चुनें। अंतिम तारीख शुरुआत से पहले नहीं हो सकती।",
                    )}
                  </p>
                ) : entries.length ? (
                  <table>
                    <thead>
                      <tr>
                        {[
                          receiptTitle,
                          member,
                          payment,
                          duration,
                          t("Method", "तरीका"),
                          amount,
                          t("Action", "विकल्प"),
                        ].map((a) => (
                          <th key={a}>{a}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {entries.slice(pos, pos + limit).map(({ r, h }) => (
                        <tr key={h.receipt} onClick={() => viewReceipt(r, h)}>
                          <td>
                            <button className="bare receiptCode">
                              {receiptNo(h)}
                            </button>
                          </td>
                          <td onClick={(e) => e.stopPropagation()}>
                            {identity(r)}
                          </td>
                          <td>{date(h.paid)}</td>
                          <td>{term(h.months)}</td>
                          <td>
                            <Method method={h.method} />
                          </td>
                          <td className="credit">
                            {money(h.amount)}
                            <ReceiptState row={h} />
                          </td>
                          <td>
                            <button
                              className="receiptAction"
                              aria-label={receiptTitle + " " + receiptNo(h)}
                              title={t("View receipt", "रसीद देखें")}
                            >
                              <ReceiptText />
                              <span>{receiptTitle}</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  empty
                )}
              </article>
            </>
          )}
          {[1, 2, 3].includes(page) && count > 0 && (
            <div className="pager flex">
              {pos + 1} – {Math.min(count, pos + limit)} / {count}
              <button
                aria-label={t("Previous", "पिछला")}
                disabled={!pos}
                onClick={() => {
                  skip(pos - limit);
                  showResults();
                }}
              >
                <ChevronLeft />
              </button>
              <button
                aria-label={t("Next", "अगला")}
                disabled={pos + limit >= count}
                onClick={() => {
                  skip(pos + limit);
                  showResults();
                }}
              >
                <ChevronRight />
              </button>
            </div>
          )}
          {page === 4 && (
            <article className="pad narrow">
              <h2>{folder}</h2>
              <p>{b.folder}</p>
              <div className="flex">
                <button onClick={() => run("folder")}>
                  {t("Change folder", "फ़ोल्डर बदलें")}
                </button>
                <button className="primary" onClick={() => run("backup")}>
                  <DatabaseBackup />
                  {backup}
                </button>
              </div>
              {details([
                [t("Last backup", "पिछला बैकअप"), date(b.last)],
                [t("Daily backup", "रोज़ बैकअप"), dailyBackupState],
              ])}
              {b.lastFile && (
                <div className="backupPath">
                  {t("Last verified backup", "पिछला जाँचा बैकअप")}
                  <small>{b.lastFile}</small>
                  <button onClick={() => run("reviewLast")}>
                    {t("Review last backup", "पिछला बैकअप जाँचें")}
                  </button>
                </div>
              )}
              <h3>{restore}</h3>
              <p>
                {t(
                  "Backups contain private photos and financial records. Keep copies on a secure drive. Choose an AG24 SQLite backup or original register JSON.",
                  "बैकअप में निजी फोटो और भुगतान हैं। सुरक्षित ड्राइव पर रखें। AG24 SQLite या पुराने रजिस्टर की JSON चुनें।",
                )}
              </p>
              <button onClick={() => run("choose")}>
                {t("Choose backup or import JSON", "बैकअप या JSON चुनें")}
              </button>
            </article>
          )}
          {page === 5 && (
            <div className="settings">
              <article className="pad excelBackup" aria-busy={excelBusy}>
                <div className="spread">
                  <h2>{t("Backup & Restore", "बैकअप और रिस्टोर")} · Excel</h2>
                  <span role="status">
                    {excelAction === "excelImport"
                      ? t("Checking workbook…", "फ़ाइल जाँच रहे हैं…")
                      : excelBusy
                        ? t("Working…", "काम जारी है…")
                        : excel.warning
                          ? t("Backup failed", "बैकअप विफल")
                          : excel.last
                            ? t("✓ Verified", "✓ जाँच पूरी")
                            : t(
                                "No Excel backup yet",
                                "अभी कोई Excel बैकअप नहीं",
                              )}
                  </span>
                </div>
                <div className="flex">
                  <button
                    className="primary exportExcel"
                    disabled={excelBusy}
                    onClick={() => run("excelExport")}
                  >
                    <Download />
                    {t("Export Full Backup (.xlsx)", "पूरा बैकअप सेव करें (.xlsx)")}
                  </button>
                  <button
                    className="importExcel"
                    disabled={excelBusy}
                    onClick={() => run("excelImport")}
                  >
                    <DatabaseBackup />
                    {t(
                      "Import & Restore Backup (.xlsx)",
                      "बैकअप से रिस्टोर करें (.xlsx)",
                    )}
                  </button>
                </div>
                {excel.last && (
                  <div className="excelLast">
                    <b>
                      {t("Last successful backup", "पिछला सफल बैकअप")} ·{" "}
                      {excelDate(excel.last.at)} · {excel.last.records}{" "}
                      {t("database records", "डेटाबेस रिकॉर्ड")}
                    </b>
                    <small>{excel.last.file}</small>
                  </div>
                )}
                <div className="flex">
                  <button disabled={excelBusy} onClick={() => run("excelOpen")}>
                    {t("Open Backup Folder", "बैकअप फ़ोल्डर खोलें")}
                  </button>
                  <label className="check">
                    <input
                      type="checkbox"
                      disabled={excelBusy}
                      checked={excel.auto}
                      onChange={(e) => run("excelAuto", e.target.checked)}
                    />
                    {t("Automatic Excel backup", "अपने आप Excel बैकअप")}
                  </label>
                </div>
                <div className="flex">
                  <small>
                    {t("Default folder", "तय फ़ोल्डर")} · {excel.folder}
                  </small>
                  <button
                    className="bare"
                    disabled={excelBusy}
                    onClick={() => run("excelFolder")}
                  >
                    {t("Change folder", "फ़ोल्डर बदलें")}
                  </button>
                </div>
                <small>
                  {t(
                    "Auto keeps seven daily copies and updates after changes. Manual exports are kept. Excel files contain readable personal and financial data. Store privately and keep the original unchanged.",
                    "ऑटो बैकअप बदलाव के बाद अपडेट होता है। सात दिनों की कॉपियाँ और सभी मैन्युअल बैकअप रहते हैं। Excel में निजी जानकारी और रकम पढ़ी जा सकती है। मूल फ़ाइल सुरक्षित रखें और उसे न बदलें।",
                  )}
                </small>
                {excel.recovery && (
                  <small>
                    {t(
                      "Recovery copy before Excel restore",
                      "रिस्टोर से पहले सुरक्षित कॉपी",
                    )}{" "}
                    · {excel.recovery}
                  </small>
                )}
              </article>
              <article className="pad">
                <div className="spread">
                  <h2>{s.gym}</h2>
                  <button className="primary" onClick={() => open("settings")}>
                    {t("Edit settings", "सेटिंग्स बदलें")}
                  </button>
                </div>
                {details([
                  [t("Owner", "मालिक"), s.owner],
                  [phone, s.mobile],
                  [address, s.address],
                ])}
                <h3>{t("Membership fees", "सदस्यता शुल्क")}</h3>
                {details(
                  Object.entries(s.fees).map(([n, v]) => [term(+n), money(v)]),
                )}
              </article>
              <div className="stack">
                <article className="pad">
                  <h2>{t("Preferences", "पसंद")}</h2>
                  {details([
                    [t("Language", "भाषा"), hi ? "हिन्दी" : "English"],
                    [
                      t("Theme", "थीम"),
                      hi
                        ? { dark: "गहरी", light: "हल्की", system: "सिस्टम" }[
                            s.theme
                          ]
                        : s.theme,
                    ],
                    [t("Daily backup", "रोज़ बैकअप"), dailyBackupState],
                  ])}
                  <button onClick={() => go(4)}>
                    {labels[4]}
                    <ChevronRight />
                  </button>
                </article>
              </div>
            </div>
          )}
        </main>
        {!modal && notice}
      </div>

      <dialog
        className={
          modal === "report"
            ? "receiptDialog reportDialog"
            : modal === "receipt"
              ? "receiptDialog"
              : ""
        }
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault();
          zoom ? enlarge("") : close();
        }}
        aria-labelledby="drawerHeading"
      >
        <div className="bar">
          <h2 id="drawerHeading">
            {
              {
                add,
                edit,
                renewGate: t("Before renewal", "रिन्यूअल से पहले"),
                renew: t("Renew membership", "सदस्यता रिन्यू करें"),
                collect,
                profile,
                removed: t("Payment removed", "भुगतान हटाया गया"),
                restorePreview: t(
                  "Review before restoring",
                  "रिस्टोर से पहले जाँचें",
                ),
                more: profile,
                report: t("Monthly report", "मासिक रिपोर्ट"),
                draft: t("WhatsApp reminder", "WhatsApp संदेश"),
                receipt: t("Receipt preview", "रसीद देखें"),
                settings: labels[5],
              }[modal]
            }
          </h2>
          {modal === "receipt" && receipt && removalButton(receipt)}
          <button title={cancel} onClick={close}>
            <X />
          </button>
        </div>
        {error && modal !== "draft" && <p role="alert">{error}</p>}
        {modal === "restorePreview" ? (
          <>
            <section className="restorePreview">
              <b>
                {d.imported
                  ? t("Selected JSON file", "चुनी JSON फ़ाइल")
                  : t("Selected backup", "चुना बैकअप")}
              </b>
              <div className="backupPath">{d.file}</div>
              {d.excel && (
                <div className="excelLast">
                  <b>
                    {t("✓ Validated", "✓ जाँच पूरी")} · {d.gym}
                  </b>
                  <small>
                    {t("Created", "बनाया गया")} · {excelDate(d.meta.created)}
                  </small>
                  <small>
                    AG24 {d.meta.app} · {t("Backup format", "बैकअप संस्करण")}{" "}
                    {d.meta.format} · SQLite {d.schema}
                  </small>
                </div>
              )}
              {d.backupDay && (
                <small>
                  {t("Backup date in filename", "फ़ाइल नाम में बैकअप की तारीख")} ·{" "}
                  {date(d.backupDay)}
                </small>
              )}
              <small>
                {t("File modified", "फ़ाइल बदली गई")} ·{" "}
                {new Date(d.modified).toLocaleString(hi ? "hi-IN" : "en-IN", {
                  dateStyle: "medium",
                  timeStyle: "medium",
                  timeZone: "Asia/Kolkata",
                })}{" "}
                IST
              </small>
              {!d.imported && (
                <p className="restoreRisk">
                  {t(
                    d.excel
                      ? "Newer entries will be replaced too. A verified recovery copy will be saved first."
                      : "This will replace your current register. A verified safety copy will be saved first.",
                    d.excel
                      ? "बैकअप के बाद की नई एंट्री भी बदल जाएँगी। पहले सुरक्षित कॉपी बनाकर जाँची जाएगी।"
                      : "मौजूदा रजिस्टर बदल जाएगा। पहले बैकअप बनाकर जाँचा जाएगा।",
                  )}
                </p>
              )}
              <table>
                <thead>
                  <tr>
                    <th>{t("Register", "रजिस्टर")}</th>
                    <th>{t("Current data", "मौजूदा डेटा")}</th>
                    <th>
                      {d.imported
                        ? t("Selected file", "चुनी फ़ाइल")
                        : t("Selected backup", "चुना बैकअप")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    [t("Member records", "सदस्य रिकॉर्ड"), "members"],
                    [t("Archived or deleted", "संग्रह या हटाए गए"), "inactive"],
                    [t("Payments", "भुगतान"), "payments"],
                    ...(d.excel
                      ? [
                          [t("Memberships", "सदस्यताएँ"), "memberships"],
                          [t("Receipts", "रसीदें"), "receipts"],
                          [
                            t("Photos and images", "फ़ोटो और चित्र"),
                            "attachments",
                          ],
                          [
                            t("Total database records", "कुल डेटाबेस रिकॉर्ड"),
                            "records",
                          ],
                        ]
                      : []),
                    [t("Collected", "कुल जमा"), "amount"],
                    [t("Outstanding", "बाकी फ़ीस"), "outstanding"],
                    [t("Last payment", "आखिरी भुगतान"), "lastPaid"],
                    ...(d.current.hidden || d.selected.hidden
                      ? [[t("Excluded records", "अलग रखे रिकॉर्ड"), "hidden"]]
                      : []),
                  ].map(([label, k]) => (
                    <tr key={k}>
                      <th scope="row">{label}</th>
                      {[d.current, d.selected].map((data, i) => (
                        <td key={i}>
                          {k === "lastPaid"
                            ? date(data[k])
                            : k === "amount" || k === "outstanding"
                              ? money(data[k])
                              : data[k]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p>
                {d.imported
                  ? t(
                      "This file merges with your register only if member IDs do not conflict.",
                      "रजिस्टर में पहले से रिकॉर्ड हों तो ID अलग होनी चाहिए।",
                    )
                  : t(
                      "Restoring replaces all current records, photos and settings. Changes made after this backup will be lost from this register.",
                      "रिस्टोर से मौजूदा रिकॉर्ड, फोटो और सेटिंग्स बदल जाएँगे। बैकअप के बाद के बदलाव इस रजिस्टर से हट जाएँगे।",
                    )}
              </p>
              {d.imported && (
                <small>
                  {t(
                    "A checked safety backup of your current register will be saved first.",
                    "पहले मौजूदा रजिस्टर का बैकअप बनाकर जाँचा जाएगा।",
                  )}
                </small>
              )}
            </section>
            <footer>
              <button onClick={close}>{cancel}</button>
              <button
                className="primary"
                disabled={!!(d.excel && excelBusy)}
                onClick={() => run("restore", { token: d.token })}
              >
                {d.excel
                  ? t("Confirm Restore", "रिस्टोर की पुष्टि करें")
                  : d.imported
                    ? t("Import JSON", "JSON लाएँ")
                    : t("Restore this backup", "यह बैकअप रिस्टोर करें")}
              </button>
            </footer>
          </>
        ) : modal === "renewGate" && m ? (
          <section className="renewGate">
            {bio}
            {details([
              [t("Outstanding fees", "बाकी फ़ीस"), money(memberBalance(m))],
              [
                t("Estimated renewal", "अनुमानित रिन्यूअल") +
                  " · " +
                  term(p.months),
                money(renewalPrice(p, s.fees)),
              ],
            ])}
            <p>
              {t(
                "Collect the outstanding balance first. Once it’s cleared, choose Renew Now on the profile. The renewal estimate hasn’t been charged.",
                "पहले बाकी फ़ीस लें। पूरा बकाया चुकने के बाद प्रोफ़ाइल से ‘अभी रिन्यू करें’ चुनें। अनुमानित रिन्यूअल फ़ीस जोड़ी नहीं गई है।",
              )}
            </p>
            <button className="primary" onClick={() => open("collect", m)}>
              <Wallet />
              {collectFee()}
            </button>
          </section>
        ) : modal === "removed" ? (
          <section className="removalResult">
            <p>
              {t(
                "Only the selected payment was removed. A verified backup was saved before the change.",
                "सिर्फ चुना भुगतान हटाया गया। बदलाव से पहले बैकअप बनाकर जाँचा गया।",
              )}
            </p>
            <p className="backupPath">{b.removalBackup}</p>
            <p>
              {t(
                "Undo is available for about 12 seconds. Restoring this backup later replaces the entire register, including any newer changes.",
                "लगभग 12 सेकंड तक ‘वापस लें’ उपलब्ध है। बाद में बैकअप रिस्टोर करने से नए बदलावों सहित पूरा रजिस्टर बदल जाएगा।",
              )}
            </p>
            <button type="button" onClick={close}>
              {t("Done", "ठीक है")}
            </button>
          </section>
        ) : (modal === "profile" || modal === "more") && m ? (
          <section>
            {bio}
            {m.history.length > 1 && (
              <div className="latestCaption">
                {t("Latest plan", "सबसे नया प्लान")}
              </div>
            )}
            <div
              className={
                "feeSummary " +
                paymentState(p) +
                (justAdded || receipt ? " postSave" : "")
              }
            >
              <div className="accountPanels">
                <section className="validityPanel">
                  <h3>
                    <CalendarDays />
                    {t("Membership validity", "सदस्यता अवधि")}
                  </h3>
                  <MembershipBadge daysLeft={left(m)} />
                  <div className="panelFacts">
                    <div>
                      {duration}
                      <b>{term(p.months)}</b>
                    </div>
                    <div>
                      {start}
                      <b>{date(p.start)}</b>
                    </div>
                    <div>
                      {t("Renewal date", "रिन्यूअल तारीख")}
                      <b>{date(due(m))}</b>
                    </div>
                  </div>
                  <RenewalCell
                    info={index.get(m)!.info}
                    start={p.start}
                    showDate={false}
                  />
                </section>
                <section className="paymentPanel">
                  <h3>
                    <Wallet />
                    {t("Payment status", "भुगतान की स्थिति")}
                  </h3>
                  <PaymentBadge kind={paymentState(p)} />
                  <div className="panelFacts feeAmounts">
                    <div>
                      {totalFee}
                      <b>{money(p.fee)}</b>
                    </div>
                    <div>
                      {paidAmount}
                      <b>{money(p.fee - balance(p))}</b>
                    </div>
                    <div className={balance(p) ? "hasDue" : "settled"}>
                      {remaining}
                      <b>{money(balance(p))}</b>
                    </div>
                  </div>
                  {p.fee > 0 && (
                    <progress
                      aria-label={paidAmount}
                      aria-valuetext={
                        money(p.fee - balance(p)) + " / " + money(p.fee)
                      }
                      value={p.fee - balance(p)}
                      max={p.fee}
                    />
                  )}
                  {periodPaid(p) && (
                    <small>
                      {t("Last payment", "पिछला भुगतान")} · {date(periodPaid(p))}
                    </small>
                  )}
                </section>
              </div>
              {(receipt || justAdded) && (
                <div className="flex feeNext">
                  <b role="status">
                    {receipt ? (
                      <>
                        {money(receipt.amount!)} · {saved}
                        {receipt.start !== p.start && (
                          <small>
                            {t("Earlier plan", "पुराना प्लान")} ·{" "}
                            {date(receipt.start)} · {remaining}{" "}
                            {money(receipt.remaining!)}
                          </small>
                        )}
                      </>
                    ) : (
                      saved
                    )}
                  </b>
                  {receipt && s.receipts && (
                    <button onClick={() => viewReceipt(m, receipt)}>
                      <ReceiptText />
                      {t("View receipt", "रसीद देखें")}
                    </button>
                  )}
                  <button onClick={close}>
                    {receipt && s.receipts
                      ? t("Later", "बाद में")
                      : !receipt && balance(p)
                        ? t("Collect later", "बाद में लें")
                        : t("Done", "ठीक है")}
                  </button>
                </div>
              )}
            </div>
            {m.history
              .slice(0, -1)
              .filter((h) => balance(h) > 0)
              .map((h) => (
                <div className="spread line earlierDebt" key={h.start}>
                  <span>
                    {t("Earlier plan", "पुराना प्लान")} · {date(h.start)}
                    <small>
                      {remaining} · {money(balance(h))}
                    </small>
                  </span>
                  {m.state === "live" && openPlans(m).length > 1 && (
                    <button onClick={() => open("collect", m, undefined, h)}>
                      {collect}
                    </button>
                  )}
                </div>
              ))}
            {m.state === "live" && (
              <div className="flex wrap profileActions">
                <button
                  className="primary"
                  onClick={() =>
                    open(
                      memberBalance(m) ? "collect" : "renew",
                      m,
                      undefined,
                      balance(p) ? p : undefined,
                    )
                  }
                >
                  {memberBalance(m) ? <Wallet /> : <RefreshCw />}
                  {memberBalance(m)
                    ? collect
                    : left(m) <= 0
                      ? renewNow()
                      : renew}
                </button>
                {!receipt && !justAdded && recentReceipt && (
                  <button onClick={() => viewReceipt(m, recentReceipt)}>
                    <ReceiptText />
                    {t("Latest receipt", "पिछली रसीद")}
                  </button>
                )}
                <button onClick={() => open("edit", m)}>{edit}</button>
                <button onClick={() => open("draft", m)}>
                  <WhatsAppIcon />
                  WhatsApp
                </button>
              </div>
            )}
            {modal !== "more" && (
              <>
                {details([
                  [joined, date(m.joined)],
                  [address, m.address],
                  [notes, m.notes],
                ])}
                <h3>{t("Membership timeline", "सदस्यता का क्रम")}</h3>
                <div className="timeline">
                  {m.history
                    .slice()
                    .reverse()
                    .map((h, i) => (
                      <div key={h.start}>
                        <b>
                          {i === m.history.length - 1
                            ? t("First plan", "पहला प्लान")
                            : t("Renewed", "रिन्यूअल")}{" "}
                          · {term(h.months)} · {money(h.fee)}
                        </b>
                        <small>
                          {date(h.start)} – {date(shift(end(h), -1))}
                        </small>
                      </div>
                    ))}
                </div>
                <h3>{t("Payment history", "भुगतान का रिकॉर्ड")}</h3>
                {m.history
                  .flatMap((h): Period[] => {
                    const rows = transactions(h);
                    return rows.length ? rows : [h];
                  })
                  .reverse()
                  .sort((a, b) =>
                    (b.paid || b.start).localeCompare(a.paid || a.start),
                  )
                  .map((h) => (
                    <div className="spread line" key={h.receipt || h.start}>
                      <div>
                        {h.paid
                          ? date(h.paid) +
                            " · " +
                            way(h.method) +
                            " · " +
                            money(h.amount!)
                          : money(h.fee)}
                        <small>
                          {term(h.months)} · {date(h.start)} –{" "}
                          {date(shift(end(h), -1))}
                        </small>
                        {h.paid && <ReceiptState row={h} />}
                      </div>
                      {h.paid ? (
                        <div className="flex historyActions">
                          <button onClick={() => viewReceipt(m, h)}>
                            <Printer />
                            {receiptNo(h)}
                          </button>
                          {removalButton(h, true)}
                        </div>
                      ) : (
                        stateLabel(paymentState(h))
                      )}
                    </div>
                  ))}
              </>
            )}
            <div className="flex secondary">
              {m.state === "live"
                ? [
                    [archive, "archive"],
                    [remove, "deleted"],
                  ].map(([label, a]) => (
                    <button
                      key={a}
                      onClick={() =>
                        confirm(
                          [
                            label + " · " + m.name + " (" + m.id + ")?",
                            t(
                              "Payments and receipts stay in history.",
                              "पुराने भुगतान और रसीदें सुरक्षित रहेंगी।",
                            ),
                            memberBalance(m)
                              ? money(memberBalance(m)) +
                                t(
                                  " will be excluded from outstanding fees until restored.",
                                  " वापस लाने तक कुल बकाया में नहीं जुड़ेंगे।",
                                )
                              : "",
                            t(
                              "To restore, open Members → ",
                              "वापस लाने के लिए सदस्य → ",
                            ) +
                              statuses[a === "archive" ? 8 : 9] +
                              t(" → Restore.", " → वापस लाएँ चुनें।"),
                          ]
                            .filter(Boolean)
                            .join("\n"),
                        ) && run(a, { id })
                      }
                    >
                      {label}
                    </button>
                  ))
                : action(m)}
            </div>
          </section>
        ) : modal === "report" ? (
          <MonthReport book={b} financial={financial} run={run} />
        ) : modal === "draft" && m ? (
          <section className="draft">
            {bio}
            <WhatsAppDraft
              member={m}
              book={b}
              preferred={d.preferred}
              run={run}
              edited={() => {
                dirty.current = true;
                err("");
              }}
              resetError={() => err("")}
              error={error}
            />
          </section>
        ) : modal === "receipt" && receipt ? (
          <>
            <ReceiptPaper
              m={m}
              s={s}
              h={receipt}
              number={receiptNo(receipt)}
              size={size}
            />
            <footer>
              <button
                disabled={printing}
                onClick={() => run("pdf", { number: receiptNo(receipt), size })}
              >
                <Download />
                {t("Save as PDF", "PDF सेव करें")}
              </button>
              <button
                className="primary"
                disabled={printing}
                onClick={() =>
                  run("print", { number: receiptNo(receipt), size })
                }
              >
                <Printer />
                {t("Print Receipt", "रसीद प्रिंट करें")}
              </button>
              <label className="paperSize">
                {t("Paper size", "कागज़")}
                <select
                  disabled={printing}
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                >
                  <option>A4</option>
                  <option>A5</option>
                </select>
              </label>
            </footer>
          </>
        ) : modal ? (
          form
        ) : null}
        {modal && notice}
        {zoom && (
          <button className="zoom" onClick={() => enlarge("")}>
            <img src={zoom} />
            <X />
          </button>
        )}
      </dialog>
    </div>
  );
}
const root = createRoot(document.getElementById("root")!);
ipc("read").then((b: Book) => root.render(<App initial={b} />));

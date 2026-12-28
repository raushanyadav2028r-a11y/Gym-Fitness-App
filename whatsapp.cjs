const { validMobile, transactions, memberBalance } = require("./billing.cjs");
const { days, end } = require("./dates.cjs");

// The register stores Indian mobile numbers. Never guess a country for a foreign prefix.
function whatsappNumber(raw) {
  if (typeof raw !== "string") return "";
  const compact = raw
    .trim()
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/[ ()-]/g, "");
  const match = /^(?:(?:\+?91)|0)?([6-9]\d{9})$/.exec(compact);
  return match && validMobile(match[1]) ? "91" + match[1] : "";
}

function reminderContext(member, day) {
  const plan = member.history.at(-1);
  const left = days(end(plan), day);
  const owed = memberBalance(member);
  const payments = member.history
    .flatMap(transactions)
    .filter(
      (row) => row.receipt && row.amount > 0 && row.paid && row.paid <= day,
    )
    .reverse()
    .sort((a, b) => b.paid.localeCompare(a.paid));
  const kinds = [];
  if (owed > 0) kinds.push("pending");
  if (left < 0) kinds.push("expired");
  else if (left <= 7) kinds.push("renew");
  if (member.history.length === 1 && plan.start <= day && left > 0)
    kinds.push("welcome");
  if (payments.length) kinds.push("confirmation");
  return { owed, left, payments, kinds };
}

function chatLink(book, request, rev, day) {
  if (!Number.isInteger(rev) || rev !== book.rev || request?.day !== day)
    throw Error("Unavailable draft");
  const member = book.ms.find((m) => m.id === request.id);
  const number = whatsappNumber(member?.phone);
  if (
    !number ||
    number !== request.number ||
    member.sample ||
    member.state !== "live"
  )
    throw Error("Unavailable recipient");
  const message = request.message;
  if (typeof message !== "string" || !message.trim() || message.length > 3000)
    throw Error("Invalid message");
  return "https://wa.me/" + number + "?text=" + encodeURIComponent(message);
}
module.exports = { whatsappNumber, reminderContext, chatLink };

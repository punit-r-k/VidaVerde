import { z } from "zod";
import { gunzipSync } from "node:zlib";
import { easyPostRequest, isEasyPostTestMode } from "./easypost.js";
import { stripeRequest } from "./stripe.js";
import { readBoundedTextBody } from "./requestBody.js";

const DAY_MS = 86_400_000;
const REPORT_PAGE_SIZE = 500;
const MAX_REPORT_BYTES = 8 * 1024 * 1024;
const PAYMENT_LOG_COLUMNS = ["created_at", "id", "status", "source_type", "target_type", "charge_type",
  "amount", "balance", "description", "shipment_id", "tracker_id", "insurance_id", "other",
  "amount_label_fee", "amount_postage_fee", "amount_tracker_fee", "amount_insurance_fee", "amount_delta_fee", "amount_convenience_fee"];
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
});
const dateFields = { start: dateSchema, end: dateSchema };
const validWindow = ({ start, end }) => start <= end &&
  (Date.parse(end) - Date.parse(start)) / DAY_MS < 31;
export const financialReportSchema = z.object(dateFields).strict().refine(validWindow);
export const financialQuerySchema = z.discriminatedUnion("view", [
  z.object({ view: z.literal("summary") }).strict(),
  z.object({
    view: z.literal("stripe"), ...dateFields,
    cursor: z.string().regex(/^txn_[A-Za-z0-9_]{1,180}$/).optional()
  }).strict().refine(validWindow),
  z.object({
    view: z.literal("easypost"),
    report: z.string().regex(/^plrep_[A-Za-z0-9]{1,100}$/),
    offset: z.coerce.number().int().min(0).max(100_000).default(0)
  }).strict()
]);

// EasyPost returns dollar strings with sub-cent precision. Round only at the
// reporting boundary and keep the original amount for invoice reconciliation.
export function dollarsToCents(value) {
  const text = String(value ?? "").trim().replace(/^\$/, "");
  const match = /^(-?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,8}))?$/.exec(text);
  if (!match) return null;
  const fraction = (match[3] || "").padEnd(3, "0");
  let cents = BigInt(match[2].replaceAll(",", "")) * 100n + BigInt(fraction.slice(0, 2));
  if (Number(fraction[2]) >= 5) cents += 1n;
  if (match[1]) cents = -cents;
  const result = Number(cents);
  return Number.isSafeInteger(result) ? result : null;
}

const integerAmount = (value) => Number.isSafeInteger(value) ? value : null;
const safeText = (value, max = 250) => String(value ?? "").slice(0, max);
const isoDate = (value) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};
const safeId = (value) => /^[A-Za-z0-9_-]{1,200}$/.test(String(value || "")) ? value : "";
const stripeMode = () => /^(?:sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY || "") ? "production" : "test";
const scopeId = (service, mode, account) => `${service}:${mode}:${account}`;

export function normalizeEasyPostPayment(row, { account, report }) {
  const amount = dollarsToCents(row.amount);
  const type = safeText(row.charge_type, 80);
  const source = safeText(row.source_type, 80);
  const target = safeText(row.target_type, 80);
  // The report's amount is unsigned. Source/target identify the wallet direction.
  const direction = target === "user" && source !== "user" ? 1 :
    source === "user" && target !== "user" ? -1 : null;
  const status = safeText(row.status, 50);
  const posted = status === "complete" || status === "creditable";
  const net = direction !== null && amount !== null ? direction * Math.abs(amount) : null;
  const transfer = ["recharge", "payment_refund", "partial_refund"].includes(type);
  const spend = ["service_fee", "subscription", "insurance"].includes(type);
  const refund = type === "refund";
  const convenience = dollarsToCents(row.amount_convenience_fee);
  const known = transfer || spend || refund;
  // Unclassified manual adjustments remain visible without inventing an expense.
  const expense = net === null || !known ? null : transfer ? (convenience ?? 0) : -net;
  const id = safeId(row.id);
  const created = isoDate(row.created_at);
  if (!id || !created || amount === null) throw new Error("Invalid payment log row.");
  return {
    service: "EasyPost", account, mode: "production", id, created,
    currency: "USD", divisor: 100, type, status, source, target,
    gross: amount, fee: null, net, balance: dollarsToCents(row.balance), expense,
    posted, review: !known || net === null || status === "creditable",
    reference: safeId(row.shipment_id) || safeId(row.tracker_id) || safeId(row.insurance_id),
    description: safeText(row.description, 500), report,
    raw_amount: safeText(row.amount, 40),
    postage: dollarsToCents(row.amount_postage_fee),
    label: dollarsToCents(row.amount_label_fee),
    tracking: dollarsToCents(row.amount_tracker_fee),
    insurance: dollarsToCents(row.amount_insurance_fee),
    adjustment: dollarsToCents(row.amount_delta_fee), convenience
  };
}

export function normalizeStripeTransaction(row, { account, mode }) {
  const amount = integerAmount(row.amount);
  const fee = integerAmount(row.fee);
  const net = integerAmount(row.net);
  const currency = String(row.currency || "").toUpperCase();
  const id = safeId(row.id);
  const created = isoDate(Number(row.created) * 1000);
  if (!id || !created || !/^[A-Z]{3}$/.test(currency) ||
      amount === null || fee === null || net === null || amount - fee !== net) {
    throw new Error("Invalid balance transaction.");
  }
  const zeroDecimal = /^(BIF|CLP|DJF|GNF|JPY|KMF|KRW|MGA|PYG|RWF|UGX|VND|VUV|XAF|XOF|XPF)$/;
  const divisor = zeroDecimal.test(currency) ? 1 : /^(BHD|JOD|KWD|OMR|TND)$/.test(currency) ? 1000 : 100;
  const type = safeText(row.type, 80);
  const category = safeText(row.reporting_category, 80);
  const expense = ["stripe_fee", "stripe_fx_fee", "tax_fee"].includes(type) ? -net : fee;
  const transfer = /^(payout|transfer|topup)/.test(type);
  return {
    service: "Stripe", account, mode, id, created, currency, divisor,
    type, status: safeText(row.status, 50),
    source: amount >= 0 ? (transfer ? "Bank / transfer" : "Customer / adjustment") : "Stripe balance",
    target: amount >= 0 ? "Stripe balance" : (transfer ? "Bank / transfer" : "Refund / fee / adjustment"),
    gross: amount, fee, net, expense, balance: null,
    // Pending Stripe transactions already affect its pending balance.
    posted: ["available", "pending"].includes(row.status),
    review: category === "other" || type === "adjustment",
    reference: safeId(typeof row.source === "string" ? row.source : row.source?.id),
    // Provider descriptions can contain customer PII; expose category instead.
    description: category, raw_amount: String(amount),
    available_on: isoDate(Number(row.available_on) * 1000)
  };
}

// RFC 4180 parser: quoted commas/newlines, escaped quotes and UTF-8 BOM.
export function parseFinancialCsv(text) {
  const records = [];
  let record = [], field = "", quoted = false, closed = false;
  const input = String(text).replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') { quoted = false; closed = true; }
      else field += ch;
    } else if (ch === '"' && field === "" && !closed) quoted = true;
    else if (ch === ",") { record.push(field); field = ""; closed = false; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i += 1;
      record.push(field);
      if (record.some((value) => value !== "")) records.push(record);
      record = []; field = ""; closed = false;
    } else {
      if (closed || ch === '"') throw new Error("Invalid report CSV.");
      field += ch;
    }
  }
  if (quoted) throw new Error("Incomplete report CSV.");
  if (field || record.length || closed) { record.push(field); records.push(record); }
  const headers = records.shift() || [];
  if (!headers.length || new Set(headers).size !== headers.length ||
      !["id", "created_at", "amount", "balance", "status", "source_type", "target_type", "charge_type"].every((name) => headers.includes(name))) {
    throw new Error("Unexpected payment log columns.");
  }
  if (records.length > 100_000) throw new Error("Report is too large. Select a shorter date range.");
  return records.map((values) => {
    if (values.length !== headers.length) throw new Error("Incomplete payment log row.");
    return Object.fromEntries(headers.map((key, i) => [key, values[i]]));
  });
}

export function validateReportUrl(value) {
  const url = new URL(value);
  const providerHost = url.hostname.endsWith(".easypost.com");
  const s3Host = /^(?:[a-z0-9.-]+\.)?s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname);
  if (url.protocol !== "https:" || url.username || url.password || url.port || (!providerHost && !s3Host)) {
    throw new Error("Unsupported report download host.");
  }
  return url;
}

async function downloadReport(value, fetchImpl) {
  const response = await fetchImpl(validateReportUrl(value), {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error("Report download unavailable.");
  // Some accounts receive a gzip file instead of an uncompressed CSV.
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      size += chunk.byteLength;
      if (size > MAX_REPORT_BYTES) throw new Error("Report too large.");
      chunks.push(chunk);
    }
  } finally { await reader.cancel(); }
  let bytes = Buffer.concat(chunks);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes, { maxOutputLength: MAX_REPORT_BYTES });
  // Reuse the strict UTF-8 decoder and byte budget used at transport boundaries.
  const decoded = await readBoundedTextBody(new Response(bytes), { maxBytes: MAX_REPORT_BYTES });
  if (!decoded.ok) throw new Error("Invalid report encoding.");
  return parseFinancialCsv(decoded.text);
}

const reportMetadata = (report) => {
  if (!/^plrep_[A-Za-z0-9]+$/.test(report?.id || "") || report.mode !== "production") {
    throw new Error("Unexpected financial report.");
  }
  return {
    id: report.id, status: ["available", "empty", "failed"].includes(report.status) ? report.status : "new",
    start: report.start_date, end: report.end_date, created: report.created_at
  };
};

// Dependency injection keeps tests entirely offline and unable to spend money.
export function createFinancialService({
  easyPost = easyPostRequest, stripe = stripeRequest,
  fetchImpl = (...args) => fetch(...args), now = () => new Date()
} = {}) {
  const stripeGet = async (path) => {
    const result = await stripe(path, { method: "GET", timeoutMs: 10_000 });
    if (!result.ok) throw new Error("Stripe reporting unavailable.");
    return result.data;
  };
  const easyPostGet = (path) => easyPost(path, { timeoutMs: 10_000 });
  const requireEasyPost = () => {
    if (!process.env.EASYPOST_API_KEY || isEasyPostTestMode()) {
      throw new Error("EasyPost wallet reporting requires the production account.");
    }
  };
  return {
    async summary() {
      const results = await Promise.allSettled([
        (async () => {
          requireEasyPost();
          const user = await easyPostGet("/users");
          const balance = dollarsToCents(user.balance);
          if (!safeId(user.id) || balance === null) throw new Error("Invalid account.");
          // User responses and update examples use USD strings ("20.00") for
          // recharge values, including the threshold. Preserve that precision.
          const threshold = dollarsToCents(user.recharge_threshold);
          return { service: "EasyPost", account: user.id, mode: "production", currency: "USD", divisor: 100,
            available: balance, pending: null, threshold, recharge: dollarsToCents(user.recharge_amount),
            status: balance < 0 ? "Negative wallet balance" : balance === 0 ? "Wallet empty" :
              threshold !== null && balance <= threshold ? "At / below recharge threshold" : "Funded",
            checked_at: now().toISOString() };
        })(),
        (async () => {
          if (!process.env.STRIPE_SECRET_KEY) throw new Error("Not connected.");
          const [balance, account] = await Promise.all([stripeGet("/v1/balance"), stripeGet("/v1/account")]);
          if (!safeId(account.id) || typeof balance.livemode !== "boolean" ||
              balance.livemode !== (stripeMode() === "production")) throw new Error("Invalid account.");
          if (!Array.isArray(balance.available) || !Array.isArray(balance.pending)) throw new Error("Invalid balance.");
          const currencies = new Set([...balance.available, ...balance.pending].map((row) => row.currency));
          if (!currencies.size) throw new Error("No balance currencies returned.");
          return [...currencies].map((currency) => {
            const available = (balance.available || []).filter((row) => row.currency === currency);
            const pending = (balance.pending || []).filter((row) => row.currency === currency);
            if (![...available, ...pending].every((row) => Number.isSafeInteger(row.amount))) throw new Error("Invalid balance.");
            return { service: "Stripe", account: account.id, mode: stripeMode(), currency: String(currency).toUpperCase(),
              available: available.reduce((sum, row) => sum + row.amount, 0),
              pending: pending.reduce((sum, row) => sum + row.amount, 0),
              divisor: normalizeStripeTransaction({ id: "txn_scale", amount: 0, fee: 0, net: 0, currency, created: 0 }, { account: account.id, mode: stripeMode() }).divisor,
              status: "Connected", checked_at: now().toISOString() };
          });
        })()
      ]);
      const balances = [], connections = [];
      results.forEach((result, index) => {
        const service = index === 0 ? "EasyPost" : "Stripe";
        if (result.status === "fulfilled") {
          const rows = [result.value].flat();
          balances.push(...rows);
          connections.push({ service, status: "connected", account: rows[0]?.account, mode: rows[0]?.mode });
        } else connections.push({ service, status: "unavailable", message: service === "EasyPost" && isEasyPostTestMode() ?
          "Test key: wallet billing is production-only." : "Check server credentials and billing read permissions; balance is unknown." });
      });
      for (const service of ["Vercel", "Supabase", "Email / Google Workspace", "Domain / other services"]) {
        connections.push({ service, status: "manual", message: "Billing is not connected. Record actual invoices and payments in Service Expenses." });
      }
      return { balances, connections, checked_at: now().toISOString() };
    },
    async stripePage({ start, end, cursor }) {
      const account = await stripeGet("/v1/account");
      if (!safeId(account.id)) throw new Error("Invalid account.");
      const query = new URLSearchParams({ limit: "100", "created[gte]": String(Date.parse(start) / 1000),
        "created[lt]": String((Date.parse(end) + DAY_MS) / 1000) });
      if (cursor) query.set("starting_after", cursor);
      const data = await stripeGet(`/v1/balance_transactions?${query}`);
      if (!Array.isArray(data.data) || typeof data.has_more !== "boolean") throw new Error("Invalid page.");
      const rows = data.data.map((row) => normalizeStripeTransaction(row, { account: account.id, mode: stripeMode() }));
      const next = data.has_more ? rows.at(-1)?.id : null;
      if (data.has_more && (!next || next === cursor)) throw new Error("Pagination did not advance.");
      return { rows, next, scope: scopeId("Stripe", stripeMode(), account.id) };
    },
    async requestReport({ start, end }) {
      requireEasyPost();
      // Reuse recent matching requests, including a retry after a lost response.
      // No scheduled trigger creates reports; a sheet document lock serializes imports.
      const recent = await easyPostGet("/reports/payment_log?page_size=100");
      const existing = (recent.reports || []).find((report) => report.start_date === start &&
        report.end_date === end && report.mode === "production" && report.status !== "failed" &&
        PAYMENT_LOG_COLUMNS.every((column) => (Array.isArray(report.columns) ? report.columns : String(report.columns || "").split(",")).includes(column)) &&
        Date.parse(report.created_at) >= now().getTime() - 5 * 60_000);
      const report = existing || await easyPost("/reports/payment_log", { method: "POST", timeoutMs: 10_000,
        body: { start_date: start, end_date: end, send_email: false, include_children: false,
          columns: PAYMENT_LOG_COLUMNS } });
      return reportMetadata(report);
    },
    async easyPostPage({ report: id, offset = 0 }) {
      requireEasyPost();
      const report = await easyPostGet(`/reports/${encodeURIComponent(id)}`);
      const metadata = reportMetadata(report);
      if (metadata.status !== "available") return { report: metadata, rows: [], next: null };
      const [user, records] = await Promise.all([easyPostGet("/users"), downloadReport(report.url, fetchImpl)]);
      if (!safeId(user.id)) throw new Error("Invalid account.");
      if (offset > records.length) throw new Error("Invalid report offset.");
      const rows = records.slice(offset, offset + REPORT_PAGE_SIZE).map((row) => normalizeEasyPostPayment(row, { account: user.id, report: id }));
      return { report: metadata, rows, total: records.length,
        next: offset + REPORT_PAGE_SIZE < records.length ? offset + REPORT_PAGE_SIZE : null,
        scope: scopeId("EasyPost", "production", user.id) };
    }
  };
}

import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import {
  createFinancialService, dollarsToCents, financialQuerySchema, financialReportSchema,
  normalizeEasyPostPayment, normalizeStripeTransaction, parseFinancialCsv, validateReportUrl
} from "../lib/serviceFinancials.js";

const walletRow = (values = {}) => ({ id: "paylog_1", created_at: "2026-09-02T12:00:00Z",
  status: "complete", source_type: "user", target_type: "easypost_bank", charge_type: "service_fee",
  amount: "$12.50000", balance: "$87.50000", amount_postage_fee: "$12.50", ...values });
const wallet = (row = {}) => normalizeEasyPostPayment(walletRow(row), { account: "user_1", report: "plrep_1" });
const stripeRow = (values = {}) => ({ id: "txn_1", created: 1788343200, amount: 10000, fee: 320, net: 9680,
  currency: "usd", status: "available", type: "charge", reporting_category: "charge", ...values });
const stripe = (row = {}) => normalizeStripeTransaction(stripeRow(row), { account: "acct_1", mode: "production" });
const csvHeader = "created_at,id,status,source_type,target_type,charge_type,amount,balance,description";
const csvRow = (id = "paylog_1") => `2026-09-02T12:00:00Z,${id},complete,user,easypost_bank,service_fee,$12.50,$87.50,"Postage, label"`;
const production = (t) => {
  const original = process.env.EASYPOST_API_KEY;
  process.env.EASYPOST_API_KEY = "production-fixture";
  t.after(() => { if (original === undefined) delete process.env.EASYPOST_API_KEY; else process.env.EASYPOST_API_KEY = original; });
};

test("dollar strings use exact cent rounding and retain invalid amounts as unknown", () => {
  for (const [input, expected] of [["0", 0], ["$1,234.56500", 123457], ["-1.005", -101], ["1.00499", 100],
    ["", null], [null, null], ["1,2.00", null], ["1e3", null], ["9007199254740993", null]]) assert.equal(dollarsToCents(input), expected);
  assert.equal(wallet({ amount: "0.00499" }).raw_amount, "0.00499");
});

test("wallet funding, postage, refunds and included fees do not double count expenses", () => {
  const funding = wallet({ charge_type: "recharge", source_type: "bank_account", target_type: "user", amount: "100.00" });
  assert.equal(funding.net, 10000);
  assert.equal(funding.expense, 0);
  const postage = wallet();
  assert.equal(postage.net, -1250);
  assert.equal(postage.expense, 1250);
  assert.equal(postage.postage, 1250);
  const refund = wallet({ source_type: "refund", target_type: "user", charge_type: "refund" });
  assert.equal(refund.net, 1250);
  assert.equal(refund.expense, -1250);
  assert.equal(wallet({ source_type: "credit_card", target_type: "user", charge_type: "recharge", amount_convenience_fee: "3.75" }).expense, 375);
  assert.equal(wallet({ charge_type: "payment_refund", target_type: "bank_account" }).expense, 0);
});

test("pending, rejected, provisional credits and unknown movements remain visible", () => {
  assert.equal(wallet({ status: "pending" }).posted, false);
  assert.equal(wallet({ status: "failure" }).posted, false);
  assert.equal(wallet({ status: "creditable" }).posted, true);
  assert.equal(wallet({ status: "creditable" }).review, true);
  const unknown = wallet({ charge_type: "new_provider_fee", source_type: "new_source", target_type: "new_target" });
  assert.equal(unknown.net, null);
  assert.equal(unknown.expense, null);
  assert.equal(unknown.review, true);
  assert.throws(() => wallet({ amount: "unavailable" }));
});

test("Stripe charges, payouts, fee debits and refunds reconcile without treating transfers as costs", () => {
  assert.equal(stripe().expense, 320);
  assert.equal(stripe({ type: "payout", amount: -9680, net: -9680, fee: 0 }).expense, 0);
  assert.equal(stripe({ type: "stripe_fee", amount: -250, net: -250, fee: 0 }).expense, 250);
  assert.equal(stripe({ type: "refund", amount: -10000, fee: -320, net: -9680 }).expense, -320);
  assert.equal(stripe({ currency: "jpy" }).divisor, 1);
  assert.equal(stripe({ currency: "bhd" }).divisor, 1000);
  assert.equal(stripe({ description: "Private customer name" }).description, "charge");
  assert.throws(() => stripe({ net: 10000 }));
});

test("financial queries validate calendar dates, report IDs, cursor bounds and 31-day windows", () => {
  assert.equal(financialReportSchema.safeParse({ start: "2026-01-01", end: "2026-01-31" }).success, true);
  for (const range of [{ start: "2026-01-01", end: "2026-02-01" }, { start: "2026-02-30", end: "2026-03-01" },
    { start: "2026-03-02", end: "2026-03-01" }]) assert.equal(financialReportSchema.safeParse(range).success, false);
  assert.equal(financialQuerySchema.safeParse({ view: "easypost", report: "../../users" }).success, false);
  assert.equal(financialQuerySchema.safeParse({ view: "easypost", report: "plrep_1", offset: -1 }).success, false);
  assert.equal(financialQuerySchema.safeParse({ view: "summary", secret: "anything" }).success, false);
});

test("CSV parsing preserves quoted descriptions and refuses incomplete financial records", () => {
  const rows = parseFinancialCsv("\uFEFF" + csvHeader + "\r\n" + csvRow().replace('"Postage, label"', '"Postage,\n""label"""') + "\r\n");
  assert.equal(rows[0].description, 'Postage,\n"label"');
  for (const csv of ["id,amount\nx,1", csvHeader + "\n" + csvRow() + ',unexpected', csvHeader + '\n"unterminated']) assert.throws(() => parseFinancialCsv(csv));
});

test("report downloads accept only provider HTTPS hosts and never accept user URLs", () => {
  assert.equal(validateReportUrl("https://easypost-files.s3.us-west-2.amazonaws.com/report.csv?signature=hidden").hostname, "easypost-files.s3.us-west-2.amazonaws.com");
  for (const url of ["http://reports.easypost.com/file", "https://localhost/file", "https://127.0.0.1/file",
    "https://reports.easypost.com.attacker.test/file", "https://user:pass@reports.easypost.com/file", "https://reports.easypost.com:8443/file"]) assert.throws(() => validateReportUrl(url));
});

test("test credentials skip EasyPost billing and provider failures do not expose raw errors", async (t) => {
  const original = process.env.EASYPOST_API_KEY;
  process.env.EASYPOST_API_KEY = "EZTK_fixture";
  t.after(() => { if (original === undefined) delete process.env.EASYPOST_API_KEY; else process.env.EASYPOST_API_KEY = original; });
  let calls = 0;
  const service = createFinancialService({ easyPost: async () => { calls += 1; }, stripe: async () => { throw new Error("private-token-and-customer"); } });
  const data = await service.summary();
  assert.equal(calls, 0);
  assert.equal(data.balances.length, 0);
  assert.match(data.connections[0].message, /production-only/);
  assert.doesNotMatch(JSON.stringify(data), /private-token-and-customer/);
  await assert.rejects(service.requestReport({ start: "2026-09-01", end: "2026-09-02" }));
  assert.equal(calls, 0);
});

test("wallet snapshot converts provider dollar strings for balance, threshold and recharge", async (t) => {
  production(t);
  const service = createFinancialService({ easyPost: async () => ({ id: "user_1", balance: "25.00", recharge_amount: "100.00", recharge_threshold: "25.00", api_keys: ["private"] }),
    stripe: async () => { throw new Error("unavailable"); } });
  const data = await service.summary();
  assert.equal(data.balances[0].threshold, 2500);
  assert.equal(data.balances[0].recharge, 10000);
  assert.match(data.balances[0].status, /threshold/);
  assert.doesNotMatch(JSON.stringify(data), /api_keys|private/);
});

test("report creation reuses a matching report and explicitly disables email", async (t) => {
  production(t);
  const requests = [], now = new Date("2026-09-03T12:00:00Z");
  let existing;
  const service = createFinancialService({ now: () => now, easyPost: async (path, options) => {
    requests.push({ path, options });
    if (options.method !== "POST") return { reports: existing ? [existing] : [] };
    existing = { id: "plrep_1", status: "new", mode: "production", start_date: "2026-09-01", end_date: "2026-09-02", created_at: now.toISOString(), columns: options.body.columns };
    return existing;
  } });
  const first = await service.requestReport({ start: "2026-09-01", end: "2026-09-02" });
  assert.equal(first.id, "plrep_1");
  assert.equal(requests[1].options.body.send_email, false);
  assert.equal(requests[1].options.body.include_children, false);
  assert.ok(requests[1].options.body.columns.includes("amount_convenience_fee"));
  await service.requestReport({ start: "2026-09-01", end: "2026-09-02" });
  assert.equal(requests.filter((entry) => entry.options.method === "POST").length, 1);
});

test("EasyPost report pages retain every row, prevent signed URL leakage and send no API credentials to downloads", async (t) => {
  production(t);
  const csv = csvHeader + "\n" + Array.from({ length: 501 }, (_, index) => csvRow("paylog_" + index)).join("\n");
  const service = createFinancialService({ easyPost: async (path) => path === "/users" ? { id: "user_1" } :
    { id: "plrep_1", mode: "production", status: "available", start_date: "2026-09-01", end_date: "2026-09-02", url: "https://reports.easypost.com/log.csv?signature=private" },
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers, undefined);
      assert.equal(options.redirect, "error");
      return new Response(csv);
    } });
  const first = await service.easyPostPage({ report: "plrep_1" });
  const last = await service.easyPostPage({ report: "plrep_1", offset: first.next });
  assert.equal(first.rows.length, 500);
  assert.equal(last.rows.length, 1);
  assert.equal(last.next, null);
  assert.equal(first.total, 501);
  assert.doesNotMatch(JSON.stringify(first), /signature|private|https:/);
});

test("report readiness is surfaced without downloading incomplete reports", async (t) => {
  production(t);
  for (const status of ["new", "empty", "failed"]) {
    const service = createFinancialService({ easyPost: async () => ({ id: "plrep_1", status, mode: "production" }),
      fetchImpl: async () => { assert.fail("Must not download an incomplete report"); } });
    assert.equal((await service.easyPostPage({ report: "plrep_1" })).report.status, status);
  }
});

test("Stripe pagination uses exclusive next-day boundary and rejects nonadvancing cursors", async () => {
  let transactionPath;
  const service = createFinancialService({ stripe: async (path, options) => {
    assert.equal(options.method, "GET");
    if (path === "/v1/account") return { ok: true, data: { id: "acct_1" } };
    transactionPath = path;
    return { ok: true, data: { data: [stripeRow()], has_more: true } };
  } });
  const page = await service.stripePage({ start: "2026-09-01", end: "2026-09-02" });
  assert.equal(page.next, "txn_1");
  const query = new URL("https://api.stripe.com" + transactionPath).searchParams;
  assert.equal(Number(query.get("created[lt]")), Date.parse("2026-09-03") / 1000);
  await assert.rejects(service.stripePage({ start: "2026-09-01", end: "2026-09-02", cursor: "txn_1" }));
});

const scriptSource = fs.readFileSync(new URL("../apps-script/inventory-sync.gs", import.meta.url), "utf8");
const script = () => vm.createContext({ Map, Set, Date, Utilities: { formatDate: (date) => date.toISOString().slice(0, 10) } });
const context = script();
vm.runInContext(scriptSource, context);

test("sheet merges repeated wallet imports while keeping provider accounts and modes distinct", () => {
  const records = new Map();
  context.mergeFinancialRecords_(records, [wallet()]);
  context.mergeFinancialRecords_(records, [wallet({ status: "failure" })]);
  context.mergeFinancialRecords_(records, [{ ...wallet(), account: "user_2" }, { ...wallet(), mode: "test" }]);
  assert.equal(records.size, 3);
  assert.equal(records.get("EasyPost:production:user_1:paylog_1").status, "failure");
});

test("sheet totals exclude unsettled transactions and separate modes, currencies and transfers", () => {
  const funding = wallet({ charge_type: "recharge", source_type: "bank_account", target_type: "user", amount: "100.00" });
  const groups = context.summarizeFinancials_([funding, wallet(), wallet({ status: "failure" }), wallet({ status: "pending" }),
    stripe(), stripe({ currency: "jpy" }), { ...stripe(), mode: "test" }]);
  const ep = groups.find((row) => row.service === "EasyPost");
  assert.equal(ep.net, 8750);
  assert.equal(ep.expense, 1250);
  assert.equal(ep.review, 2);
  assert.equal(groups.length, 4);
});

test("manual expense register tracks bills, payments and refunds without duplicating invoice IDs", () => {
  const row = ["2026-09-01", "Vercel", "USD", "Charge", 20, "Due", "inv_1", "Hosting", "Bank", ""];
  const due = context.readManualFinancials_([row]);
  assert.equal(due[0].due, 2000);
  assert.equal(context.summarizeFinancials_(due)[0].expense, 0);
  const paid = context.readManualFinancials_([[...row.slice(0, 5), "Paid", ...row.slice(6)]]);
  assert.equal(context.summarizeFinancials_(paid)[0].expense, 2000);
  assert.throws(() => context.readManualFinancials_([row, row]));
  assert.throws(() => context.readManualFinancials_([[...row.slice(0, 4), "", ...row.slice(5)]]));
  assert.throws(() => context.readManualFinancials_([[...row.slice(0, 2), "JPY", ...row.slice(3)]]));
});

test("history windows are contiguous, include 31-day months and never discard older history", () => {
  const window = context.financialWindow_("2026-08-01", "2026-09-15");
  assert.equal(window.end, "2026-08-31");
  assert.equal(context.financialWindow_("2026-09-01", "2026-09-15").end, "2026-09-15");
  const sanitized = context.sanitizeSheetRows_([context.financialDisplayRow_({ ...wallet(), description: '=IMPORTXML("attacker")' })]);
  assert.ok(sanitized[0][15].startsWith("'="));
});

// A workbook double exercises the actual sync/render code, including the durable
// cursor, retained records, editable invoice rows, and range writes.
function workbookHarness() {
  const sheets = new Map(), properties = new Map();
  const chain = () => new Proxy({}, { get: () => () => chain() });
  function makeSheet(name) {
    const cells = new Map();
    let maxRows = 1000, maxColumns = 26, hidden = false, filter = null;
    const sheet = {
      cells, getMaxRows: () => maxRows, getMaxColumns: () => maxColumns,
      getLastRow: () => Math.max(0, ...[...cells.keys()].map((key) => Number(key.split(":")[0]))),
      insertRowsAfter: (_row, count) => { maxRows += count; },
      insertColumnsAfter: (_column, count) => { maxColumns += count; },
      isSheetHidden: () => hidden, hideSheet: () => { hidden = true; },
      setFrozenRows: () => sheet, setFrozenColumns: () => sheet,
      setColumnWidth: () => sheet, setColumnWidths: () => sheet,
      getFilter: () => filter,
      getRange(row, column, height = 1, width = 1) {
        if (typeof row === "string") {
          const match = /^([A-Z]+)(\d+)$/.exec(row);
          column = [...match[1]].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
          row = Number(match[2]);
        }
        const range = {
          setValues(values) {
            assert.equal(values.length, height);
            values.forEach((valuesRow, offset) => {
              assert.equal(valuesRow.length, width);
              valuesRow.forEach((value, cellOffset) => cells.set(`${row + offset}:${column + cellOffset}`, value));
            });
            return range;
          },
          getValues: () => Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => cells.get(`${row + y}:${column + x}`) ?? "")),
          setValue(value) { return range.setValues([[value]]); },
          getValue: () => cells.get(`${row}:${column}`) ?? "",
          clearContent() {
            for (const key of cells.keys()) {
              const [y, x] = key.split(":").map(Number);
              if (y >= row && y < row + height && x >= column && x < column + width) cells.delete(key);
            }
            return range;
          },
          createFilter() { filter = { remove: () => { filter = null; } }; return range; }
        };
        for (const method of ["setFontWeight", "setFontSize", "setNumberFormat", "setBackground", "setNote", "setDataValidation", "clearFormat"]) range[method] = () => range;
        return range;
      }
    };
    sheets.set(name, sheet);
    return sheet;
  }
  const book = { getSheetByName: (name) => sheets.get(name), insertSheet: makeSheet, toast: () => {}, setActiveSheet: () => {} };
  const props = { getProperty: (key) => properties.get(key), setProperty: (key, value) => properties.set(key, value) };
  const sandbox = script();
  sandbox.SpreadsheetApp = { getActive: () => book, newDataValidation: chain };
  sandbox.PropertiesService = { getDocumentProperties: () => props };
  sandbox.LockService = { getDocumentLock: () => ({ tryLock: () => true, releaseLock: () => {} }) };
  vm.runInContext(scriptSource, sandbox);
  sandbox.getSettings_ = () => ({ apiBaseUrl: "https://example.test" });
  sandbox.ensureFinancials_();
  sheets.get("Financials").getRange("B3").setValue("2026-09-01");
  sheets.get("Financials").getRange("D3").setValue("2026-09-02");
  return { sandbox, sheets, properties };
}

test("workbook sync resumes a pending report, preserves manual invoices and survives a subsequent provider failure", () => {
  const { sandbox, sheets, properties } = workbookHarness();
  const manual = ["2026-09-01", "Vercel", "USD", "Charge", 20, "Paid", "hosting_1", "Hosting", "Bank", ""];
  sheets.get("Service Expenses").getRange(2, 1, 1, 10).setValues([manual]);
  let phase = "pending", stripeReads = 0, reportCreates = 0;
  sandbox.getJson_ = (path) => {
    if (!path.includes("?")) return { checked_at: "2026-09-03T12:00:00Z", balances: [], connections: [
      { service: "Stripe", status: "connected", account: "acct_1", mode: "production" },
      { service: "EasyPost", status: "connected", account: "user_1", mode: "production" }
    ] };
    if (path.includes("view=stripe")) { stripeReads += 1; return { rows: [stripe()], next: null }; }
    if (phase === "failure") throw new Error("private-provider-response");
    return { report: { status: phase === "pending" ? "new" : "available", start: "2026-09-01", end: "2026-09-02" },
      rows: phase === "pending" ? [] : [wallet()], next: null };
  };
  sandbox.postJson_ = () => { reportCreates += 1; return { ok: true, report: { id: "plrep_1" } }; };
  sandbox.syncFinancials();
  assert.match(sheets.get("Financials").getRange("A5").getValue(), /Partial import/);
  assert.equal(JSON.parse(properties.get("FINANCIAL_IMPORT_V1")).report, "plrep_1");
  phase = "ready";
  sandbox.syncFinancials();
  assert.match(sheets.get("Financials").getRange("A5").getValue(), /^Complete/);
  assert.equal(stripeReads, 1);
  assert.equal(reportCreates, 1);
  assert.equal(sheets.get("Financial Data").getLastRow(), 3);
  assert.deepEqual(sheets.get("Service Expenses").getRange(2, 1, 1, 10).getValues()[0], manual);
  assert.ok([...sheets.get("Financials").cells.values()].includes("paylog_1"));
  assert.ok([...sheets.get("Financials").cells.values()].includes("hosting_1"));
  phase = "failure";
  sandbox.syncFinancials();
  assert.equal(sheets.get("Financial Data").getLastRow(), 3);
  assert.match(sheets.get("Financials").getRange("A5").getValue(), /Import interrupted/);
  assert.doesNotMatch([...sheets.get("Financials").cells.values()].join(" "), /private-provider-response/);
});

test("large Stripe histories stop within the per-refresh budget and resume at the next cursor", () => {
  const { sandbox, sheets, properties } = workbookHarness();
  let reads = 0;
  sandbox.getJson_ = (path) => {
    if (!path.includes("?")) return { checked_at: "2026-09-03T12:00:00Z", balances: [], connections: [
      { service: "Stripe", status: "connected", account: "acct_1", mode: "production" }
    ] };
    reads += 1;
    if (reads === 9) assert.match(path, /cursor=txn_8/);
    return { rows: [stripe({ id: "txn_" + reads })], next: reads < 10 ? "txn_" + reads : null };
  };
  sandbox.syncFinancials();
  assert.equal(reads, 8);
  assert.equal(JSON.parse(properties.get("FINANCIAL_IMPORT_V1")).cursor, "txn_8");
  sandbox.syncFinancials();
  assert.equal(reads, 10);
  assert.equal(sheets.get("Financial Data").getLastRow(), 11);
  assert.match(sheets.get("Financials").getRange("A5").getValue(), /^Complete/);
});

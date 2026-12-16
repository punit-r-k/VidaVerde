import assert from "node:assert/strict";
import test from "node:test";
import { createMetaPurchaseReceipt } from "../lib/metaPurchaseReceipt.js";

const PIXEL_ID = "1234567890123456";
const order = {
  orderId: "79b7ac40-755a-4675-a1df-4ce847fe3482",
  amountCents: 3_427,
  currency: "usd",
  live: true
};
const purchase = createMetaPurchaseReceipt(order);

let moduleInstance = 0;

const useBrowser = async (t, { preload = true, configured = true } = {}) => {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    pixelId: process.env.NEXT_PUBLIC_META_PIXEL_ID
  };
  t.after(() => {
    if (previous.window === undefined) delete globalThis.window;
    else globalThis.window = previous.window;
    if (previous.document === undefined) delete globalThis.document;
    else globalThis.document = previous.document;
    if (previous.pixelId === undefined) delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
    else process.env.NEXT_PUBLIC_META_PIXEL_ID = previous.pixelId;
  });

  const calls = [];
  const storage = new Map();
  const browser = Object.assign(new EventTarget(), {
    navigator: {},
    location: { search: "?utm_source=meta&fbclid=ad-click" },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value)
    },
    setTimeout,
    clearTimeout
  });
  if (preload) {
    browser.fbq = (...args) => calls.push(args);
    browser.fbq.callMethod = browser.fbq;
  }
  globalThis.window = browser;
  process.env.NEXT_PUBLIC_META_PIXEL_ID = configured ? PIXEL_ID : "";
  const measurement = await import(
    "../lib/metaPurchaseTracking.js?instance=" + ++moduleInstance
  );
  return { browser, calls, measurement };
};

test("live paid orders get stable receipts with amount and currency only", () => {
  assert.match(purchase.eventId, /^[0-9a-f]{64}$/);
  assert.notEqual(purchase.eventId, order.orderId);
  assert.deepEqual(Object.keys(purchase), ["eventId", "amountCents", "currency"]);
  assert.deepEqual(createMetaPurchaseReceipt(order), purchase);
  assert.notEqual(createMetaPurchaseReceipt({ ...order, orderId: "another-order" }).eventId, purchase.eventId);
  assert.equal(createMetaPurchaseReceipt({ ...order, live: false }), null);
  assert.equal(createMetaPurchaseReceipt({ ...order, orderId: "" }), null);
  assert.equal(createMetaPurchaseReceipt({ ...order, amountCents: 0 }), null);
  assert.equal(createMetaPurchaseReceipt({ ...order, currency: "CAD" }), null);
});

test("consent is required and duplicate reports send just one Purchase", async (t) => {
  const { calls, measurement } = await useBrowser(t);
  assert.equal(await measurement.trackMetaPurchase(purchase), false);
  assert.deepEqual(calls, []);

  assert.equal(measurement.setAdMeasurementPreference("allow"), true);
  assert.deepEqual(
    await Promise.all([measurement.trackMetaPurchase(purchase), measurement.trackMetaPurchase(purchase)]),
    [true, false]
  );
  assert.deepEqual(calls, [
    ["consent", "grant"],
    ["set", "autoConfig", "false", PIXEL_ID],
    ["init", PIXEL_ID],
    ["trackSingle", PIXEL_ID, "PageView"],
    ["trackSingle", PIXEL_ID, "Purchase", { value: 34.27, currency: "USD" }, { eventID: purchase.eventId }]
  ]);

  measurement.setAdMeasurementPreference("decline");
  assert.equal(await measurement.applyAdMeasurementPreference(), null);
  assert.deepEqual(calls.at(-1), ["consent", "revoke"]);
  assert.equal(await measurement.trackMetaPurchase({ ...purchase, eventId: "b".repeat(64) }), false);
});

test("payment return parameters and browser privacy controls suppress Meta requests", async (t) => {
  const { browser, calls, measurement } = await useBrowser(t);
  measurement.setAdMeasurementPreference("allow");

  browser.location.search = "?checkout=success&payment_intent_client_secret=demo";
  assert.equal(await measurement.trackMetaPurchase(purchase), false);
  browser.location.search = "";
  browser.navigator.globalPrivacyControl = true;
  assert.equal(await measurement.trackMetaPurchase(purchase), false);
  assert.deepEqual(calls, []);
});

test("an unset dataset keeps measurement disabled even with a stored opt-in", async (t) => {
  const { calls, measurement } = await useBrowser(t, { configured: false });
  measurement.setAdMeasurementPreference("allow");
  assert.equal(await measurement.trackMetaPurchase(purchase), false);
  assert.deepEqual(calls, []);
});

test("a blocked SDK load can retry without consuming the paid order's event ID", async (t) => {
  const { browser, calls, measurement } = await useBrowser(t, { preload: false });
  let attempts = 0;
  globalThis.document = {
    createElement: () => ({ remove() {} }),
    head: {
      appendChild(script) {
        attempts += 1;
        queueMicrotask(() => {
          if (attempts === 1) {
            script.onerror();
          } else {
            browser.fbq.callMethod = (...args) => calls.push(args);
            script.onload();
          }
        });
      }
    }
  };

  measurement.setAdMeasurementPreference("allow");
  assert.equal(await measurement.trackMetaPurchase(purchase), false);
  assert.equal(await measurement.trackMetaPurchase(purchase), true);
  assert.equal(calls.filter((call) => call[2] === "Purchase").length, 1);
});

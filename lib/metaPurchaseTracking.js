const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() || "";

export const META_MEASUREMENT_ENABLED = /^\d{10,20}$/.test(pixelId);

const preferenceKey = "vida-verde:ad-measurement";
const purchasesKey = "vida-verde:reported-purchases";
const preferenceChanged = "vida-verde:ad-measurement-change";
const campaignParameter = /^(?:utm_(?:source|medium|campaign|content|term|id)|fbclid)$/i;

let pixelLoad;
let initialized = false;
let granted = false;
let viewed = false;

export function getAdMeasurementPreference() {
  if (typeof window === "undefined") return "unset";
  if (window.navigator.globalPrivacyControl) return "blocked";

  try {
    const choice = window.localStorage.getItem(preferenceKey);
    return choice === "allow" || choice === "decline" ? choice : "unset";
  } catch {
    return "blocked";
  }
}

export function subscribeToAdMeasurementPreference(onChange) {
  const onStorage = (event) => {
    if (!event.key || event.key === preferenceKey) onChange();
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(preferenceChanged, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(preferenceChanged, onChange);
  };
}

export function setAdMeasurementPreference(choice) {
  try {
    window.localStorage.setItem(preferenceKey, choice);
    window.dispatchEvent(new Event(preferenceChanged));
    return true;
  } catch {
    return false;
  }
}

function canSendEvent() {
  if (!META_MEASUREMENT_ENABLED || getAdMeasurementPreference() !== "allow") return false;

  // Stripe's return URL may temporarily contain a payment client secret.
  return [...new URLSearchParams(window.location.search).keys()].every((name) =>
    campaignParameter.test(name)
  );
}

function getPixelQueue() {
  if (typeof window.fbq === "function") return window.fbq;

  const pixel = (...args) => {
    if (typeof pixel.callMethod === "function") {
      pixel.callMethod(...args);
    } else {
      pixel.queue.push(args);
    }
  };
  pixel.push = pixel;
  pixel.loaded = true;
  pixel.version = "2.0";
  pixel.queue = [];
  window.fbq = pixel;
  window._fbq ||= pixel;
  return pixel;
}

async function loadPixel() {
  const pixel = getPixelQueue();
  if (typeof pixel.callMethod === "function") return pixel;

  if (!pixelLoad) {
    pixelLoad = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "https://connect.facebook.net/en_US/fbevents.js";
      script.async = true;

      const finish = (loadedPixel) => {
        window.clearTimeout(timeout);
        script.onload = null;
        script.onerror = null;
        if (!loadedPixel) script.remove();
        resolve(loadedPixel);
      };
      const timeout = window.setTimeout(() => finish(null), 8000);
      script.onload = () => finish(typeof pixel.callMethod === "function" ? pixel : null);
      script.onerror = () => finish(null);
      document.head.appendChild(script);
    });
  }

  const loadedPixel = await pixelLoad.catch(() => null);
  if (!loadedPixel) pixelLoad = undefined;
  return loadedPixel;
}

export async function applyAdMeasurementPreference() {
  try {
    if (getAdMeasurementPreference() !== "allow" && granted) {
      granted = false;
      window.fbq("consent", "revoke");
    }
    if (!canSendEvent()) return null;

    const pixel = await loadPixel();
    if (!pixel || !canSendEvent()) return null;

    if (!granted) {
      pixel("consent", "grant");
      granted = true;
    }
    if (!initialized) {
      pixel("set", "autoConfig", "false", pixelId);
      pixel("init", pixelId);
      initialized = true;
    }
    if (!viewed) {
      pixel("trackSingle", pixelId, "PageView");
      viewed = true;
    }
    return pixel;
  } catch {
    return null;
  }
}

export async function trackMetaPurchase(purchase) {
  const { eventId, amountCents, currency } = purchase || {};
  if (
    typeof eventId !== "string" ||
    !/^[a-f0-9]{64}$/.test(eventId) ||
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0 ||
    currency !== "USD"
  ) {
    return false;
  }

  const pixel = await applyAdMeasurementPreference();
  if (!pixel) return false;

  const report = () => {
    if (!canSendEvent()) return false;

    const storage = window.localStorage;
    const previous = storage.getItem(purchasesKey) || "[]";
    const parsed = JSON.parse(previous);
    const seen = Array.isArray(parsed) ? parsed : [];
    if (seen.includes(eventId)) return false;

    storage.setItem(purchasesKey, JSON.stringify([...seen.slice(-99), eventId]));
    try {
      pixel(
        "trackSingle",
        pixelId,
        "Purchase",
        { value: amountCents / 100, currency },
        { eventID: eventId }
      );
    } catch (error) {
      storage.setItem(purchasesKey, previous);
      throw error;
    }
    return true;
  };

  try {
    const locks = window.navigator.locks;
    return locks ? await locks.request(purchasesKey, report) : report();
  } catch {
    return false;
  }
}

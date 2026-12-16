import { createHash } from "node:crypto";

export function createMetaPurchaseReceipt({ orderId, amountCents, currency, live } = {}) {
  if (
    live !== true ||
    typeof orderId !== "string" ||
    !orderId ||
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0 ||
    String(currency).toUpperCase() !== "USD"
  ) {
    return null;
  }

  return {
    eventId: createHash("sha256").update("vida-verde:meta-purchase:").update(orderId).digest("hex"),
    amountCents,
    currency: "USD"
  };
}

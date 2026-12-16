"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  applyAdMeasurementPreference,
  getAdMeasurementPreference,
  META_MEASUREMENT_ENABLED,
  setAdMeasurementPreference,
  subscribeToAdMeasurementPreference
} from "@/lib/metaPurchaseTracking";

const subscribe = META_MEASUREMENT_ENABLED
  ? subscribeToAdMeasurementPreference
  : () => () => {};

export default function AdvertisingMeasurement() {
  const choice = useSyncExternalStore(subscribe, getAdMeasurementPreference, () => "unset");
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    if (META_MEASUREMENT_ENABLED) void applyAdMeasurementPreference();
  }, [choice]);

  if (!META_MEASUREMENT_ENABLED) return null;

  const chooseMeasurement = (value) => setSaveError(!setAdMeasurementPreference(value));

  return (
    <div className="shop__privacy" id="ad-measurement" tabIndex={-1}>
      <p id="ad-measurement-notice">
        Optional ad tracking shares page activity and order totals with Meta to measure ads.{" "}
        <Link href="/privacy-policy">Privacy Policy</Link>
      </p>
      {choice === "blocked" ? (
        <p role="status">Ad tracking is off under your browser settings.</p>
      ) : (
        <div className="shop__privacy-actions" role="group" aria-label="Optional ad tracking" aria-describedby="ad-measurement-notice">
          <button
            type="button"
            aria-pressed={choice === "allow"}
            onClick={() => chooseMeasurement("allow")}
          >
            Allow ad tracking
          </button>
          <button
            type="button"
            aria-pressed={choice === "decline"}
            onClick={() => chooseMeasurement("decline")}
          >
            Decline ad tracking
          </button>
        </div>
      )}
      {saveError ? <p role="status">Your browser could not save your choice.</p> : null}
    </div>
  );
}

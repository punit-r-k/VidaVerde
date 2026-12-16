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

export default function AdvertisingMeasurement({ onStorefront = false }) {
  const choice = useSyncExternalStore(subscribe, getAdMeasurementPreference, () => "unset");
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    if (META_MEASUREMENT_ENABLED && (onStorefront || getAdMeasurementPreference() !== "allow")) {
      void applyAdMeasurementPreference();
    }
  }, [choice, onStorefront]);

  if (!META_MEASUREMENT_ENABLED) return null;

  const chooseMeasurement = (value) => setSaveError(!setAdMeasurementPreference(value));

  return (
    <div className="ad-privacy" id="ad-measurement" tabIndex={-1}>
      <p id="ad-measurement-notice">
        Optional ad tracking shares page activity and order totals with Meta to measure ads.
        {onStorefront ? (
          <>{" "}<Link href="/privacy-policy">Privacy Policy</Link></>
        ) : null}
      </p>
      {choice === "blocked" ? (
        <p role="status">Ad tracking is off under your browser settings.</p>
      ) : (
        <div
          className="ad-privacy__actions"
          role="group"
          aria-label="Optional ad tracking"
          aria-describedby="ad-measurement-notice"
        >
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

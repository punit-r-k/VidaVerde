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

  const handleChange = (event) => {
    const nextChoice = event.currentTarget.checked ? "allow" : "decline";
    setSaveError(!setAdMeasurementPreference(nextChoice));
  };

  return (
    <div className="ad-privacy" id="ad-measurement" tabIndex={-1}>
      {choice === "blocked" ? (
        <p role="status">Ad tracking is off under your browser settings.</p>
      ) : (
        <div className="checkout-opt-in">
          <input
            id="allow-ad-tracking"
            type="checkbox"
            checked={choice === "allow"}
            onChange={handleChange}
          />
          <span>
            <label htmlFor="allow-ad-tracking">
              Allow Meta ad tracking to measure sales using page activity and order totals.
            </label>
            {onStorefront ? (
              <>{" "}<Link href="/privacy-policy">Privacy Policy</Link></>
            ) : null}
          </span>
        </div>
      )}
      {saveError ? <p role="status">Your browser could not save your choice.</p> : null}
    </div>
  );
}

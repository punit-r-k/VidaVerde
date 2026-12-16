"use client";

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

  const chooseMeasurement = (event, value) => {
    const saved = setAdMeasurementPreference(value);
    setSaveError(!saved);
    if (saved) event.currentTarget.closest("details")?.querySelector("summary")?.focus();
  };

  return (
    <details className="shop__ad-measurement" id="ad-measurement" open={choice === "unset"}>
      <summary>Advertising measurement</summary>
      <p>
        We use optional Meta measurement to see which ads lead to paid orders. Allowing it
        shares page activity and order totals with Meta.
      </p>
      {choice === "blocked" ? (
        <p role="status">Advertising measurement is off under your browser privacy or storage settings.</p>
      ) : (
        <div className="shop__ad-measurement-actions">
          <button
            type="button"
            className="button button--ghost"
            aria-pressed={choice === "allow"}
            onClick={(event) => chooseMeasurement(event, "allow")}
          >
            Allow measurement
          </button>
          <button
            type="button"
            className="button button--ghost"
            aria-pressed={choice === "decline"}
            onClick={(event) => chooseMeasurement(event, "decline")}
          >
            Decline measurement
          </button>
        </div>
      )}
      {saveError ? <p role="status">Your browser could not save your choice.</p> : null}
    </details>
  );
}

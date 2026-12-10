import { useCallback, useEffect, useState } from "react";
import EstimatesTab from "./admin/EstimatesTab.jsx";
import AppointmentsTab from "./admin/AppointmentsTab.jsx";
import AvailabilityTab from "./admin/AvailabilityTab.jsx";
import QuotesTab from "./admin/QuotesTab.jsx";
import WarrantyTab from "./admin/WarrantyTab.jsx";
import "./Admin.css";

const TABS = [
  { id: "appointments", label: "Appointments" },
  { id: "estimates", label: "Estimate requests" },
  { id: "quotes", label: "Quotes" },
  { id: "warranty", label: "Warranty" },
  { id: "availability", label: "Availability" },
];

export default function Admin() {
  const [me, setMe] = useState(null);
  const [tab, setTab] = useState("appointments");
  const [quotePrefill, setQuotePrefill] = useState(null); // estimate request to start a quote from
  const [apptPrefill, setApptPrefill] = useState(null); // approved quote to schedule

  useEffect(() => {
    fetch("/api/admin/me").then((r) => (r.ok ? r.json() : null)).then(setMe);
  }, []);

  const clearPrefill = useCallback(() => setQuotePrefill(null), []);
  const clearApptPrefill = useCallback(() => setApptPrefill(null), []);

  return (
    <section className="section container">
      <div className="admin-head">
        <h1>Admin</h1>
        {me && <span className="small">Signed in as {me.email}</span>}
      </div>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`tab ${tab === t.id ? "active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "appointments" && <AppointmentsTab prefill={apptPrefill} onPrefillUsed={clearApptPrefill} />}
      {tab === "estimates" && (
        <EstimatesTab
          onCreateQuote={(request) => {
            setQuotePrefill(request);
            setTab("quotes");
          }}
        />
      )}
      {tab === "quotes" && (
        <QuotesTab
          prefill={quotePrefill}
          onPrefillUsed={clearPrefill}
          onScheduleJob={(details) => {
            setApptPrefill(details);
            setTab("appointments");
          }}
        />
      )}
      {tab === "warranty" && <WarrantyTab />}
      {tab === "availability" && <AvailabilityTab />}
    </section>
  );
}

import { useEffect, useState } from "react";
import EstimatesTab from "./admin/EstimatesTab.jsx";
import AppointmentsTab from "./admin/AppointmentsTab.jsx";
import AvailabilityTab from "./admin/AvailabilityTab.jsx";
import "./Admin.css";

const TABS = [
  { id: "appointments", label: "Appointments", Component: AppointmentsTab },
  { id: "estimates", label: "Estimates", Component: EstimatesTab },
  { id: "availability", label: "Availability", Component: AvailabilityTab },
];

export default function Admin() {
  const [me, setMe] = useState(null);
  const [tab, setTab] = useState("appointments");

  useEffect(() => {
    fetch("/api/admin/me").then((r) => (r.ok ? r.json() : null)).then(setMe);
  }, []);

  const { Component } = TABS.find((t) => t.id === tab);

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
      <Component />
    </section>
  );
}

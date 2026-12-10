import { Link } from "react-router-dom";
import { business, services } from "../config.js";
import ContactCard from "../components/ContactCard.jsx";
import "./Home.css";

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <div>
            <p className="eyebrow">{business.tagline}</p>
            <h1>Plumbing done right, by people you know.</h1>
            <p className="lead">
              Leaks, clogs, water heaters and more. Honest work from a local
              family business serving {business.serviceArea}.
            </p>
            <div className="hero-actions">
              <a className="btn btn-red" href={business.phoneHref}>
                Call {business.phone}
              </a>
              <Link className="btn btn-outline" to="/schedule">
                Book online
              </Link>
            </div>
            <ul className="trust-strip">
              <li>Free estimates</li>
              <li>Book online 24/7</li>
              <li>Locally owned</li>
            </ul>
          </div>
          <img className="hero-logo" src="/logo.png" alt="" />
        </div>
      </section>

      <section className="section container">
        <h2>Services</h2>
        <div className="grid">
          {services.map((s) => (
            <div className="card" key={s.name}>
              <h3>{s.name}</h3>
              <p>{s.blurb}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section container">
        <h2>How it works</h2>
        <ol className="steps">
          <li>
            <span className="step-num">1</span>
            <h3>Reach out</h3>
            <p>Call {business.phone}, book a time online, or send us the details.</p>
          </li>
          <li>
            <span className="step-num">2</span>
            <h3>Get a clear estimate</h3>
            <p>We look at the job and give you the price before any work starts.</p>
          </li>
          <li>
            <span className="step-num">3</span>
            <h3>We get it fixed</h3>
            <p>Once you approve, we schedule the work and get it done right.</p>
          </li>
        </ol>
      </section>

      <section className="section band">
        <div className="container why">
          <div>
            <h3>Local</h3>
            <p>
              Locally owned and operated. You talk to the owner, not a call
              center.
            </p>
          </div>
          <div>
            <h3>Upfront</h3>
            <p>
              Clear estimates before any work starts, so you know the price
              upfront.
            </p>
          </div>
          <div>
            <h3>Reliable</h3>
            <p>We show up when we say we will and stand behind our work.</p>
          </div>
        </div>
      </section>

      <section className="section container">
        <h2>Areas we serve</h2>
        <ul className="areas">
          {business.serviceAreas.map((town) => (
            <li key={town}>{town}</li>
          ))}
        </ul>
        <p className="small">
          Not sure if you're in our area? Call {business.phone}.
        </p>
      </section>

      <section className="section container">
        <ContactCard />
      </section>

      <section className="section container cta">
        <h2>Need a plumber?</h2>
        <p>
          Call or text {business.phone}, book a time online, or send us the
          details for a free estimate.
        </p>
        <div className="hero-actions center">
          <Link className="btn btn-red" to="/schedule">
            Book a time
          </Link>
          <Link className="btn btn-navy" to="/estimate">
            Get a free estimate
          </Link>
        </div>
      </section>
    </>
  );
}

import { Routes, Route, Link, NavLink } from "react-router-dom";
import { business } from "./config.js";
import Home from "./pages/Home.jsx";
import Estimate from "./pages/Estimate.jsx";
import Admin from "./pages/Admin.jsx";
import Schedule from "./pages/Schedule.jsx";
import ChooseTime from "./pages/ChooseTime.jsx";
import QuoteView from "./pages/QuoteView.jsx";
import MobileActionBar from "./components/MobileActionBar.jsx";
import PageMeta from "./components/PageMeta.jsx";

export default function App() {
  return (
    <>
      <PageMeta />
      <header className="site-header">
        <div className="container header-inner">
          <Link to="/" className="brand">
            <img src="/logo.png" alt={business.name} />
          </Link>
          <nav>
            <NavLink to="/" end>Home</NavLink>
            <NavLink to="/schedule">Book Online</NavLink>
            <NavLink to="/estimate">Free Estimate</NavLink>
            <a className="btn btn-red" href={business.phoneHref}>Call {business.phone}</a>
          </nav>
        </div>
      </header>

      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/estimate" element={<Estimate />} />
          <Route path="/schedule" element={<Schedule />} />
          <Route path="/choose/:token" element={<ChooseTime />} />
          <Route path="/quote/:token" element={<QuoteView />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<div className="container section"><h1>Page not found</h1><Link to="/">Go home</Link></div>} />
        </Routes>
      </main>

      <footer className="site-footer">
        <div className="container footer-grid">
          <div>
            <p><b>{business.name}</b></p>
            <p>{business.tagline}</p>
            <p><a href={business.phoneHref}>{business.phone}</a></p>
          </div>
          <div>
            <p><b>Hours</b></p>
            <p>{business.hours}</p>
          </div>
          <div>
            <p><b>Get started</b></p>
            <p><Link to="/schedule">Book online</Link></p>
            <p><Link to="/estimate">Free estimate</Link></p>
          </div>
        </div>
        <div className="container">
          <p className="small footer-area">Serving {business.serviceArea}</p>
          <p className="small">Â© {new Date().getFullYear()} {business.name}</p>
        </div>
      </footer>

      <MobileActionBar />
    </>
  );
}

import { Link } from "react-router-dom";
import { business } from "../config.js";
import "./MobileActionBar.css";

// Sticky bar at the bottom of the screen on phones: one tap to call, book, or get an estimate.
export default function MobileActionBar() {
  return (
    <div className="mobile-bar" aria-label="Quick actions">
      <a className="mobile-bar-call" href={business.phoneHref}>Call</a>
      <Link to="/schedule">Book</Link>
      <Link to="/estimate">Estimate</Link>
    </div>
  );
}

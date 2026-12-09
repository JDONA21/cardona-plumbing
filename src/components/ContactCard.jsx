import { business } from "../config.js";
import "./ContactCard.css";

export default function ContactCard() {
  return (
    <div className="contact-card">
      <img src="/contact-qr.svg" alt={`QR code to save ${business.name} to your contacts`} />
      <div>
        <h3>Save our number</h3>
        <p>Scan with your phone camera to add {business.name} to your contacts, so we're there when you need us.</p>
        <div className="hero-actions">
          <a className="btn btn-red" href="/cardona-plumbing.vcf" download>Save contact</a>
          <a className="btn btn-navy" href={business.phoneHref}>Call {business.phone}</a>
        </div>
      </div>
    </div>
  );
}

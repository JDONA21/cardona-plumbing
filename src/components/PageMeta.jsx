import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const SITE = "https://cardonaplumbingco.com";
const DEFAULT_TITLE = "Cardona Plumbing LLC | Plumber in Colorado Springs, Pueblo & Castle Rock";

// Per-page title, description, canonical link and noindex, so Google
// treats each public page as its own page and skips private ones.
const PAGES = {
  "/": {
    title: DEFAULT_TITLE,
  },
  "/estimate": {
    title: "Free Plumbing Estimate | Cardona Plumbing LLC",
    description: "Request a free plumbing estimate from Cardona Plumbing in Colorado Springs, Pueblo, Castle Rock and nearby. Add photos and we'll get back to you fast.",
  },
  "/schedule": {
    title: "Book a Plumber Online | Cardona Plumbing LLC",
    description: "Pick a time and book a plumber online. Serving Colorado Springs, Fountain, Monument, Pueblo, Castle Rock and surrounding areas.",
  },
};

function setMeta(selector, attr, value) {
  let el = document.head.querySelector(selector);
  if (!value) {
    if (el && selector.includes("robots")) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement(selector.startsWith("link") ? "link" : "meta");
    if (selector.startsWith("link")) el.rel = "canonical";
    else el.name = "robots";
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

export default function PageMeta() {
  const { pathname } = useLocation();

  useEffect(() => {
    const page = PAGES[pathname];
    const descEl = document.head.querySelector('meta[name="description"]');
    if (!descEl.dataset.default) descEl.dataset.default = descEl.content;

    document.title = page?.title || DEFAULT_TITLE;
    descEl.content = page?.description || descEl.dataset.default;

    if (page) {
      setMeta('link[rel="canonical"]', "href", SITE + pathname);
      setMeta('meta[name="robots"]', "content", null);
    } else {
      // Admin, quote links, booking links and 404s stay out of Google
      setMeta('meta[name="robots"]', "content", "noindex");
    }
  }, [pathname]);

  return null;
}
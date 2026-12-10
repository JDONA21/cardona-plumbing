// Business info in one place. Items marked TODO need confirming with your cousin.
export const business = {
  name: "Cardona Plumbing LLC",
  tagline: "Locally Owned & Operated",
  phone: "719-433-9666",
  phoneHref: "tel:+17194339666",
  serviceArea: "Colorado Springs, Pueblo, Castle Rock and surrounding areas",
  serviceAreas: [
    "Colorado Springs",
    "Fountain",
    "Security-Widefield",
    "Monument",
    "Pueblo",
    "Pueblo West",
    "Castle Rock",
  ],
  hours: "Mon–Fri 8am–5pm", // TODO: confirm hours / emergency availability
  depositPolicy:
    "Larger jobs require a 50% deposit before work is scheduled. Your quote will show if one is needed.",
  // Quotes at or above this total get the 50% deposit checked automatically (can be changed per quote)
  depositThreshold: 1000,
};

// Keep in sync with SERVICES in worker/routes/estimates.js
export const services = [
  {
    name: "Leak repair",
    blurb: "Fast fixes for leaking pipes, faucets and fittings.",
  },
  {
    name: "Drain cleaning",
    blurb: "Clogged sinks, tubs, showers and toilets cleared.",
  },
  { name: "Water heater", blurb: "Repair and replacement, tank and tankless." },
  {
    name: "Fixture install / repair",
    blurb: "Sinks, toilets, faucets, showers and disposals.",
  },
  { name: "Sewer line", blurb: "Repair and replacement of sewer lines inside the home." },
  { name: "Emergency", blurb: "Burst pipe or flooding? Call us right away." },
];

// Terms of Service acceptance (1.0.34), per the attorney's v.2 memo (12/27/2026).
//
// The app shows SUMMARY above an unchecked box with BOX_TEXT and won't let the
// user continue until it's checked. Both come from this file (GET
// /api/terms/status), so a future Terms update only needs a new VERSION here
// (and new wording if the attorney changes it) — no app build.
//
// To roll out new Terms: publish docs/terms.html, then bump CURRENT_TERMS_VERSION
// to its "Last Updated" date and push. Everyone is asked again on next launch.
// Keep a dated copy of each terms.html version and a screenshot of each version
// of the screen (attorney: keep while the account is open + 6 years).

export const CURRENT_TERMS_VERSION = "2026-12-27";

export const TERMS_URL = "https://automotiveai.app/terms.html";

export const TERMS_TITLE = "We've updated our Terms of Service";

// Plain words, above the box. The waivers, New Jersey courts and the $100 cap
// must be stated here (memo item 3).
export const TERMS_SUMMARY = [
  "You give up the right to start or join a class action against AutoAI. Claims are brought individually.",
  "You give up the right to a jury trial. A judge decides any claim.",
  "Disputes go to the state courts in Atlantic County, New Jersey, or the federal court for New Jersey, under New Jersey law. Either side can use small claims court where you live instead.",
  "AutoAI's total liability is limited to $100, or what you paid AutoAI in the 12 months before the claim if that is more, except where the law does not allow that limit.",
  "AI answers can be wrong. Check every spec against the manufacturer's service information before you start work.",
  "If you are under 18, a parent or guardian must read and accept these Terms for you.",
];

export const TERMS_BOX_TEXT =
  "I have read and agree to the Terms of Service, including the class action waiver and jury trial waiver.";

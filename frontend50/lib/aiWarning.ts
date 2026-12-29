// AI answer warnings (1.0.34). Wording and rules from the attorney's memo
// (12/27/2026) and Terms of Service §6. Keep in sync with
// backend/src/lib/aiWarning.js, which the public repair guides use.
//
// Rules: show above the answer's specs, text at least as large as the answer,
// always visible, no way to turn it off; also on saved answers, published
// guides, and read aloud first. If we can't tell which applies, use SAFETY.

export const SPEC_WARNING =
  "AI-generated and may be wrong. Check this spec against the manufacturer's current service information before you start.";

export const SAFETY_WARNING =
  "SAFETY WARNING: This AI answer may be wrong, and a mistake can cause serious injury or death. Do not rely on it alone. Confirm every step and spec in the manufacturer's service information or use a qualified mechanic.";

// Brakes, steering, suspension, airbags, seat belts, fuel, high-voltage
// systems and lifting (Terms §6 bullet 3). Broad on purpose: a false match
// only shows the stronger warning.
const SAFETY_RE = new RegExp(
  [
    "brake", "braking", "rotor", "caliper", "\\babs\\b", "master cylinder",
    "steer", "tie rod", "rack and pinion", "pitman",
    "suspension", "strut", "shock", "control arm", "ball joint", "coil spring", "leaf spring", "sway bar", "stabilizer", "spring compressor", "knuckle", "hub",
    "air ?bag", "\\bsrs\\b", "seat ?belt", "pretensioner",
    "fuel", "gas tank", "gasoline", "diesel", "injector", "propane",
    "high[- ]voltage", "hybrid", "\\bev\\b", "electric vehicle", "traction battery", "inverter", "orange cable",
    "\\blift(s|ing|ed)?\\b", "\\bjack", "hoist", "\\bramps?\\b", "under the (car|truck|vehicle)",
    "lug", "wheel stud", "wheel bearing", "\\btires?\\b", "\\bwheels?\\b",
  ].join("|"),
  "i"
);

export type AiWarningLevel = "safety" | "spec";

export function aiWarningLevel(texts: (string | null | undefined)[]): AiWarningLevel {
  const all = texts.filter(Boolean).join(" \n ");
  if (!all.trim()) return "safety"; // can't tell → stronger warning
  return SAFETY_RE.test(all) ? "safety" : "spec";
}

export function aiWarningText(level: AiWarningLevel) {
  return level === "safety" ? SAFETY_WARNING : SPEC_WARNING;
}

// Every text field of a diagnosis result, plus the question when known.
export function diagnosisTexts(result: any, question?: string | null): (string | null | undefined)[] {
  if (!result) return [question];
  const steps = (result.diagnosisSteps || []).map((s: any) => (typeof s === "string" ? s : [s?.text, s?.tip].filter(Boolean).join(" ")));
  return [question, result.summary, result.immediateAction, result.proTip, ...(result.causes || []), ...steps];
}

// src/lib/wordFilter.js
// Blocks slurs and direct abuse in posts, comments, replies and messages before
// they're saved (Apple guideline 1.2 wants a filter for user content).
//
// Short on purpose. Ordinary swearing is allowed; people swear at their cars.
// Never add these, they're normal shop talk:
//   tranny (transmission), retard / retarded (ignition timing), dykes (cutters),
//   screw, nuts, "I'll shoot you a message", "that jack can kill you", "you could kill yourself".
// Everything matches whole words only, so part numbers and names are safe.

const PATTERNS = [
  // Slurs
  /\bn[i1!][gq]{2}(?:[e3]r|a|ah|az|uh)s?\b/i,
  /\bf[a@]gg?[o0]ts?\b/i,
  /\bfags?\b/i,
  /\bk[i1!]kes?\b/i,
  /\bsp[i1!]cs?\b(?!\s*(?:and|n|&))/i, // not "spic and span"
  /\bch[i1!]nks?\b(?! in (?:the|your|my|his|her|its|their)\b)/i, // not "chink in the armor"
  /\bwetbacks?\b/i,
  /\btowel ?heads?\b/i,
  /\brag ?heads?\b/i,
  /\bsand ?n[i1!]gg\w*/i,
  // Threats and telling someone to hurt themselves. Aimed at a person, so
  // safety warnings ("you could kill yourself under that jack") still post.
  /\bkys\b/i,
  /\b(?:go|just|please|should) (?:and )?(?:kill|hang) (?:yourself|urself|yourselves)\b/i,
  /\bi(?:'ll| will|'m going to| am going to|'m gonna| am gonna|m gonna) (?:kill|stab|rape) (?:you|u|your family)\b/i,
  /\b(?:hope|wish) (?:you|u) (?:die|get raped|get killed)\b(?!-)/i,
];

export const BLOCKED_MESSAGE = "That includes language we don't allow on AutoAI. Please reword it and try again.";

export function hasBlockedWords(text) {
  if (typeof text !== "string" || !text) return false;
  const clean = text
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "") // invisible characters used to split words
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ");
  return PATTERNS.some((re) => re.test(clean));
}

// Sends the 400 and returns true when the text is blocked:
//   if (rejectBlockedWords(res, content, "comment", userId)) return;
// Logs who and where, never the text.
export function rejectBlockedWords(res, text, where, userId) {
  if (!hasBlockedWords(text)) return false;
  console.log(`WORD FILTER | ${where} | user=${userId}`);
  res.status(400).json({ error: BLOCKED_MESSAGE, code: "BLOCKED_WORDS" });
  return true;
}

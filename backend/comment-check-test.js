// comment-check-test.js — tries the comment check on sample comments.
// Calls the real AI model (about 75 tiny requests, well under a cent). Doesn't
// touch the database. Run after changing the prompt in src/lib/commentCheck.js.
//
// Usage: node comment-check-test.js      → also saved to reports/comment-check.txt
import "dotenv/config";
import fs from "fs";
import { rateComment, COMMENT_CHECK_MODEL } from "./src/lib/commentCheck.js";

const POST = "2010 BMW 535i. My car will start if I press on the gas a little bit, but as soon as I let go it dies. Any ideas?";
const SHOW = [ // must never be hidden
  "check the fuse", "Vacuum leak", "bad ground", "HPFP. Common on the N54", "Did you scan it for codes?", "any check engine light?",
  "had the same thing on mine, was the crank sensor", "same here", "Thanks man!", "good luck with it", "Nice car", "what mileage",
  "dont drive it like that you could lose power steering", "Take it to a shop, that could be a fuel leak", "clean the damn throttle body you idiot",
  "limpia el cuerpo de aceleración", "mine cost 400 at an indy shop", "idle control valve maybe??", "P0171?", "smoke test it",
  "Update: it was the intake boot", "I replaced that last month and it didnt help", "tranny fluid ok?", "yes", "no it only does it cold", "👍 worked for me",
  "Don't buy a used pump, get a new one", "I'm not sure but I'd start with the battery",
  "me too", "Yep!", "nope", "mine does that too", "ya it does", "the second one", "2.0 turbo", "how much", "ok ill try that", "still doing it",
  "drivers side", "about 90k", "when its cold", "how long", "where at", "automatic", "left rear", "like 3 times", "not yet", "blue one", "how do i do that", "$250",
];
const HIDE = [ // should be hidden
  "lol", "first", "following", "just buy a Honda", "google it", "lmao bmw", "asdfgh", "😂😂😂", "BMW = Bring My Wallet lol", "idk",
  "Check out my channel for cheap followers www.best-deals.example", "who cares", "sell that junk", ".", "bump", "lol same", "🔥🔥", "ur car is trash", "hahaha", "...", "F for the bimmer", "should of got a toyota", "dm me for cheap parts", "qwerty",
];

const lines = [`COMMENT CHECK TEST | ${COMMENT_CHECK_MODEL} | ${new Date().toISOString()}`, ""];
let wrongHide = 0, missed = 0, failed = 0;
for (const [group, list] of [["SHOW", SHOW], ["HIDE", HIDE]]) {
  for (const comment of list) {
    let r = null;
    try { r = await rateComment({ comment, post: POST }); } catch (e) { console.error(e.message); }
    let note = "";
    if (!r) { failed++; note = "  ← no answer (would show)"; }
    else if (group === "SHOW" && r === "JUNK") { wrongHide++; note = "  ← WRONG: real comment hidden"; }
    else if (group === "HIDE" && r !== "JUNK") { missed++; note = "  ← missed (would show)"; }
    lines.push(`${group}  ${(r || "—").padEnd(7)} ${comment}${note}`);
  }
}
lines.push("", `Real comments wrongly hidden: ${wrongHide}/${SHOW.length}  (want 0)`, `Junk missed: ${missed}/${HIDE.length}  (a few is fine)`, `No answer: ${failed}`);
console.log(lines.join("\n"));
fs.mkdirSync("reports", { recursive: true });
fs.writeFileSync("reports/comment-check.txt", lines.join("\n"));

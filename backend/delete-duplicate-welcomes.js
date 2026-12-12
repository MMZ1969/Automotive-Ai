// delete-duplicate-welcomes.js — removes the welcome DMs that were re-sent by
// accident on 2026-12-05 7:23 PM ET (messages #108–117, a repeat of the
// 2026-11-22 batch).
//
//   node delete-duplicate-welcomes.js           DRY RUN — shows what would go
//   node delete-duplicate-welcomes.js --delete  deletes them
//
// Safety: a message is deleted only if ALL of these hold:
//   - it's from you (#1)
//   - it was created 2026-12-06 00:23–00:25 UTC
//   - the same conversation has an EARLIER message from you with identical text
// After deleting, each conversation's updatedAt is set back to its latest
// remaining message so the inbox order is what it was before.
import "dotenv/config";
import prisma from "./src/lib/prisma.js";

const IDS = [108, 109, 110, 111, 112, 113, 114, 115, 116, 117];
const FROM = new Date("2026-12-06T00:23:00Z");
const TO = new Date("2026-12-06T00:25:00Z");
const doDelete = process.argv.includes("--delete");

console.log(doDelete ? "DELETING duplicate welcomes" : "DRY RUN (add --delete to delete)");
let deleted = 0;

try {
  for (const id of IDS) {
    const m = await prisma.message.findUnique({
      where: { id },
      include: { receiver: { select: { name: true } } },
    });
    if (!m) { console.log(`#${id}: not found (already deleted?) — skipped`); continue; }
    const who = `#${id} → #${m.receiverId} ${m.receiver?.name ?? "?"}`;
    if (m.senderId !== 1) { console.log(`${who}: not from you — skipped`); continue; }
    if (m.createdAt < FROM || m.createdAt > TO) { console.log(`${who}: sent ${m.createdAt.toISOString()}, outside window — skipped`); continue; }
    const original = await prisma.message.findFirst({
      where: { conversationId: m.conversationId, senderId: 1, content: m.content, createdAt: { lt: FROM } },
    });
    if (!original) { console.log(`${who}: no earlier identical message — skipped`); continue; }

    console.log(`${who}: duplicate of #${original.id} (${original.createdAt.toISOString().slice(0, 10)})${m.read ? "  [already READ]" : ""}`);
    if (!doDelete) continue;

    await prisma.message.delete({ where: { id } });
    const latest = await prisma.message.findFirst({
      where: { conversationId: m.conversationId },
      orderBy: { createdAt: "desc" },
    });
    if (latest) {
      await prisma.conversation.update({
        where: { id: m.conversationId },
        data: { updatedAt: latest.createdAt },
      });
    }
    deleted++;
    console.log(`   ✓ deleted`);
  }
  if (doDelete) console.log(`\nDeleted ${deleted} message(s).`);
} catch (err) {
  console.error("ERROR:", err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

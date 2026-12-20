// src/lib/points.js — the points log (added 12/20 for the monthly contest).
//
// repPoints on User is still the running total everyone sees. Every place that
// changes it ALSO calls logPoints(), so there's a timestamped record of who
// earned what, when, and why. contest-standings.js sums these rows for a
// date range, so a contest only counts points earned during that contest.
//
// logPoints never throws: a failed log line must never break a like, post or
// diagnosis. Failures are printed as POINTS LOG ERROR.
import prisma from "./prisma.js";

// Reasons (keep in sync with contest-standings.js):
//   earned from other people:  post_like, comment_like, comment_received,
//                              review_received, job_completed, part_sold,
//                              referral, referral_welcome
//   self-earned (capped per day in the contest): post, question, diagnosis,
//                              photo_diagnosis, part_listed, car_show, job_confirmed
export async function logPoints(userId, points, reason, { actorId = null, refId = null } = {}) {
  if (!userId || !points) return;
  try {
    await prisma.pointEvent.create({ data: { userId, points, reason, actorId, refId } });
  } catch (err) {
    console.error(`POINTS LOG ERROR | user=${userId} | ${points} | ${reason} | ${err.message}`);
  }
}

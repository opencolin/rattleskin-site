import { syncAllRepos } from "./github";
import { buildDailyDigest } from "./digest";
import { db } from "./db";

// Standalone CLI suitable for cron: `0 14 * * * bun /path/to/src/digest-cli.ts`
await syncAllRepos(true);
const digest = buildDailyDigest();
const subscribers = db.query("SELECT email FROM subscribers").all() as { email: string }[];

console.log(digest.textSummary);
console.log(`\n---\nReady to dispatch to ${subscribers.length} subscriber(s).`);
if (process.env.RESEND_API_KEY && subscribers.length > 0) {
  console.log("RESEND_API_KEY detected — wire your verified sender domain here to dispatch live emails.");
}

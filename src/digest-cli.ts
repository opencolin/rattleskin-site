import { syncAllRepos } from "./github";
import { buildDigest, isDigestFrequency } from "./digest";
import { db } from "./db";

const [frequency = "daily", ...extra] = process.argv.slice(2);
if (!isDigestFrequency(frequency) || extra.length) {
  console.error("Usage: bun run digest [daily|weekly]");
  process.exit(1);
}

await syncAllRepos(true);
const digest = buildDigest(frequency);
const subscribers = db.query<{ count: number }, [string]>(
  "SELECT COUNT(*) AS count FROM subscribers WHERE frequency = ?",
).get(frequency)!.count;

console.log(digest.textSummary);
console.log(`\n---\nReady to dispatch to ${subscribers} ${frequency} subscriber(s).`);
if (process.env.RESEND_API_KEY && subscribers > 0) {
  console.log("RESEND_API_KEY detected — wire your verified sender domain here to dispatch live emails.");
}

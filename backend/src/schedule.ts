// The Free plan allows 5 cron triggers per account, and the account's other Workers already use some, so
// the four collector groups share ONE trigger ("*/5 * * * *") and this table picks the group by the clock.
// Each 5-minute tick runs at most one group, so every run keeps its own subrequest budget (Free plan: 50 per
// invocation), exactly as when each group had its own trigger. UTC minute and hour:
//   market (prices + liquidity)  :00 :15 :30 :45       every 15 minutes, as before
//   superteam                    :05                   hourly (was :07)
//   npm                          :25 at 00, 06, 12, 18  every 6 hours (was :23)
//   discovery                    :20 :40 :55           three times an hour (was every 20 minutes)
export const CRON = "*/5 * * * *";
export type Group = "market" | "superteam" | "npm" | "discovery";

export function groupAt(scheduledTime: number): Group | null {
  // Snap to the nearest 5-minute tick: a trigger delivered up to 2.5 minutes late (or early) still names its
  // own tick, never the next minute, which matches no group (adversary onecron).
  const d = new Date(Math.round(scheduledTime / 300_000) * 300_000);
  const m = d.getUTCMinutes(), h = d.getUTCHours();
  if (m % 15 === 0) return "market";
  if (m === 5) return "superteam";
  if (m === 25 && h % 6 === 0) return "npm";
  if (m === 20 || m === 40 || m === 55) return "discovery";
  return null;
}

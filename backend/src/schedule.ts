// Collector schedule. The account has no free cron trigger (Free plan: 5 per account), so the Ticker Durable
// Object alarm (src/ticker.ts) fires every 5 minutes and this table picks the collector group by the clock.
// Each 5-minute tick runs at most one group, so every run keeps its own subrequest budget (Free plan: 50 per
// invocation), exactly as when each group had its own trigger. UTC minute and hour:
//   market (prices + liquidity)  :00 :15 :30 :45       every 15 minutes, as before
//   superteam                    :05                   hourly (was :07)
//   npm                          :25 at 00, 06, 12, 18  every 6 hours (was :23)
//   discovery                    :20 :40 :55           three times an hour (was every 20 minutes)
//   push                         :10 :35 :50           three times an hour, each 5 or more minutes after a
//                                market or superteam run; the 30-minute window per phone is push.ts's own,
//                                on the real clock, so ticks closer together never send a phone two alerts
export type Group = "market" | "superteam" | "npm" | "discovery" | "push";

export function groupAt(scheduledTime: number): Group | null {
  // Snap to the nearest 5-minute tick: a trigger delivered up to 2.5 minutes late (or early) still names its
  // own tick, never the next minute, which matches no group (adversary onecron).
  const d = new Date(Math.round(scheduledTime / 300_000) * 300_000);
  const m = d.getUTCMinutes(), h = d.getUTCHours();
  if (m % 15 === 0) return "market";
  if (m === 5) return "superteam";
  if (m === 25 && h % 6 === 0) return "npm";
  if (m === 20 || m === 40 || m === 55) return "discovery";
  if (m === 10 || m === 35 || m === 50) return "push";
  return null;
}

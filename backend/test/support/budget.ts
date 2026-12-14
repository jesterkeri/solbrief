// Wall-clock limits for the hostile-input timing tests. They catch an algorithmic blowup (quadratic
// parsing, a regex that backtracks); they are not a measurement of Cloudflare Workers CPU time, which
// these tests cannot see. Locally a limit is exactly the number in the test. On CI (GitHub sets
// CI=true) it is multiplied by 4, because shared runners are slower and run test files side by side,
// so on CI a slowdown under 4x passes and only a blowup fails. Each test title states both limits.
// Joshua chose this on 2026-12-14 after two CI runs went red on these tests while the code was unchanged.
export const CI_TIME_FACTOR = 4;

export function ms(limit: number): number {
  return process.env.CI === "true" ? limit * CI_TIME_FACTOR : limit;
}

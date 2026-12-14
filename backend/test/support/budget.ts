// Wall-clock limits for the hostile-input timing tests (they guard the Free plan's 10 ms CPU per
// invocation). Locally a limit is exactly what the test says. On CI (GitHub sets CI=true) it is
// multiplied by 4, because shared runners are slower and run test files side by side; a quadratic
// blowup still fails by hundreds of milliseconds. Joshua chose this on 2026-12-14 after two CI runs
// went red on these tests while the code was unchanged.
export const CI_TIME_FACTOR = 4;

export function ms(limit: number): number {
  return process.env.CI === "true" ? limit * CI_TIME_FACTOR : limit;
}

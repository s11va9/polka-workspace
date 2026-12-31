import { claimRecurrence, deferRecurrence } from "@polka/automation-runtime";
// Private Compose service origin. No person JWT, no arbitrary actor/payload, no redirect forwarding.
export async function sweepRecurrences(env: NodeJS.ProcessEnv = process.env) {
  const origin = new URL(env.AUTOMATION_API_ORIGIN ?? "http://api:3000");
  if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw new Error("invalid_automation_origin");
  const counts = new Map<string, number>();
  for (let n = 0; n < 10; n++) {
    const claim = await claimRecurrence([...counts].filter(([, v]) => v >= 3).map(([id]) => id));
    if (!claim) break;
    counts.set(claim.scheduleId, (counts.get(claim.scheduleId) ?? 0) + 1);
    try {
      const response = await fetch(
        new URL(`/internal/automation/occurrences/${claim.occurrenceId}/execute`, origin),
        {
          method: "POST",
          headers: { Authorization: "Bearer " + claim.token },
          redirect: "error",
          signal: AbortSignal.timeout(20000),
        },
      );
      if (!response.ok) await deferRecurrence(claim);
      // No response body is retained/logged: durable SQL outcome is authoritative even after loss.
      await response.body?.cancel();
    } catch {
      await deferRecurrence(claim);
    }
  }
}

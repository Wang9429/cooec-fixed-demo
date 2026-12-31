import type { IsolatedDataset } from "./runtime-model";

export function resolveRunParams<T extends Record<string, unknown>>(
  kind: "trial" | "formal",
  form: T,
  saved: T,
  published: T,
): T {
  if (kind === "trial") return { ...form };
  return { ...published };
}

export function isolatedDataFingerprint(isolated: IsolatedDataset | null | undefined, ruleId: string): string {
  if (!isolated) return "seed";
  if (ruleId === "FA-R20-01" || ruleId.includes("FA")) {
    return isolated.projects.map((p) => `${p.id}|${p.effective_approved_budget}|${p.eac}|${p.eac_complete}`).sort().join(";") || "empty-fa";
  }
  if (ruleId === "CASH-R05" || ruleId.includes("CASH")) {
    return isolated.payments.map((p) => `${p.id}|${p.voucher_id}|${p.amount_wan_cny}|${p.counterparty_id}`).sort().join(";") || "empty-cash";
  }
  if (ruleId === "PTY-R01" || ruleId.includes("PTY")) {
    return isolated.holdings.map((h) => `${h.id}|${h.source_type}|${h.pct}|${h.effective_date}|${h.snapshot_date}`).sort().join(";") || "empty-pty";
  }
  return [
    isolated.events.map((e) => `${e.id}|${(e.route_ids ?? []).join(",")}|${e.valid_to ?? ""}`).sort().join(";"),
    isolated.projectRoutes.map((p) => `${p.id}|${(p.route_ids ?? []).join(",")}`).sort().join(";"),
    isolated.exposures.map((e) => `${e.id}|${e.project_id}|${e.event_id}|${e.route_id}|${e.ended}`).sort().join(";"),
  ].join("#") || "empty-int";
}

export function sourceBatchIdFor(input: {
  ruleId: string;
  ruleVersion: string;
  orgId: string;
  dataFingerprint: string;
  periodStart: string;
  periodEnd: string;
}): string {
  return `SRC-${input.ruleId}-${input.ruleVersion}-${input.orgId}-${input.periodStart}-${input.periodEnd}-${input.dataFingerprint}`;
}

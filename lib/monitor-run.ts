import { extractCatalog } from "./config-catalog";
import { templateFromParams, templateOfRule, type RuleTemplateId } from "./rule-engine";
import type { IsolatedDataset } from "./runtime-model";

export function templateForRule(ruleId: string, explicit?: string | null): RuleTemplateId | null {
  const direct = templateOfRule(ruleId, explicit);
  if (direct) return direct;
  const rule = extractCatalog().rules.find((r) => r.id === ruleId);
  return templateOfRule(ruleId, rule?.executable_template) ?? templateFromParams(rule?.draft_parameters) ?? templateFromParams(rule?.published?.parameters);
}

export function resolveRunParams<T extends Record<string, unknown>>(
  kind: "trial" | "formal",
  form: T,
  saved: T,
  published: T,
): T {
  if (kind === "trial") return { ...form };
  return { ...published };
}

export function isolatedDataFingerprint(isolated: IsolatedDataset | null | undefined, ruleId: string, template?: string | null): string {
  if (!isolated) return "seed";
  const kind = templateForRule(ruleId, template);
  if (kind === "eac_ratio") {
    return isolated.projects.map((p) => `${p.id}|${p.effective_approved_budget}|${p.eac}|${p.eac_complete}`).sort().join(";") || "empty-fa";
  }
  if (kind === "duplicate_payment") {
    return isolated.payments.map((p) => `${p.id}|${p.voucher_id}|${p.amount_wan_cny}|${p.counterparty_id}`).sort().join(";") || "empty-cash";
  }
  if (kind === "holding_consistency") {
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
  businessDate?: string;
  includeChildren?: boolean;
  savedBatchKey?: string;
}): string {
  const stamp = input.savedBatchKey || input.businessDate || "nodate";
  const scope = `${input.orgId}-${input.includeChildren ? "desc" : "self"}`;
  return `SRC-${input.ruleId}-${input.ruleVersion}-${scope}-${input.periodStart}-${input.periodEnd}-${stamp}-${input.dataFingerprint}`;
}

export function templateSourceKey(isolated: IsolatedDataset | null | undefined, ruleId: string, template?: string | null): string {
  return isolatedDataFingerprint(isolated, ruleId, template);
}

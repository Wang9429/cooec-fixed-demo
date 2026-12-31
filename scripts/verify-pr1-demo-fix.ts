/**
 * PR #1 演示验收修订清单 A1–C3。先按期望断言，修复前应失败。
 * 统计期固定 2026 年上半年。各独立用例从干净副本开始。
 */
import { isDeepStrictEqual } from "node:util";
import { emptyIsolated, emptyRuntime } from "../lib/runtime-model";
import { trialOrRun, type RuntimeBundle, type RunRequest } from "../lib/monitoring-runtime";
import { isolatedDataFingerprint, sourceBatchIdFor } from "../lib/monitor-run";
import { extractCatalog, migrateConfigUsers } from "../lib/config-catalog";
import { config, authorizedObjectIds, intersectOrgScope } from "../lib/config";
import { applyCaseAction } from "../lib/case-workflow";
import { seed } from "../lib/seed";
import { riskAtAsOf, snapshotRisksAtAsOf } from "../lib/risks";
import { orgMonitorStatus, overviewDomainCards, type OverviewScope } from "../lib/overview";
import type { DomainId } from "../lib/types";

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = isDeepStrictEqual(actual, expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(ok ? "通过" : "失败", name, "实际", JSON.stringify(actual), "预期", JSON.stringify(expected));
}

const catalog = extractCatalog();
const users = migrateConfigUsers(config.users);
const person = (id: string) => users.find((u) => u.id === id)!;
const ruleOf = (id: string) => catalog.rules.find((r) => r.id === id)!;

function savedBatchKey(runtimeDate: string, isolated: ReturnType<typeof emptyIsolated>) {
  return `${runtimeDate}|${JSON.stringify({
    projects: isolated.projects,
    payments: isolated.payments,
    holdings: isolated.holdings,
    events: isolated.events,
    exposures: isolated.exposures,
    projectRoutes: isolated.projectRoutes,
  })}`;
}

function seeded(date = "2026-06-30"): RuntimeBundle {
  return {
    runtime: { ...emptyRuntime(date), isolated: emptyIsolated() },
    risks: structuredClone(seed.risk_cases),
    actions: structuredClone(seed.case_actions),
  };
}

function runRule(
  bundle: RuntimeBundle,
  ruleId: string,
  orgId: string,
  includeChildren: boolean,
  kind: "trial" | "formal" = "formal",
) {
  const rule = ruleOf(ruleId);
  const version = rule.published!;
  const isolated = bundle.runtime.isolated ?? emptyIsolated();
  const sourceBatchId = sourceBatchIdFor({
    ruleId,
    ruleVersion: version.version,
    orgId,
    dataFingerprint: isolatedDataFingerprint(isolated, ruleId, rule.executable_template),
    periodStart: "2026-01-01",
    periodEnd: "2026-06-30",
    businessDate: bundle.runtime.businessDate,
    includeChildren,
    savedBatchKey: `${isolatedDataFingerprint(isolated, ruleId, rule.executable_template)}|r${isolated.sourceRevisions?.[rule.executable_template ?? ""] ?? 0}`,
  });
  const req: RunRequest = {
    ruleId,
    ruleName: rule.name,
    ruleVersion: version.version,
    params: version.parameters,
    template: rule.executable_template,
    kind,
    published: true,
    enabled: true,
    actor: person("USER-HQ-REG"),
    users,
    orgId,
    includeChildren,
    periodStart: "2026-01-01",
    periodEnd: "2026-06-30",
    sourceBatchId,
    scenarioId: rule.primary_subscenario_id,
    domain: (catalog.subscenarios.find((s) => s.id === rule.primary_subscenario_id)?.domain ?? "FA") as DomainId,
  };
  return trialOrRun(bundle, req);
}

function scopeOf(bundle: RuntimeBundle, orgIds: Set<string>, asOf = "2026-06-30", allowed: string[] | null = null): OverviewScope {
  const ctx = { periodStart: "2026-01-01", periodEnd: "2026-06-30", asOf, risks: bundle.risks, allowedObjectIds: allowed };
  return { ...ctx, actions: bundle.actions, ctx, orgIds, authorizedOrgIds: orgIds, batches: bundle.runtime.batches };
}

// A1 产权：单位 A 仅本级后再切含下级
{
  const first = runRule(seeded(), "PTY-R01", "ORG-A", false);
  check("A1 仅本级评估对象数", first.batch.facts.length, 3);
  const second = runRule(first.bundle, "PTY-R01", "ORG-A", true);
  check("A1 切换含下级后评估对象数", second.batch.facts.length, 5);
  check("A1 含下级覆盖 A1", second.batch.facts.some((f) => f.orgId === "ORG-A1"), true);
  check("A1 向 R08 追加依据", second.bundle.runtime.hitLogs.filter((h) => h.riskId === "R08").length, 1);
  const again = runRule(second.bundle, "PTY-R01", "ORG-A", true);
  check("A1 原样重交不新增批次", again.bundle.runtime.batches.filter((b) => b.kind === "formal" && b.ruleId === "PTY-R01").length, 2);
}

// A2 投资：单位 A 范围切换
{
  const first = runRule(seeded(), "FA-R20-01", "ORG-A", false);
  check("A2 仅本级评估对象数", first.batch.facts.length, 0);
  const second = runRule(first.bundle, "FA-R20-01", "ORG-A", true);
  check("A2 切换含下级后评估对象数", second.batch.facts.length, 2);
  const r01Before = first.bundle.risks.find((r) => r.id === "R01")!;
  const r01After = second.bundle.risks.find((r) => r.id === "R01")!;
  check("A2 按实际命中更新原 R01", second.bundle.runtime.hitLogs.some((h) => h.riskId === "R01") || r01After.last_seen_at !== r01Before.last_seen_at, true);
}

// A3 单位 B 范围隔离
{
  const self = runRule(seeded(), "PTY-R01", "ORG-B", false);
  const kids = runRule(seeded(), "PTY-R01", "ORG-B", true);
  check("A3 仅本级只涉及 B", [...new Set(self.batch.facts.map((f) => f.orgId))], ["ORG-B"]);
  check("A3 含下级仍只涉及 B", [...new Set(kids.batch.facts.map((f) => f.orgId))], ["ORG-B"]);
  check("A3 R08 不变", kids.bundle.runtime.hitLogs.filter((h) => h.riskId === "R08").length, 0);
}

// A4 投资批次不受其他领域保存影响
{
  let bundle = seeded();
  bundle.runtime.isolated = {
    ...emptyIsolated(),
    sourceRevisions: { eac_ratio: 1 },
    projects: [{ id: "TEST-FA-9600", name: "隔离测试投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 9600, eac_complete: true, budget_version_valid: true }],
  };
  const first = runRule(bundle, "FA-R20-01", "ORG-TEST", false);
  const riskId = first.batch.createdRiskIds[0];
  const changed = structuredClone(first.bundle);
  changed.runtime.isolated!.holdings = [{ id: "H1", source_type: "台账", investor_id: "LE-TEST", investee_id: "JV-TEST", owner_org_id: "ORG-TEST", effective_date: "2026-01-01", snapshot_date: "2026-06-30", pct: 60 }];
  changed.runtime.isolated!.sourceRevisions = { ...(changed.runtime.isolated!.sourceRevisions ?? {}), holding_consistency: 1 };
  const second = runRule(changed, "FA-R20-01", "ORG-TEST", false);
  check("A4 仅改产权记录后投资正式批次不增加", second.bundle.runtime.batches.filter((b) => b.kind === "formal" && b.ruleId === "FA-R20-01").length, 1);
  check("A4 命中依据不增加", second.bundle.runtime.hitLogs.filter((h) => h.riskId === riskId).length, 1);

  const up = structuredClone(first.bundle);
  up.runtime.businessDate = "2026-06-24";
  up.runtime.isolated!.projects[0].eac = 10200;
  up.runtime.isolated!.sourceRevisions = { eac_ratio: 2 };
  const upgraded = runRule(up, "FA-R20-01", "ORG-TEST", false);
  const back = structuredClone(upgraded.bundle);
  back.runtime.businessDate = "2026-06-28";
  back.runtime.isolated!.projects[0].eac = 9600;
  back.runtime.isolated!.sourceRevisions = { eac_ratio: 3 };
  const third = runRule(back, "FA-R20-01", "ORG-TEST", false);
  check("A4 三次真实投资批次均留痕", third.bundle.runtime.hitLogs.filter((h) => h.riskId === riskId).length, 3);
}

// B1 / B2 监测状态
{
  let bundle: RuntimeBundle = { runtime: { ...emptyRuntime("2026-06-30"), isolated: emptyIsolated() }, risks: [], actions: [] };
  bundle.runtime.isolated = {
    ...emptyIsolated(),
    projects: [{ id: "TEST-FA-9600", name: "隔离测试投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 9600, eac_complete: true, budget_version_valid: true }],
  };
  const hit = runRule(bundle, "FA-R20-01", "ORG-TEST", false);
  const sc = scopeOf(hit.bundle, new Set(["ORG-TEST"]));
  const cards = overviewDomainCards(sc, () => true);
  check("B1 仅投资体现本次执行", cards.find((c) => c.domain === "FA")?.hitMonitorStatus === "complete" || cards.find((c) => c.domain === "FA")?.hitMonitorStatus === "partial", true);
  check("B1 其他三领域不因投资运行显示已完成", cards.filter((c) => c.domain !== "FA").map((c) => c.hitMonitorStatus), ["not_started", "not_started", "not_started"]);

  let clearBundle: RuntimeBundle = { runtime: { ...emptyRuntime("2026-06-30"), isolated: emptyIsolated() }, risks: [], actions: [] };
  clearBundle.runtime.isolated = {
    ...emptyIsolated(),
    projects: [{ id: "TEST-FA-9000", name: "隔离未命中项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 9000, eac_complete: true, budget_version_valid: true }],
  };
  const clear = runRule(clearBundle, "FA-R20-01", "ORG-TEST", false);
  check("B2 正式评估未命中仍算已执行", clear.batch.facts.length, 1);
  check("B2 投资显示已执行且命中 0", [orgMonitorStatus(new Set(["ORG-TEST"]), scopeOf(clear.bundle, new Set(["ORG-TEST"])), "FA"), overviewDomainCards(scopeOf(clear.bundle, new Set(["ORG-TEST"])), () => true).find((c) => c.domain === "FA")?.hitRuleCount], ["complete", 0]);
  const trial = runRule(clearBundle, "FA-R20-01", "ORG-TEST", false, "trial");
  check("B2 只试算不计入正式执行", orgMonitorStatus(new Set(["ORG-TEST"]), scopeOf(trial.bundle, new Set(["ORG-TEST"])), "FA"), "not_started");
}

// B3 项目经办人员执行规则范围
{
  let bundle = seeded();
  bundle.runtime.isolated = {
    ...emptyIsolated(),
    projects: [{ id: "TEST-FA-9600", name: "隔离测试投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 9600, eac_complete: true, budget_version_valid: true }],
  };
  const ran = runRule(bundle, "FA-R20-01", "ORG-TEST", false);
  ran.bundle.runtime.batches.push({
    ...ran.bundle.runtime.batches[0],
    id: "RUN-ISO-COPY",
    ruleId: "NEW-FA-RULE-002",
    orgId: "ORG-HQ",
  });
  const user = person("USER-PROJECT-A");
  const orgIds = intersectOrgScope("ORG-A1", false, user);
  const allowed = authorizedObjectIds(user);
  const { executedRuleIds } = awaitImport();
  const cardIds = executedRuleIds({
    orgIds,
    allowedObjectIds: allowed,
    periodStart: "2026-01-01",
    periodEnd: "2026-06-30",
    asOf: "2026-06-30",
    batches: ran.bundle.runtime.batches,
  });
  check("B3 卡片与明细去重数一致", cardIds.length, new Set(cardIds).size);
  check("B3 明细不含隔离规则", cardIds.includes("NEW-FA-RULE-002"), false);
}

function awaitImport(): { executedRuleIds: (input: { orgIds: Set<string>; allowedObjectIds: string[] | null; periodStart: string; periodEnd: string; asOf: string; batches: { kind: string; status: string; businessDate: string; ruleId: string; orgId: string; facts?: { orgId: string; objectId: string }[] }[] }) => string[] } {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("../lib/overview");
  } catch {
    return {
      executedRuleIds: (input) => {
        const ids = new Set<string>();
        for (const e of seed.rule_evaluations) {
          if (e.window_end >= input.periodStart && e.window_end <= input.periodEnd && e.evaluated_at <= input.asOf) ids.add(e.rule_id);
        }
        for (const b of input.batches) {
          if (b.kind === "formal" && b.status === "completed" && b.businessDate <= input.asOf) ids.add(b.ruleId);
        }
        return [...ids];
      },
    };
  }
}

// C1 列表与详情同一时点等级
{
  let bundle: RuntimeBundle = { runtime: { ...emptyRuntime("2026-06-20"), isolated: emptyIsolated() }, risks: [], actions: [] };
  bundle.runtime.isolated = {
    ...emptyIsolated(),
    projects: [{ id: "TEST-P", name: "隔离投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 9600, eac_complete: true, budget_version_valid: true }],
  };
  const first = runRule(bundle, "FA-R20-01", "ORG-TEST", false);
  const upgradedBundle = structuredClone(first.bundle);
  upgradedBundle.runtime.businessDate = "2026-06-24";
  upgradedBundle.runtime.isolated!.projects[0].eac = 10200;
  const upgraded = runRule(upgradedBundle, "FA-R20-01", "ORG-TEST", false);
  const risk = upgraded.bundle.risks[0];
  const list = snapshotRisksAtAsOf(upgraded.bundle.risks, "2026-06-20", upgraded.bundle.actions, upgraded.bundle.runtime.hitLogs)[0];
  const detail = riskAtAsOf(risk, "2026-06-20", upgraded.bundle.actions, upgraded.bundle.runtime.hitLogs);
  check("C1 回看 20 日列表与详情均为关注", [list?.severity, detail?.severity, list?.last_seen_at], ["yellow", "yellow", "2026-06-20"]);
  const later = snapshotRisksAtAsOf(upgraded.bundle.risks, "2026-06-24", upgraded.bundle.actions, upgraded.bundle.runtime.hitLogs)[0];
  check("C1 6 月 24 日显示高风险", later?.severity, "red");
}

// C2 下钻沿用快照
{
  let bundle: RuntimeBundle = { runtime: { ...emptyRuntime("2026-06-20"), isolated: emptyIsolated() }, risks: [], actions: [] };
  bundle.runtime.isolated = {
    ...emptyIsolated(),
    projects: [{ id: "TEST-P", name: "隔离投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 9600, eac_complete: true, budget_version_valid: true }],
  };
  const first = runRule(bundle, "FA-R20-01", "ORG-TEST", false);
  const id = first.bundle.risks[0].id;
  let risks = first.bundle.risks;
  let actions = first.bundle.actions;
  for (const step of [
    { date: "2026-06-20", kind: "claim" as const, who: "USER-HQ-REG", note: "认领核查" },
    { date: "2026-06-25", kind: "confirm_rectification" as const, who: "USER-HQ-REG", note: "确认整改", assigneeUserId: "USER-A1", dueDate: "2026-07-15", measure: "压降投资" },
    { date: "2026-06-28", kind: "submit_rectification" as const, who: "USER-A1", note: "提交复核说明" },
    { date: "2026-06-30", kind: "pass_verification" as const, who: "USER-HQ-REVIEW", note: "复核通过" },
  ]) {
    const u = person(step.who);
    const res = applyCaseAction(risks, actions, { riskId: id, kind: step.kind, actor: u.name, actorUserId: step.who, note: step.note, assigneeUserId: step.assigneeUserId, dueDate: step.dueDate, measure: step.measure }, step.date);
    risks = res.risks;
    actions = res.actions;
  }
  const snap = snapshotRisksAtAsOf(risks, "2026-06-20", actions, first.bundle.runtime.hitLogs).find((r) => r.id === id);
  const drill = risks.find((r) => r.id === id);
  check("C2 回看下钻仍为核查中", snap?.status, "investigating");
  check("C2 当时任务期限为 6 月 30 日", snap?.current_task_due_date, "2026-06-30");
  check("C2 不提前展示整改计划和关闭结论", [Boolean(snap?.rectification_plan), snap?.close_reason ?? null], [false, null]);
  check("C2 当前记录已关闭", drill?.status, "closed");
}

// C3 原始样例 R12
{
  const r12 = seed.risk_cases.find((r) => r.id === "R12")!;
  const list = snapshotRisksAtAsOf(seed.risk_cases, "2026-06-30", seed.case_actions).find((r) => r.id === "R12");
  check("C3 列表保留 6 月 10 日期限", list?.current_task_due_date, "2026-06-10");
  check("C3 列表保留整改计划", Boolean(list?.rectification_plan), true);
  check("C3 详情期限仍为 6 月 10 日", r12.current_task_due_date, "2026-06-10");
}

console.log("演示验收修订合计", passed + failed, "通过", passed, "未通过", failed);
if (failed) process.exitCode = 1;

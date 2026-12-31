/**
 * 规则边界、批次去重、处置闭环与统计口径自检。
 * 使用隔离数据，不改写原始样例。
 */
import { emptyRuntime, emptyIsolated } from "../lib/runtime-model";
import { trialOrRun, syncTodosAfterAction } from "../lib/monitoring-runtime";
import {
  evaluateEacProject,
  evaluateDuplicatePayments,
  evaluateHoldings,
  evaluateEventExposure,
} from "../lib/rule-engine";
import { seed } from "../lib/seed";
import { caseRemainsInSupervisionScope } from "../lib/supervision-scope";
import { inScopeProjects } from "../lib/overview";
import { NAV_ITEMS } from "../lib/seed";
import type { RiskCase } from "../lib/types";

let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed += 1;
  console.log(`${ok ? "通过" : "未通过"}  ${name}  实际=${JSON.stringify(actual)} 预期=${JSON.stringify(expected)}`);
}

const users = [
  { id: "USER-HQ-REG", name: "总部监管人员A", role_ids: ["ROLE-HQ-SUPERVISE"], org_id: "ORG-HQ", status: "enabled" },
  { id: "USER-HQ-REVIEW", name: "总部复核人员B", role_ids: ["ROLE-HQ-SUPERVISE"], org_id: "ORG-HQ", status: "enabled" },
  { id: "USER-A1", name: "三级单位A1经办", role_ids: ["ROLE-UNIT"], org_id: "ORG-A1", status: "enabled" },
  { id: "USER-UNIT-A", name: "二级单位管理人员", role_ids: ["ROLE-UNIT"], org_id: "ORG-A", status: "enabled" },
];

check("导航不含工程独立页", NAV_ITEMS.some((n) => n.route === "/engineering-projects"), false);
check("R05 仍保留在监管范围", caseRemainsInSupervisionScope(seed.risk_cases.find((r) => r.id === "R05")!), true);
check("R06 仍保留在监管范围", caseRemainsInSupervisionScope(seed.risk_cases.find((r) => r.id === "R06")!), true);
check("R07 仍保留在监管范围", caseRemainsInSupervisionScope(seed.risk_cases.find((r) => r.id === "R07")!), true);
check("R12 仍保留在监管范围", caseRemainsInSupervisionScope(seed.risk_cases.find((r) => r.id === "R12")!), true);
check("工程专属 R11 退出本版汇总", caseRemainsInSupervisionScope(seed.risk_cases.find((r) => r.id === "R11")!), false);

const hq = new Set(seed.organizations.map((o) => o.id));
const projects = inScopeProjects(hq, null);
check("纳管项目不含境内纯工程项目简单相加旧值75", projects.length === 75, false);
check("纳管项目含 FA-P001", projects.some((p) => p.id === "FA-P001"), true);
check("纳管项目含境外 ENG-P001", projects.some((p) => p.id === "ENG-P001"), true);

const fa = (eac: number | null, budget: number | null, complete = true) =>
  evaluateEacProject(
    { id: "T", name: "T", owner_org_id: "ORG-TEST", eac, effective_approved_budget: budget, eac_complete: complete, budget_version_valid: budget != null },
    { attention_eac_ratio_gte: 0.95, red_eac_ratio_gt: 1 },
  );

check("T07 9499 未命中", fa(9499, 10000).outcome, "clear");
check("T07 9500 关注", fa(9500, 10000).severity, "yellow");
check("T07 10000 关注", fa(10000, 10000).severity, "yellow");
check("T07 10001 高风险", fa(10001, 10000).severity, "red");
check("T07 概算缺失不判正常", fa(9600, null).outcome, "insufficient");
check("T07 概算为零不除零", fa(9600, 0).outcome, "insufficient");
check("T07 预测不完整不判正常", fa(9600, 10000, false).outcome, "insufficient");
check("T07 FA-P001 占比", evaluateEacProject({ id: "FA-P001", name: "x", owner_org_id: "ORG-A1", eac: 11800, effective_approved_budget: 10000, eac_complete: true }, { attention_eac_ratio_gte: 0.95, red_eac_ratio_gt: 1 }).inputs.ratio_pct, 118);
check("T07 FA-P001 偏差率", evaluateEacProject({ id: "FA-P001", name: "x", owner_org_id: "ORG-A1", eac: 11800, effective_approved_budget: 10000, eac_complete: true }, { attention_eac_ratio_gte: 0.95, red_eac_ratio_gt: 1 }).inputs.deviation_pct, 18);

const dup = evaluateDuplicatePayments(
  [
    { id: "P1", voucher_id: "V1", payer_org_id: "ORG-TEST", counterparty_id: "C", amount_wan_cny: 500, contract_id: "H1", obligation_id: "O1", direction: "outflow" },
    { id: "P2", voucher_id: "V2", payer_org_id: "ORG-TEST", counterparty_id: "C", amount_wan_cny: 500, contract_id: "H2", obligation_id: "O2", direction: "outflow" },
    { id: "P1-copy", voucher_id: "V1", payer_org_id: "ORG-TEST", counterparty_id: "C", amount_wan_cny: 500, contract_id: "H1", obligation_id: "O1", direction: "outflow" },
  ],
  { amount_tolerance_wan: 0 },
);
check("T12 两笔独立支付形成候选", dup.some((f) => f.outcome === "hit" && (f.inputs.payment_ids as string[]).length === 2), true);

check(
  "T13 60/60/60.01 不命中",
  evaluateHoldings(
    [
      { id: "a", investor_id: "I", investee_id: "J", source_type: "批准", pct: 60, effective_date: "2026-01-01", snapshot_date: "2026-06-30" },
      { id: "b", investor_id: "I", investee_id: "J", source_type: "工商", pct: 60, effective_date: "2026-01-01", snapshot_date: "2026-06-30" },
      { id: "c", investor_id: "I", investee_id: "J", source_type: "台账", pct: 60.01, effective_date: "2026-01-01", snapshot_date: "2026-06-30" },
    ],
    { comparison_tolerance_pp: 0.01, require_same_effective_date: 1 },
  )[0].outcome,
  "clear",
);
check(
  "T13 60/60/60.02 命中",
  evaluateHoldings(
    [
      { id: "a", investor_id: "I", investee_id: "J", source_type: "批准", pct: 60, effective_date: "2026-01-01", snapshot_date: "2026-06-30" },
      { id: "b", investor_id: "I", investee_id: "J", source_type: "工商", pct: 60, effective_date: "2026-01-01", snapshot_date: "2026-06-30" },
      { id: "c", investor_id: "I", investee_id: "J", source_type: "台账", pct: 60.02, effective_date: "2026-01-01", snapshot_date: "2026-06-30" },
    ],
    { comparison_tolerance_pp: 0.01, require_same_effective_date: 1 },
  )[0].outcome,
  "hit",
);
check(
  "T13 不同有效日不直接判异常",
  evaluateHoldings(
    [
      { id: "a", investor_id: "I", investee_id: "J", source_type: "批准", pct: 60, effective_date: "2026-01-01", snapshot_date: "2026-06-30" },
      { id: "b", investor_id: "I", investee_id: "J", source_type: "台账", pct: 55, effective_date: "2025-01-01", snapshot_date: "2026-06-30" },
    ],
    { comparison_tolerance_pp: 0.01, require_same_effective_date: 1 },
  )[0].outcome,
  "insufficient",
);

const intlHit = evaluateEventExposure(
  [{ id: "E1", title: "事件", event_date: "2026-05-15", route_ids: ["ROUTE-R1"] }],
  [{ id: "ENG-P001", name: "境外", owner_org_id: "ORG-OV", route_ids: ["ROUTE-R1"] }],
  [{ id: "EXP", project_id: "ENG-P001", event_id: "E1", route_id: "ROUTE-R1", ended: false }],
  { event_window_days: 90 },
  "2026-06-30",
);
check("T14 正例命中", intlHit.some((f) => f.outcome === "hit"), true);
const intlMiss = evaluateEventExposure(
  [{ id: "E1", title: "事件", event_date: "2026-05-15", route_ids: ["ROUTE-R1"] }],
  [{ id: "P2", name: "境外", owner_org_id: "ORG-OV", route_ids: ["ROUTE-R2"] }],
  [{ id: "EXP", project_id: "P2", event_id: "E1", ended: false }],
  { event_window_days: 90 },
  "2026-06-30",
);
check("T14 航线不相交不触发", intlMiss.every((f) => f.outcome !== "hit"), true);

let runtime = emptyRuntime("2026-06-30");
runtime.isolated = {
  ...emptyIsolated(),
  projects: [{ id: "TEST-FA-9600", name: "隔离测试投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 9600, eac_complete: true, budget_version_valid: true }],
};
let risks: RiskCase[] = JSON.parse(JSON.stringify(seed.risk_cases));
let actions = JSON.parse(JSON.stringify(seed.case_actions));

const trial = trialOrRun(
  { runtime, risks, actions },
  {
    ruleId: "FA-R20-01",
    ruleName: "预计完工投资与有效概算偏差",
    params: { attention_eac_ratio_gte: 0.95, red_eac_ratio_gt: 1 },
    ruleVersion: "DRAFT",
    published: true,
    enabled: true,
    kind: "trial",
    actor: { id: "USER-CONFIG", name: "配置管理员A" },
    orgId: "ORG-TEST",
    periodStart: "2026-01-01",
    periodEnd: "2026-06-30",
    sourceBatchId: "ISO-TRIAL-1",
    scenarioId: "FA-S20",
    domain: "FA",
    users,
  },
);
check("T08 试算 96% 为关注", trial.batch.facts.find((f) => f.objectId === "TEST-FA-9600")?.severity, "yellow");
check("T08 试算不新增事项", trial.bundle.risks.length, risks.length);

const formal = trialOrRun(trial.bundle, {
  ruleId: "FA-R20-01",
  ruleName: "预计完工投资与有效概算偏差",
  params: { attention_eac_ratio_gte: 0.95, red_eac_ratio_gt: 1 },
  ruleVersion: "V1",
  published: true,
  enabled: true,
  kind: "formal",
  actor: { id: "USER-HQ-REG", name: "总部监管人员A" },
  orgId: "ORG-TEST",
  periodStart: "2026-01-01",
  periodEnd: "2026-06-30",
  sourceBatchId: "ISO-FA-1",
  scenarioId: "FA-S20",
  domain: "FA",
  users,
});
check("T09 正式运行生成事项", formal.batch.createdRiskIds.length, 1);
check("T09 生成预警", formal.bundle.runtime.alerts.length > 0, true);
check("T09 生成待办", formal.bundle.runtime.todos.some((t) => t.status === "open"), true);
check("T09 生成消息", formal.bundle.runtime.messages.length > 0, true);

const again = trialOrRun(formal.bundle, {
  ruleId: "FA-R20-01",
  ruleName: "预计完工投资与有效概算偏差",
  params: { attention_eac_ratio_gte: 0.95, red_eac_ratio_gt: 1 },
  ruleVersion: "V1",
  published: true,
  enabled: true,
  kind: "formal",
  actor: { id: "USER-HQ-REG", name: "总部监管人员A" },
  orgId: "ORG-TEST",
  periodStart: "2026-01-01",
  periodEnd: "2026-06-30",
  sourceBatchId: "ISO-FA-1",
  scenarioId: "FA-S20",
  domain: "FA",
  users,
});
check("T09 同批重复提交不新增事项", again.bundle.risks.length, formal.bundle.risks.length);

const upgradedRuntime = {
  ...formal.bundle.runtime,
  isolated: {
    ...formal.bundle.runtime.isolated!,
    projects: [{ id: "TEST-FA-9600", name: "隔离测试投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 10200, eac_complete: true, budget_version_valid: true }],
  },
};
const upgraded = trialOrRun(
  { runtime: upgradedRuntime, risks: formal.bundle.risks, actions: formal.bundle.actions },
  {
    ruleId: "FA-R20-01",
    ruleName: "预计完工投资与有效概算偏差",
    params: { attention_eac_ratio_gte: 0.95, red_eac_ratio_gt: 1 },
    ruleVersion: "V1",
    published: true,
    enabled: true,
    kind: "formal",
    actor: { id: "USER-HQ-REG", name: "总部监管人员A" },
    orgId: "ORG-TEST",
    periodStart: "2026-01-01",
    periodEnd: "2026-06-30",
    sourceBatchId: "ISO-FA-2",
    scenarioId: "FA-S20",
    domain: "FA",
    users,
  },
);
const newRisk = upgraded.bundle.risks.find((r) => r.id === formal.batch.createdRiskIds[0])!;
check("T09 升级后仍为同一事项", upgraded.batch.createdRiskIds.length, 0);
check("T09 升级为高风险", newRisk.severity, "red");
check("T09 保留两次命中记录", upgraded.bundle.runtime.hitLogs.filter((h) => h.riskId === newRisk.id).length >= 2, true);

const draft97 = trialOrRun({
  ...upgraded.bundle,
  runtime: {
    ...upgraded.bundle.runtime,
    isolated: {
      ...upgraded.bundle.runtime.isolated!,
      projects: [{ id: "TEST-FA-9600", name: "隔离测试投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 9600, eac_complete: true, budget_version_valid: true }],
    },
  },
}, {
  ruleId: "FA-R20-01",
  ruleName: "预计完工投资与有效概算偏差",
  params: { attention_eac_ratio_gte: 0.97, red_eac_ratio_gt: 1 },
  ruleVersion: "DRAFT-97",
  published: true,
  enabled: true,
  kind: "trial",
  actor: { id: "USER-CONFIG", name: "配置管理员A" },
  orgId: "ORG-TEST",
  periodStart: "2026-01-01",
  periodEnd: "2026-06-30",
  sourceBatchId: "ISO-TRIAL-97",
  scenarioId: "FA-S20",
  domain: "FA",
  users,
});
check("T08 关注下限改为97%后 96% 试算未命中", draft97.batch.facts.find((f) => f.objectId === "TEST-FA-9600")?.outcome, "clear");
check("T08 原预警不因草稿试算关闭", draft97.bundle.risks.find((r) => r.id === newRisk.id)?.status !== "closed", true);

let handled: RiskCase = { ...newRisk, status: "investigating", assignee_user_id: "USER-HQ-REG" };
let rt = syncTodosAfterAction(upgraded.bundle.runtime, handled, users, "2026-06-30", "claim");
handled = { ...handled, status: "rectifying", current_task_type: "rectification", rectification_plan: { measure: "压降投资", responsible_display_name: "三级单位A1经办", due_date: "2026-07-15" } };
rt = syncTodosAfterAction(rt, handled, users, "2026-06-30", "confirm_rectification");
check("T11 整改待办已生成", rt.todos.some((t) => t.riskId === handled.id && t.node === "rectification" && t.status === "open"), true);
handled = { ...handled, status: "pending_verification", current_task_type: "verification" };
rt = syncTodosAfterAction(rt, handled, users, "2026-06-30", "submit_rectification");
check("T11 提交后仍属未关闭整改节点", handled.status, "pending_verification");
handled = { ...handled, status: "closed", close_reason: "rectified" };
rt = syncTodosAfterAction(rt, handled, users, "2026-06-30", "pass_verification");
check("T11 关闭后待办清除", rt.todos.filter((t) => t.riskId === handled.id && t.status === "open").length, 0);

const faCases = seed.risk_cases.filter((r) => caseRemainsInSupervisionScope(r) && r.domains.includes("FA") && ["R01", "R02", "R10", "R14"].includes(r.id));
check("T03 投资基线四件仍在", faCases.length, 4);
const intlCases = seed.risk_cases.filter((r) => caseRemainsInSupervisionScope(r) && r.domains.includes("INTL") && ["R05", "R06", "R07", "R12"].includes(r.id));
check("T02 国际化四件仍在", intlCases.length, 4);

console.log(`\n闭环自检：失败 ${failed}`);
if (failed) process.exit(1);

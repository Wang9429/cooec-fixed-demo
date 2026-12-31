/**
 * PR #1 复核反例。先按期望行为断言，修复前应失败，修复后应通过。
 * 使用隔离合成数据，不改写原始样例。
 */
import { emptyIsolated, emptyRuntime } from "../lib/runtime-model";
import { checkDueReminders, syncTodosAfterAction, trialOrRun } from "../lib/monitoring-runtime";
import {
  evaluateDuplicatePayments,
  evaluateEventExposure,
  evaluateHoldings,
} from "../lib/rule-engine";
import { applyCaseAction } from "../lib/case-workflow";
import { isRectifiedClosedInPeriod, riskAtAsOf } from "../lib/risks";
import {
  pendingInvestigationCases,
  validHitRecords,
  type OverviewScope,
} from "../lib/overview";
import { riskVisible } from "../lib/config";
import { seed } from "../lib/seed";
import type { CaseAction, RiskCase } from "../lib/types";
import { config } from "../lib/config";

let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed += 1;
  console.log(`${ok ? "通过" : "未通过"}  ${name}  实际=${JSON.stringify(actual)} 预期=${JSON.stringify(expected)}`);
}

const users = config.users.map((u) => ({
  id: u.id,
  name: u.name,
  role_ids: u.role_ids,
  org_id: u.org_id,
  status: u.status,
}));

function mineTodos(runtime: ReturnType<typeof emptyRuntime>, userId: string) {
  return (runtime.todos ?? []).filter(
    (t) => t.status === "open" && (t.assigneeUserId === userId || (!t.assigneeUserId && t.candidateUserIds.includes(userId))),
  );
}

function runFa(eac: number, batch: string, runtime = emptyRuntime("2026-06-30"), risks: RiskCase[] = [], actions: CaseAction[] = []) {
  runtime.businessDate = runtime.businessDate || "2026-06-30";
  runtime.isolated = {
    ...emptyIsolated(),
    projects: [{
      id: "TEST-FA-9600",
      name: "隔离测试投资项目",
      owner_org_id: "ORG-TEST",
      effective_approved_budget: 10000,
      eac,
      eac_complete: true,
      budget_version_valid: true,
    }],
  };
  return trialOrRun(
    { runtime, risks, actions },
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
      sourceBatchId: batch,
      scenarioId: "FA-S20",
      domain: "FA",
      users,
    },
  );
}

// ----- 01 待办交接 -----
{
  const formal = runFa(9600, "ISO-FA-9600");
  const riskId = formal.batch.createdRiskIds[0];
  let risks = formal.bundle.risks;
  let actions = formal.bundle.actions;
  let runtime = formal.bundle.runtime;

  const claim = applyCaseAction(risks, actions, {
    riskId,
    kind: "claim",
    actor: "总部监管人员A",
    actorUserId: "USER-HQ-REG",
    note: "认领核查隔离测试事项。",
  }, "2026-06-20");
  risks = claim.risks;
  actions = claim.actions;
  runtime = syncTodosAfterAction(runtime, risks.find((r) => r.id === riskId)!, users, "2026-06-20", "claim");
  check("01 认领后监管A有且仅有一条待办", mineTodos(runtime, "USER-HQ-REG").filter((t) => t.riskId === riskId).length, 1);

  const confirm = applyCaseAction(risks, actions, {
    riskId,
    kind: "confirm_rectification",
    actor: "总部监管人员A",
    actorUserId: "USER-HQ-REG",
    note: "核查确认需整改。",
    measure: "压降预计完工投资",
    responsible: "三级单位A1经办人员",
    assigneeUserId: "USER-A1",
    dueDate: "2026-07-15",
  }, "2026-06-25");
  risks = confirm.risks;
  actions = confirm.actions;
  const afterConfirm = risks.find((r) => r.id === riskId)!;
  runtime = syncTodosAfterAction(runtime, afterConfirm, users, "2026-06-25", "confirm_rectification");
  check("01 确认整改后监管A当前待办消失", mineTodos(runtime, "USER-HQ-REG").some((t) => t.riskId === riskId), false);
  check("01 确认整改后A1从我的待办接到唯一任务", mineTodos(runtime, "USER-A1").filter((t) => t.riskId === riskId).length, 1);
  check("01 整改待办指定人为A1", runtime.todos.find((t) => t.riskId === riskId && t.status === "open")?.assigneeUserId, "USER-A1");

  const submit = applyCaseAction(risks, actions, {
    riskId,
    kind: "submit_rectification",
    actor: "三级单位A1经办人员",
    actorUserId: "USER-A1",
    note: "提交整改材料申请复核。",
  }, "2026-06-28");
  risks = submit.risks;
  actions = submit.actions;
  runtime = syncTodosAfterAction(runtime, risks.find((r) => r.id === riskId)!, users, "2026-06-28", "submit_rectification");
  check("01 提交后A1当前待办消失", mineTodos(runtime, "USER-A1").some((t) => t.riskId === riskId), false);
  check("01 提交后复核B接到唯一任务", mineTodos(runtime, "USER-HQ-REVIEW").filter((t) => t.riskId === riskId).length, 1);

  const ret = applyCaseAction(risks, actions, {
    riskId,
    kind: "return_verification",
    actor: "总部复核人员B",
    actorUserId: "USER-HQ-REVIEW",
    note: "材料不足，退回补正。",
  }, "2026-06-28");
  risks = ret.risks;
  actions = ret.actions;
  runtime = syncTodosAfterAction(runtime, risks.find((r) => r.id === riskId)!, users, "2026-06-28", "return_verification");
  check("01 退回后复核B当前待办消失", mineTodos(runtime, "USER-HQ-REVIEW").some((t) => t.riskId === riskId), false);
  check("01 退回后A1重新接到整改任务", mineTodos(runtime, "USER-A1").filter((t) => t.riskId === riskId).length, 1);

  const resubmit = applyCaseAction(risks, actions, {
    riskId,
    kind: "submit_rectification",
    actor: "三级单位A1经办人员",
    actorUserId: "USER-A1",
    note: "按退回意见补正后再次提交。",
  }, "2026-06-28");
  risks = resubmit.risks;
  actions = resubmit.actions;
  runtime = syncTodosAfterAction(runtime, risks.find((r) => r.id === riskId)!, users, "2026-06-28", "submit_rectification");
  check("01 再次提交后复核B再次接到任务", mineTodos(runtime, "USER-HQ-REVIEW").filter((t) => t.riskId === riskId).length, 1);

  const pass = applyCaseAction(risks, actions, {
    riskId,
    kind: "pass_verification",
    actor: "总部复核人员B",
    actorUserId: "USER-HQ-REVIEW",
    note: "复核通过，同意关闭。",
  }, "2026-06-30");
  risks = pass.risks;
  actions = pass.actions;
  runtime = syncTodosAfterAction(runtime, risks.find((r) => r.id === riskId)!, users, "2026-06-30", "pass_verification");
  check("01 关闭后相关当前待办清零", runtime.todos.filter((t) => t.riskId === riskId && t.status === "open").length, 0);

  // ----- 02 消息范围 -----
  const unitA = config.users.find((u) => u.id === "USER-UNIT-A")!;
  const unitB = config.users.find((u) => u.id === "USER-UNIT-B")!;
  const closedRisk = risks.find((r) => r.id === riskId)!;
  check("02 单位A不能查看隔离事项", riskVisible(unitA, closedRisk), false);
  check("02 单位B不能查看隔离事项", riskVisible(unitB, closedRisk), false);
  check("02 确认整改消息不发给单位A", runtime.messages.some((m) => m.riskId === riskId && m.userId === "USER-UNIT-A"), false);
  check("02 确认整改消息不发给单位B", runtime.messages.some((m) => m.riskId === riskId && m.userId === "USER-UNIT-B"), false);
  const reviewMsgs = runtime.messages.filter((m) => m.riskId === riskId && m.userId === "USER-HQ-REVIEW" && (m.type === "submit_rectification" || m.title.includes("submit_rectification") || m.body.includes("待复核") || m.type.includes("submit")));
  check("02 复核B收到两次不同轮次提交提醒", runtime.messages.filter((m) => m.riskId === riskId && m.userId === "USER-HQ-REVIEW" && m.type === "submit_rectification").length, 2);

  const dueRuntime = checkDueReminders({ ...runtime, businessDate: "2026-07-15" }, risks, users);
  check("02 关闭后不再新增催办", dueRuntime.messages.filter((m) => m.riskId === riskId && m.createdAt === "2026-07-15").length, 0);
}

// 待复核到期提醒应发给复核B
{
  const formal = runFa(9600, "ISO-FA-DUE");
  const riskId = formal.batch.createdRiskIds[0];
  let risks = formal.bundle.risks;
  let actions = formal.bundle.actions;
  let runtime = formal.bundle.runtime;
  const claim = applyCaseAction(risks, actions, { riskId, kind: "claim", actor: "总部监管人员A", actorUserId: "USER-HQ-REG", note: "认领核查。" }, "2026-06-20");
  risks = claim.risks; actions = claim.actions;
  const confirm = applyCaseAction(risks, actions, { riskId, kind: "confirm_rectification", actor: "总部监管人员A", actorUserId: "USER-HQ-REG", note: "确认需整改。", measure: "压降投资", assigneeUserId: "USER-A1", dueDate: "2026-06-30" }, "2026-06-25");
  risks = confirm.risks; actions = confirm.actions;
  const submit = applyCaseAction(risks, actions, { riskId, kind: "submit_rectification", actor: "三级单位A1经办人员", actorUserId: "USER-A1", note: "提交复核。" }, "2026-06-28");
  risks = submit.risks; actions = submit.actions;
  runtime = syncTodosAfterAction(runtime, risks.find((r) => r.id === riskId)!, users, "2026-06-28", "submit_rectification");
  const due = checkDueReminders({ ...runtime, businessDate: "2026-06-30" }, risks, users);
  check("02 待复核到期提醒发给复核B", due.messages.some((m) => m.riskId === riskId && m.userId === "USER-HQ-REVIEW" && (m.type === "due" || m.type === "overdue" || m.type === "upcoming")), true);
}

// ----- 03 参数与批次 -----
{
  const { resolveRunParams, sourceBatchIdFor } = awaitImport();
  const saved = { attention_eac_ratio_gte: 0.95, red_eac_ratio_gt: 1 };
  const form = { attention_eac_ratio_gte: 0.97, red_eac_ratio_gt: 1 };
  check("03 试算读取当前表单97%", resolveRunParams("trial", form, saved, saved).attention_eac_ratio_gte, 0.97);
  check("03 发布前正式运行仍按已发布95%", resolveRunParams("formal", form, saved, saved).attention_eac_ratio_gte, 0.95);

  const first = sourceBatchIdFor({ ruleId: "FA-R20-01", ruleVersion: "V1", orgId: "ORG-TEST", dataFingerprint: "TEST-FA-9600|10000|9600", periodStart: "2026-01-01", periodEnd: "2026-06-30" });
  const again = sourceBatchIdFor({ ruleId: "FA-R20-01", ruleVersion: "V1", orgId: "ORG-TEST", dataFingerprint: "TEST-FA-9600|10000|9600", periodStart: "2026-01-01", periodEnd: "2026-06-30" });
  const updated = sourceBatchIdFor({ ruleId: "FA-R20-01", ruleVersion: "V1", orgId: "ORG-TEST", dataFingerprint: "TEST-FA-9600|10000|10200", periodStart: "2026-01-01", periodEnd: "2026-06-30" });
  check("03 同一已保存数据源批次稳定", first, again);
  check("03 更新数据形成新源批次", first === updated, false);

  const run1 = runFa(9600, first);
  const run2 = trialOrRun(run1.bundle, {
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
    sourceBatchId: first,
    scenarioId: "FA-S20",
    domain: "FA",
    users,
  });
  check("03 同一源批次重交不新增批次", run2.bundle.runtime.batches.filter((b) => b.kind === "formal" && b.sourceBatchId === first).length, 1);
  check("03 同一源批次重交不新增命中记录", run2.bundle.runtime.hitLogs.filter((h) => h.riskId === run1.batch.createdRiskIds[0]).length, 1);

  const upgradedRuntime = {
    ...run1.bundle.runtime,
    isolated: {
      ...run1.bundle.runtime.isolated!,
      projects: [{ id: "TEST-FA-9600", name: "隔离测试投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 10200, eac_complete: true, budget_version_valid: true }],
    },
  };
  const upgraded = trialOrRun(
    { runtime: upgradedRuntime, risks: run1.bundle.risks, actions: run1.bundle.actions },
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
      sourceBatchId: updated,
      scenarioId: "FA-S20",
      domain: "FA",
      users,
    },
  );
  const risk = upgraded.bundle.risks.find((r) => r.id === run1.batch.createdRiskIds[0])!;
  check("03 新数据批次升级为高风险", risk.severity, "red");
  check("03 升级保留两次命中依据", upgraded.bundle.runtime.hitLogs.filter((h) => h.riskId === risk.id).length >= 2, true);
}

// ----- 04 排除后新证据 -----
{
  let runtime = emptyRuntime("2026-06-30");
  runtime.isolated = {
    ...emptyIsolated(),
    events: [{ id: "EVT-E1", title: "事件E1", event_date: "2026-06-30", valid_from: "2026-06-30", valid_to: null, route_ids: ["ROUTE-R1"], status: "持续关注" }],
    projectRoutes: [{ id: "TEST-OV-P1", name: "隔离境外项目", owner_org_id: "ORG-TEST", route_ids: ["ROUTE-R1"] }],
    exposures: [{ id: "EXP-E1", project_id: "TEST-OV-P1", event_id: "EVT-E1", route_id: "ROUTE-R1", status: "open", ended: false }],
  };
  const first = trialOrRun(
    { runtime, risks: [], actions: [] },
    {
      ruleId: "INT-R01",
      ruleName: "国际事件业务影响",
      params: { event_window_days: 90 },
      ruleVersion: "V1",
      published: true,
      enabled: true,
      kind: "formal",
      actor: { id: "USER-HQ-REG", name: "总部监管人员A" },
      orgId: "ORG-TEST",
      periodStart: "2026-01-01",
      periodEnd: "2026-06-30",
      sourceBatchId: "ISO-INT-E1",
      scenarioId: "INT-S01",
      domain: "INTL",
      users,
    },
  );
  const e1 = first.bundle.risks.find((r) => r.rule_id === "INT-R01")!;
  const excluded = { ...e1, status: "excluded" as const, close_reason: "excluded" as const };
  const risks = first.bundle.risks.map((r) => (r.id === e1.id ? excluded : r));
  const rerunSame = trialOrRun(
    { runtime: first.bundle.runtime, risks, actions: first.bundle.actions },
    {
      ruleId: "INT-R01",
      ruleName: "国际事件业务影响",
      params: { event_window_days: 90 },
      ruleVersion: "V1",
      published: true,
      enabled: true,
      kind: "formal",
      actor: { id: "USER-HQ-REG", name: "总部监管人员A" },
      orgId: "ORG-TEST",
      periodStart: "2026-01-01",
      periodEnd: "2026-06-30",
      sourceBatchId: "ISO-INT-E1-AGAIN",
      scenarioId: "INT-S01",
      domain: "INTL",
      users,
    },
  );
  check("04 相同证据重跑不重复派单", rerunSame.batch.createdRiskIds.length, 0);

  const nextRuntime = {
    ...rerunSame.bundle.runtime,
    isolated: {
      ...rerunSame.bundle.runtime.isolated!,
      events: [
        { id: "EVT-E1", title: "事件E1", event_date: "2026-06-30", valid_from: "2026-06-30", valid_to: null, route_ids: ["ROUTE-R1"], status: "持续关注" },
        { id: "EVT-E2", title: "事件E2", event_date: "2026-06-30", valid_from: "2026-06-30", valid_to: null, route_ids: ["ROUTE-R1"], status: "持续关注" },
      ],
      exposures: [
        { id: "EXP-E1", project_id: "TEST-OV-P1", event_id: "EVT-E1", route_id: "ROUTE-R1", status: "open", ended: false },
        { id: "EXP-E2", project_id: "TEST-OV-P1", event_id: "EVT-E2", route_id: "ROUTE-R1", status: "open", ended: false },
      ],
    },
  };
  const e2 = trialOrRun(
    { runtime: nextRuntime, risks: rerunSame.bundle.risks, actions: rerunSame.bundle.actions },
    {
      ruleId: "INT-R01",
      ruleName: "国际事件业务影响",
      params: { event_window_days: 90 },
      ruleVersion: "V1",
      published: true,
      enabled: true,
      kind: "formal",
      actor: { id: "USER-HQ-REG", name: "总部监管人员A" },
      orgId: "ORG-TEST",
      periodStart: "2026-01-01",
      periodEnd: "2026-06-30",
      sourceBatchId: "ISO-INT-E2",
      scenarioId: "INT-S01",
      domain: "INTL",
      users,
    },
  );
  check("04 不同事件形成新事项", e2.batch.createdRiskIds.length, 1);
  check("04 新事项不指向已排除E1", e2.batch.createdRiskIds[0] === e1.id, false);

  const fa = runFa(9600, "ISO-FA-EXCL");
  const faRisk = fa.bundle.risks.find((r) => r.id === fa.batch.createdRiskIds[0])!;
  const faExcluded = fa.bundle.risks.map((r) => (r.id === faRisk.id ? { ...r, status: "excluded" as const, close_reason: "excluded" as const } : r));
  const faNewRuntime = {
    ...fa.bundle.runtime,
    isolated: {
      ...fa.bundle.runtime.isolated!,
      projects: [{ id: "TEST-FA-9600", name: "隔离测试投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 11500, eac_complete: true, budget_version_valid: true }],
    },
  };
  const faNew = trialOrRun(
    { runtime: faNewRuntime, risks: faExcluded, actions: fa.bundle.actions },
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
      sourceBatchId: "ISO-FA-11500",
      scenarioId: "FA-S20",
      domain: "FA",
      users,
    },
  );
  check("04 排除后新的超概证据形成可办事项", faNew.batch.createdRiskIds.length, 1);
}

// ----- 05 范围与命中统计 -----
{
  const formal = runFa(9600, "ISO-FA-SCOPE");
  const hqOrgs = new Set([...seed.organizations.map((o) => o.id), "ORG-TEST"]);
  const scope: OverviewScope = {
    orgIds: hqOrgs,
    authorizedOrgIds: hqOrgs,
    allowedObjectIds: null,
    risks: formal.bundle.risks,
    actions: formal.bundle.actions,
    asOf: "2026-06-30",
    periodStart: "2026-01-01",
    periodEnd: "2026-06-30",
    ctx: { periodStart: "2026-01-01", periodEnd: "2026-06-30", asOf: "2026-06-30", risks: formal.bundle.risks, allowedObjectIds: null },
  };
  check("05 正式运行后待核查为1", pendingInvestigationCases(scope).filter((r) => r.owner_org_id === "ORG-TEST").length, 1);
  check("05 同一范围有效命中包含隔离项目", validHitRecords(scope).some((h) => h.objectId === "TEST-FA-9600"), true);

  const unitRun = trialOrRun(
    {
      runtime: {
        ...emptyRuntime("2026-06-30"),
        isolated: {
          ...emptyIsolated(),
          projects: [{ id: "TEST-FA-9600", name: "隔离测试投资项目", owner_org_id: "ORG-TEST", effective_approved_budget: 10000, eac: 9600, eac_complete: true, budget_version_valid: true }],
        },
      },
      risks: [],
      actions: [],
    },
    {
      ruleId: "FA-R20-01",
      ruleName: "预计完工投资与有效概算偏差",
      params: { attention_eac_ratio_gte: 0.95, red_eac_ratio_gt: 1 },
      ruleVersion: "V1",
      published: true,
      enabled: true,
      kind: "formal",
      actor: { id: "USER-UNIT-A", name: "二级单位A管理人员" },
      orgId: "ORG-A",
      periodStart: "2026-01-01",
      periodEnd: "2026-06-30",
      sourceBatchId: "UNIT-A-RUN",
      scenarioId: "FA-S20",
      domain: "FA",
      users,
    },
  );
  check("05 单位A范围运行不含隔离项目", unitRun.batch.facts.some((f) => f.objectId === "TEST-FA-9600"), false);
}

// ----- 06 历史快照 -----
{
  const formal = runFa(9600, "ISO-FA-HIST", emptyRuntime("2026-06-20"));
  const riskId = formal.batch.createdRiskIds[0];
  let risks = formal.bundle.risks;
  let actions = formal.bundle.actions;
  const steps: Array<{ date: string; input: Parameters<typeof applyCaseAction>[2] }> = [
    { date: "2026-06-20", input: { riskId, kind: "claim", actor: "总部监管人员A", actorUserId: "USER-HQ-REG", note: "认领核查。" } },
    { date: "2026-06-25", input: { riskId, kind: "confirm_rectification", actor: "总部监管人员A", actorUserId: "USER-HQ-REG", note: "确认需整改。", measure: "压降投资", assigneeUserId: "USER-A1", dueDate: "2026-07-15" } },
    { date: "2026-06-28", input: { riskId, kind: "submit_rectification", actor: "三级单位A1经办人员", actorUserId: "USER-A1", note: "提交复核。" } },
    { date: "2026-06-30", input: { riskId, kind: "pass_verification", actor: "总部复核人员B", actorUserId: "USER-HQ-REVIEW", note: "复核通过。" } },
  ];
  for (const step of steps) {
    const res = applyCaseAction(risks, actions, step.input, step.date);
    risks = res.risks;
    actions = res.actions;
  }
  const current = risks.find((r) => r.id === riskId)!;
  const snap20 = riskAtAsOf(current, "2026-06-20", actions);
  check("06 回看20日状态为核查中", snap20?.status ?? null, "investigating");
  check("06 回看20日节点不是复核", snap20?.current_task_type ?? null, "investigation");
  check("06 回看20日不带30日关闭结论", snap20?.close_reason ?? null, null);
  check("06 回看20日承办人是当时核查人", snap20?.assignee_user_id ?? null, "USER-HQ-REG");
  check("06 6月末完成数为1", isRectifiedClosedInPeriod(riskAtAsOf(current, "2026-06-30", actions)!, "2026-01-01", "2026-06-30", "2026-06-30"), true);

  const reopen = applyCaseAction(risks, actions, { riskId, kind: "reopen", actor: "总部监管人员A", actorUserId: "USER-HQ-REG", note: "新证据重开。" }, "2026-07-01");
  risks = reopen.risks;
  actions = reopen.actions;
  const afterReopen = risks.find((r) => r.id === riskId)!;
  check("06 重开后6月末快照仍计完成", isRectifiedClosedInPeriod(riskAtAsOf(afterReopen, "2026-06-30", actions)!, "2026-01-01", "2026-06-30", "2026-06-30"), true);
  check("06 7月1日事项未结", riskAtAsOf(afterReopen, "2026-07-01", actions)?.status !== "closed", true);

  const closeAgain = applyCaseAction(risks, actions, { riskId, kind: "pass_verification", actor: "总部复核人员B", actorUserId: "USER-HQ-REVIEW", note: "再次复核通过。" }, "2026-07-04");
  // 重开后需重新走整改复核才能再次关闭；若当前实现允许直接通过，仍按再次关闭口径断言
  if (closeAgain.risks.find((r) => r.id === riskId)?.status !== "closed") {
    let r2 = closeAgain.risks;
    let a2 = closeAgain.actions;
    for (const step of [
      { date: "2026-07-02", input: { riskId, kind: "confirm_rectification" as const, actor: "总部监管人员A", actorUserId: "USER-HQ-REG", note: "再次确认整改。", measure: "继续压降", assigneeUserId: "USER-A1", dueDate: "2026-07-20" } },
      { date: "2026-07-03", input: { riskId, kind: "submit_rectification" as const, actor: "三级单位A1经办人员", actorUserId: "USER-A1", note: "再次提交复核。" } },
      { date: "2026-07-04", input: { riskId, kind: "pass_verification" as const, actor: "总部复核人员B", actorUserId: "USER-HQ-REVIEW", note: "再次复核通过。" } },
    ]) {
      const res = applyCaseAction(r2, a2, step.input, step.date);
      r2 = res.risks;
      a2 = res.actions;
    }
    const closed = r2.find((r) => r.id === riskId)!;
    check("06 7月4日再次关闭后当期完成计1", isRectifiedClosedInPeriod(riskAtAsOf(closed, "2026-07-04", a2)!, "2026-07-01", "2026-07-31", "2026-07-04"), true);
    check("06 再次关闭后6月末快照仍为1", isRectifiedClosedInPeriod(riskAtAsOf(closed, "2026-06-30", a2)!, "2026-01-01", "2026-06-30", "2026-06-30"), true);
  } else {
    const closed = closeAgain.risks.find((r) => r.id === riskId)!;
    check("06 7月4日再次关闭后当期完成计1", isRectifiedClosedInPeriod(riskAtAsOf(closed, "2026-07-04", closeAgain.actions)!, "2026-07-01", "2026-07-31", "2026-07-04"), true);
    check("06 再次关闭后6月末快照仍为1", isRectifiedClosedInPeriod(riskAtAsOf(closed, "2026-06-30", closeAgain.actions)!, "2026-01-01", "2026-06-30", "2026-06-30"), true);
  }
}

// ----- 业务判断 -----
{
  const routeMiss = evaluateEventExposure(
    [{ id: "E1", title: "事件", event_date: "2026-05-15", route_ids: ["ROUTE-R1"] }],
    [{ id: "P1", name: "境外", owner_org_id: "ORG-OV", route_ids: ["ROUTE-R1", "ROUTE-R2"] }],
    [{ id: "EXP-R2", project_id: "P1", event_id: "E1", route_id: "ROUTE-R2", ended: false }],
    { event_window_days: 90 },
    "2026-06-30",
  );
  check("航线 仅R2敞口不能作为R1命中证据", routeMiss.some((f) => f.outcome === "hit"), false);

  const missingParty = evaluateDuplicatePayments(
    [
      { id: "P1", voucher_id: "V1", payer_org_id: "ORG-TEST", counterparty_id: null, amount_wan_cny: 500, contract_id: "H1", obligation_id: "O1", direction: "outflow" },
      { id: "P2", voucher_id: "V2", payer_org_id: "ORG-TEST", counterparty_id: null, amount_wan_cny: 500, contract_id: "H2", obligation_id: "O2", direction: "outflow" },
    ],
    { amount_tolerance_wan: 0 },
  );
  check("付款 交易对手缺失不能视为相同并命中", missingParty.some((f) => f.outcome === "hit"), false);
  check("付款 交易对手缺失提示无法判断", missingParty.some((f) => f.outcome === "insufficient"), true);

  const sameSource = evaluateHoldings(
    [
      { id: "a", investor_id: "I", investee_id: "J", source_type: "台账", pct: 60, effective_date: "2026-01-01", snapshot_date: "2026-06-30" },
      { id: "b", investor_id: "I", investee_id: "J", source_type: "台账", pct: 60, effective_date: "2026-01-01", snapshot_date: "2026-06-30" },
    ],
    { comparison_tolerance_pp: 0.01, require_same_effective_date: 1 },
  );
  check("产权 同一来源两条记录不能代替两个来源并判正常", sameSource[0]?.outcome, "insufficient");
}

function awaitImport(): {
  resolveRunParams: (kind: "trial" | "formal", form: Record<string, number>, saved: Record<string, number>, published: Record<string, number>) => Record<string, number>;
  sourceBatchIdFor: (input: { ruleId: string; ruleVersion: string; orgId: string; dataFingerprint: string; periodStart: string; periodEnd: string }) => string;
} {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("../lib/monitor-run");
  } catch {
    return {
      resolveRunParams: (kind, form, saved, published) => (kind === "trial" ? saved : published),
      sourceBatchIdFor: (input) => `LEGACY-${input.ruleId}-${input.ruleVersion}-${input.orgId}`,
    };
  }
}

console.log(`\n复核反例：失败 ${failed}`);
if (failed) process.exit(1);

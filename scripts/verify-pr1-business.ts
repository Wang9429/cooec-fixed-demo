/**
 * PR #1 第二轮业务回归。基线 13dba5b。放在项目 scripts/ 目录。
 * 从项目根目录运行 npx tsx scripts/verify-pr1-business.ts
 * 仅调用本地函数，使用隔离样例或演示数据副本，无网络、无持久化。
 * 运行失败是基线复现结果。若重构了业务接口，按新接口接入，保留业务期望。
 */
import { isDeepStrictEqual } from "node:util";
import { emptyIsolated, emptyRuntime } from "../lib/runtime-model";
import { trialOrRun, syncTodosAfterAction, type RuntimeBundle, type RunRequest } from "../lib/monitoring-runtime";
import { isolatedDataFingerprint, sourceBatchIdFor } from "../lib/monitor-run";
import { extractCatalog, copyExecutableRule, migrateConfigUsers, validateRule, type CatalogRule } from "../lib/config-catalog";
import { config, riskVisible, canCaseAction, isIndependentReviewer } from "../lib/config";
import { applyCaseAction, type ActionInput } from "../lib/case-workflow";
import { seed } from "../lib/seed";
import { riskAtAsOf } from "../lib/risks";
import { validHitRecords, hitOrgMetric, pendingInvestigationCases, type OverviewScope } from "../lib/overview";
import type { DomainId } from "../lib/types";

let passed = 0, failed = 0;
function check(test: string, actual: unknown, expected: unknown) {
  const ok = isDeepStrictEqual(actual, expected);
  if (ok) passed++; else failed++;
  console.log(ok ? "通过" : "失败", test, "实际", JSON.stringify(actual), "预期", JSON.stringify(expected));
}
const catalog = extractCatalog();
const users = migrateConfigUsers(config.users);
const person = (id: string) => users.find(u => u.id === id)!;
const reg = "USER-HQ-REG", reviewer = "USER-HQ-REVIEW", unit = "USER-UNIT-A", iso = "ORG-TEST";
const original = (id: string) => catalog.rules.find(r => r.id === id)!;
// 新规则构造已发布的 V1 输入。此处不模拟点击发布，也不代替页面发布验收。
function copy(id: string): CatalogRule {
  const r = copyExecutableRule(original(id), catalog.rules, catalog.subscenarios);
  const v = {version: "V1", at: "2026-06-01", effective_date: "2026-06-01", operator: reg, scope: iso, parameters: {...r.draft_parameters}};
  return {...r, enabled: true, status: "published", published: v, versions: [v], version_id: v.version};
}
function init(date = "2026-06-30", seeded = false): RuntimeBundle {
  return {
    runtime: {...emptyRuntime(date), isolated: emptyIsolated()},
    risks: seeded ? structuredClone(seed.risk_cases) : [],
    actions: seeded ? structuredClone(seed.case_actions) : [],
  };
}
function run(b: RuntimeBundle, rule: CatalogRule, orgId = iso) {
  const v = rule.published!;
  const batchInput = {
    ruleId: rule.id, ruleVersion: v.version, orgId,
    periodStart: "2026-01-01", periodEnd: "2026-06-30",
    dataFingerprint: isolatedDataFingerprint(b.runtime.isolated, rule.id, rule.executable_template),
    businessDate: b.runtime.businessDate,
  };
  const req: RunRequest = {
    ruleId: rule.id, ruleName: rule.name, ruleVersion: v.version, params: v.parameters,
    template: rule.executable_template, kind: "formal", published: rule.status === "published", enabled: rule.enabled,
    actor: person(reg), users, orgId, periodStart: batchInput.periodStart, periodEnd: batchInput.periodEnd,
    sourceBatchId: sourceBatchIdFor(batchInput), scenarioId: rule.primary_subscenario_id,
    domain: catalog.subscenarios.find(s => s.id === rule.primary_subscenario_id)!.domain as DomainId,
  };
  return trialOrRun(b, req);
}
function scope(b: RuntimeBundle, asOf: string, start = "2026-01-01", end = "2026-06-30"): OverviewScope {
  const ctx = {periodStart: start, periodEnd: end, asOf, risks: b.risks, allowedObjectIds: null};
  return {...ctx, actions: b.actions, ctx, orgIds: new Set([iso]), authorizedOrgIds: new Set([iso])};
}
function step(b: RuntimeBundle, riskId: string, date: string, kind: ActionInput["kind"], who: string, fields: Partial<ActionInput> = {}) {
  const u = person(who);
  const result = applyCaseAction(b.risks, b.actions, {riskId, kind, actor: u.name, actorUserId: who, note: kind, ...fields}, date);
  const risk = result.risks.find(r => r.id === riskId)!;
  return {...result, runtime: syncTodosAfterAction({...b.runtime, businessDate: date}, risk, users, date, kind)};
}

// 01. R07 的两步前置条件。页面还须验证候选下拉和材料采用后的真正关闭。
{
  const b = init("2026-06-30", true);
  const claimed = step(b, "R07", "2026-06-30", "claim", reg);
  const rectify = (id: string) => step(claimed, "R07", "2026-06-30", "confirm_rectification", reg,
    {assigneeUserId: id, responsible: person(id).name, measure: "核对付款审批", dueDate: "2026-07-05"});
  const bad = rectify("USER-A1");
  const r = bad.risks.find(x => x.id === "R07")!;
  const orphans = bad.runtime.todos.filter(t => t.status === "open" && t.riskId === r.id && t.node === "rectification" &&
    !users.some(u => (t.assigneeUserId ? t.assigneeUserId === u.id : t.candidateUserIds.includes(u.id)) &&
      riskVisible(u, r) && canCaseAction(u, "submit_rectification")));
  check("01a R07 不应把整改待办交给无人能办理的接收范围", orphans.length, 0);
  const good = rectify(unit);
  const visible = good.risks.find(x => x.id === "R07")!;
  check("01b 合法整改人可见并能采用整改材料", riskVisible(person(unit), visible) && canCaseAction(person(unit), "adopt_rectification"), true);
  // 直接构造已提交状态，用于检查 UI 采用复核材料的必要条件，不宣称已通过浏览器材料校验。
  const submitted = step(good, "R07", "2026-06-30", "submit_rectification", unit);
  const reviewRisk = submitted.risks.find(x => x.id === "R07")!;
  check("01c 进入待复核", reviewRisk.status, "pending_verification");
  const eligible = users.filter(u => riskVisible(u, reviewRisk) && isIndependentReviewer(u) &&
    u.id !== reviewRisk.last_handler_user_id && canCaseAction(u, "adopt_verification") && canCaseAction(u, "pass_verification"));
  check("01d 有独立复核人能采用必要材料并复核", eligible.length > 0, true);
}

// 02. 复制的规则必须保留原模板的数值判断、批次和风险识别。
{
  const r = copy("PTY-R01");
  const save = (b: RuntimeBundle, pct: number) => {
    b.runtime.isolated!.holdings = ["批准","工商","台账"].map((source_type, i) => ({
      id: "H"+i, source_type, investor_id: "LE-TEST", investee_id: "JV-TEST", owner_org_id: iso,
      effective_date: "2026-01-01", snapshot_date: "2026-06-30", pct: i === 2 ? pct : 60,
    }));
    return run(b,r);
  };
  const first = save(init(), 60.01);
  check("02a 复制产权规则，差异等于容差时未命中", first.batch.facts[0]?.outcome, "clear");
  const next = save(first.bundle, 60.02);
  check("02b 台账比例改为 60.02% 后形成新批次并新增一件事项", [next.bundle.runtime.batches.length, next.bundle.risks.length], [2,1]);
  const events = init();
  const data = events.runtime.isolated!;
  data.projectRoutes = [{id: "P1", name: "测试境外项目", owner_org_id: iso, route_ids: ["ROUTE-R1"]}];
  data.events = [1,2].map(n => ({id: "E"+n, title: "事件"+n, event_date: "2026-06-30", valid_from: "2026-06-30", valid_to: null, route_ids: ["ROUTE-R1"], status: "持续关注"}));
  data.exposures = [1,2].map(n => ({id: "X"+n, project_id: "P1", event_id: "E"+n, route_id: "ROUTE-R1", status: "open", ended: false}));
  check("02c 原国际化规则区分两个独立事件", run(events, original("INT-R01")).batch.createdRiskIds.length, 2);
  const copied = run(events, copy("INT-R01"));
  check("02d 复制国际化规则后两组独立事件及敞口仍形成两件事项", [copied.bundle.runtime.hitLogs.length, copied.batch.createdRiskIds.length], [2,2]);
}

// 03. 使用原始事项副本，防止把向已有事项追加依据误报成新增事项。
{
  for (const id of ["PTY-R01","INT-R01"]) {
    const out = run(init("2026-06-30", true), original(id), "ORG-B");
    const otherOrgs = [...new Set(out.batch.facts.map(f => f.orgId).filter(x => x !== "ORG-B"))].sort();
    check("03 "+id+" 选择单位 B 仅本级，其他组织不参与评估", otherOrgs, []);
    if (id === "PTY-R01") check("03 不向 A1 已有 R08 追加命中", out.bundle.runtime.hitLogs.filter(h => h.riskId === "R08").length, 0);
  }
}

// 04. 复制投资规则，从首次命中、重复提交、升级到跨期回看。
{
  const r = copy("FA-R20-01");
  const fa = (b: RuntimeBundle, date: string, eac: number) => {
    const detached = structuredClone(b);
    detached.runtime.businessDate = date;
    detached.runtime.isolated!.projects = [{id: "TEST-P", name: "隔离投资项目", owner_org_id: iso, eac, effective_approved_budget: 10000, eac_complete: true, budget_version_valid: true}];
    return run(detached, r).bundle;
  };
  const first = fa(init("2026-06-20"),"2026-06-20",9600);
  const id = first.risks[0].id;
  check("04a 首批 96% 为关注", first.risks[0].severity,"yellow");
  check("04b 同一源批次重交仅一条命中", run(first,r).bundle.runtime.hitLogs.length, 1);
  const now = scope(first,"2026-06-20");
  check("04c 隔离组织有一件待核查", pendingInvestigationCases(now).length, 1);
  check("04d 隔离组织已有正式命中，命中单位数为 1", hitOrgMetric(now).display, "1");
  check("04e 复制投资规则的命中不进入其他三个领域", (["CASH","RIGHTS","INTL"] as DomainId[]).map(d => validHitRecords(now,d).length), [0,0,0]);
  const second = fa(first,"2026-06-24",10200);
  check("04f 升级保留同一事项和两次命中", [second.risks.length,second.risks[0].severity,second.runtime.hitLogs.length],[1,"red",2]);
  const old = riskAtAsOf(second.risks[0],"2026-06-20",second.actions, second.runtime.hitLogs);
  check("04g 回看 20 日保留当时等级及最近命中日", [old?.severity, old?.last_seen_at],["yellow","2026-06-20"]);
  const third = fa(second,"2026-06-28",9600);
  check("04h 后续新数据回到 9600，三次命中都应可追溯", third.runtime.hitLogs.length,3);
  const claimed = step(first,id,"2026-06-20","claim",reg);
  const excluded = step(claimed,id,"2026-06-25","exclude",reg);
  check("04i 25 日排除，回看 20 日仍有一次有效命中", validHitRecords(scope(excluded,"2026-06-20")).length,1);
  check("04j 排除生效后不计有效命中", validHitRecords(scope(excluded,"2026-06-25")).length,0);
  check("04k 7 月无执行，不应将 6 月命中算作 7 月命中", validHitRecords(scope(claimed,"2026-07-31","2026-07-01","2026-07-31")).length,0);
  const plan = step(claimed,id,"2026-06-25","confirm_rectification",reg,{measure:"压降投资",assigneeUserId:"USER-A1",dueDate:"2026-07-15"});
  const submitted = step(plan,id,"2026-06-28","submit_rectification","USER-A1",{note:"整改提交说明"});
  const closed = step(submitted,id,"2026-06-30","pass_verification",reviewer);
  const snap = riskAtAsOf(closed.risks[0],"2026-06-20",closed.actions);
  check("04l 回看 20 日恢复核查中",snap?.status,"investigating");
  check("04m 回看 20 日不提前出现整改计划、说明与后续期限",
    [Boolean(snap?.rectification_plan), Boolean(snap?.rectification_completion_note),snap?.current_task_due_date],
    [false,false,claimed.risks[0].current_task_due_date]);
  const invalid = {...r, draft_parameters: {...r.draft_parameters, attention_eac_ratio_gte: 1.1, red_eac_ratio_gt: 1}};
  check("04n 发布校验拒绝关注下限高于高风险线",Object.keys(validateRule(invalid,catalog.subscenarios,catalog.rules,false)).length > 0,true);
}
console.log("独立业务回归合计", passed + failed, "通过", passed, "未通过", failed);
if (failed) process.exitCode = 1;

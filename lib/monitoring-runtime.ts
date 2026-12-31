import { seed } from "./seed";
import { nextSequence } from "./risks";
import {
  evaluateDuplicatePayments,
  evaluateEventExposure,
  evaluateFaProjects,
  evaluateHoldings,
  mergeParams,
  summarizeFacts,
  templateOfRule,
  type EngineParams,
  type EvalFact,
  type RuleTemplateId,
} from "./rule-engine";
import {
  emptyIsolated,
  type AlertRecord,
  type IsolatedDataset,
  type MessageRecord,
  type RunBatch,
  type RuntimeState,
  type TodoRecord,
} from "./runtime-model";
import { config, riskVisible } from "./config";
import { descendantOrgIds } from "./org";
import { templateForRule } from "./monitor-run";
import type { CaseAction, DomainId, RiskCase, RuleEvaluation, Severity } from "./types";

export interface RuntimeActor {
  id: string;
  name: string;
}

export interface RunRequest {
  ruleId: string;
  ruleName: string;
  template?: string | null;
  params: EngineParams;
  ruleVersion: string;
  published: boolean;
  enabled: boolean;
  kind: "trial" | "formal";
  trigger?: RunBatch["trigger"];
  actor: RuntimeActor;
  orgId: string;
  includeChildren?: boolean;
  ruleScopeOrgId?: string;
  periodStart: string;
  periodEnd: string;
  sourceBatchId: string;
  scenarioId: string;
  domain: DomainId;
  users: { id: string; name: string; role_ids: string[]; org_id: string; status: string }[];
}

export interface RuntimeBundle {
  runtime: RuntimeState;
  risks: RiskCase[];
  actions: CaseAction[];
}

const DOMAIN_OF_TEMPLATE: Record<RuleTemplateId, DomainId> = {
  eac_ratio: "FA",
  duplicate_payment: "CASH",
  holding_consistency: "RIGHTS",
  event_route_exposure: "INTL",
};

function cloneRuntime(runtime: RuntimeState): RuntimeState {
  return JSON.parse(JSON.stringify(runtime)) as RuntimeState;
}

function includeChildrenOf(scopeOrg: string, includeChildren?: boolean): boolean {
  if (typeof includeChildren === "boolean") return includeChildren;
  return scopeOrg === "ORG-HQ" || scopeOrg === "all";
}

function orgAllowed(orgId: string, scopeOrg: string, isolated: IsolatedDataset | null, includeChildren?: boolean): boolean {
  const withChildren = includeChildrenOf(scopeOrg, includeChildren);
  if (orgId === "ORG-TEST" || isolated?.orgId === orgId) {
    return scopeOrg === "ORG-TEST" || ((scopeOrg === "ORG-HQ" || scopeOrg === "all") && withChildren);
  }
  if (scopeOrg === "all") return true;
  if (scopeOrg === "ORG-HQ") return withChildren || orgId === "ORG-HQ";
  if (orgId === scopeOrg) return true;
  return withChildren && descendantOrgIds(scopeOrg).includes(orgId);
}

function includeIsolated(scopeOrg: string): boolean {
  return scopeOrg === "ORG-TEST" || scopeOrg === "ORG-HQ" || scopeOrg === "all";
}

function collectFacts(req: RunRequest, runtime: RuntimeState): { facts: EvalFact[]; template: RuleTemplateId } | { error: string } {
  const template = templateForRule(req.ruleId, req.template) ?? templateOfRule(req.ruleId, typeof req.params.executable_template === "string" ? req.params.executable_template : null);
  if (!template) return { error: "当前规则没有可执行模板，不能伪造执行成功。" };
  const params = mergeParams(template, req.params);
  const isolated = runtime.isolated;
  const useIsolated = req.orgId === "ORG-TEST";
  const withIsolated = includeIsolated(req.orgId);
  const inScope = (orgId: string) =>
    orgAllowed(orgId, req.orgId, isolated, req.includeChildren) &&
    (!req.ruleScopeOrgId || req.ruleScopeOrgId === "all" || orgAllowed(orgId, req.ruleScopeOrgId, isolated, true));

  if (template === "eac_ratio") {
    const seedProjects = useIsolated
      ? []
      : seed.fixed_asset_projects
          .filter((p) => inScope(p.owner_org_id))
          .map((p) => ({
            id: p.id,
            name: p.name,
            owner_org_id: p.owner_org_id,
            effective_approved_budget: p.effective_approved_budget,
            eac: p.eac ?? null,
            eac_complete: p.eac_complete ?? (p.eac != null),
            budget_version_valid: p.effective_approved_budget != null,
          }));
    const extra = withIsolated ? (isolated?.projects ?? []).filter((p) => inScope(p.owner_org_id)) : [];
    return { template, facts: evaluateFaProjects([...seedProjects, ...extra], params) };
  }

  if (template === "duplicate_payment") {
    const seedPays = useIsolated
      ? []
      : seed.cash_transactions
          .filter((t) => t.direction === "outflow")
          .map((t) => {
            const account = seed.accounts.find((a) => a.id === t.account_id);
            const contract = seed.contracts.find((c) => c.id === t.contract_id);
            return {
              id: t.id,
              voucher_id: t.id,
              payer_org_id: account?.owner_org_id ?? "ORG-HQ",
              counterparty_id: contract?.counterparty_id ?? t.contract_id ?? "",
              amount_wan_cny: t.amount_wan_cny,
              currency: "CNY",
              contract_id: t.contract_id ?? null,
              obligation_id: t.obligation_id ?? t.contract_id ?? null,
              date: t.date,
              direction: t.direction,
            };
          })
          .filter((p) => inScope(p.payer_org_id));
    const extra = withIsolated ? (isolated?.payments ?? []).filter((p) => inScope(p.payer_org_id)) : [];
    return { template, facts: evaluateDuplicatePayments([...seedPays, ...extra], params) };
  }

  if (template === "holding_consistency") {
    const seedRows = useIsolated
      ? []
      : seed.ownership_snapshots.map((row) => {
          const matter = seed.property_matters.find((m) => m.investee_id === row.investee_id);
          return {
            ...row,
            owner_org_id: matter?.owner_org_id ?? "ORG-A1",
          };
        })
        .filter((row) => inScope(row.owner_org_id));
    const extra = withIsolated ? (isolated?.holdings ?? []).filter((row) => inScope(row.owner_org_id)) : [];
    return { template, facts: evaluateHoldings([...seedRows, ...extra], params) };
  }

  const seedEvents = useIsolated
    ? []
    : seed.international_events
        .filter((e) => e.data_nature !== "real_event")
        .map((e) => ({
          id: e.id,
          title: e.title,
          event_date: e.event_date,
          valid_from: e.event_date,
          valid_to: null,
          route_ids: e.route_ids ?? [],
          status: e.status,
        }));
  const seedProjects = useIsolated
    ? []
    : seed.engineering_projects
        .filter((p) => p.country !== "中国" && inScope(p.owner_org_id))
        .map((p) => ({ id: p.id, name: p.name, owner_org_id: p.owner_org_id, route_ids: p.route_ids }));
  const seedExp = useIsolated
    ? []
    : seed.exposures.map((e) => ({
        id: e.id,
        project_id: e.project_id,
        event_id: e.event_id,
        route_id: e.route_id ?? null,
        status: "open",
        ended: false,
      }));
  return {
    template,
    facts: evaluateEventExposure(
      [...seedEvents, ...(withIsolated ? isolated?.events ?? [] : [])],
      [...seedProjects, ...(withIsolated ? (isolated?.projectRoutes ?? []).filter((p) => inScope(p.owner_org_id)) : [])],
      [...seedExp, ...(withIsolated ? isolated?.exposures ?? [] : [])].filter((e) => {
        const project = [...seedProjects, ...(isolated?.projectRoutes ?? [])].find((p) => p.id === e.project_id);
        return project ? inScope(project.owner_org_id) : false;
      }),
      params,
      runtime.businessDate,
    ).filter((f) => inScope(f.orgId)),
  };
}

function nextId(prefix: string, existing: string[]): string {
  let n = existing.length + 1;
  let id = `${prefix}-${String(n).padStart(3, "0")}`;
  const set = new Set(existing);
  while (set.has(id)) {
    n += 1;
    id = `${prefix}-${String(n).padStart(3, "0")}`;
  }
  return id;
}

function userCanSee(userId: string, risk: Pick<RiskCase, "owner_org_id" | "primary_object_id" | "domains" | "rule_id" | "scenario_ids">): boolean {
  const user = config.users.find((u) => u.id === userId);
  return riskVisible(user, risk);
}

function receivers(users: RunRequest["users"], orgId: string, risk?: Pick<RiskCase, "owner_org_id" | "primary_object_id" | "domains" | "rule_id" | "scenario_ids">): string[] {
  const enabled = users.filter((u) => u.status === "enabled");
  const hq = enabled.filter((u) => u.role_ids.includes("ROLE-HQ-SUPERVISE") && u.id !== "USER-HQ-REVIEW").map((u) => u.id);
  const unit = enabled.filter((u) => u.role_ids.includes("ROLE-UNIT") && (orgId === "ORG-TEST" ? u.id === "USER-A1" : u.org_id === orgId || orgId.startsWith(u.org_id))).map((u) => u.id);
  const ids = [...new Set([...hq, ...unit])].filter((id) => !risk || userCanSee(id, risk));
  return ids.length ? ids : enabled.filter((u) => u.role_ids.includes("ROLE-HQ-SUPERVISE") && u.id !== "USER-HQ-REVIEW" && (!risk || userCanSee(u.id, risk))).map((u) => u.id);
}

function pushMessage(
  runtime: RuntimeState,
  userIds: string[],
  riskId: string | null,
  type: string,
  title: string,
  body: string,
  cycleKey: string,
  businessDate: string,
) {
  for (const userId of userIds) {
    const key = `${cycleKey}|${userId}`;
    if (runtime.messages.some((m) => m.cycleKey === key)) continue;
    const msg: MessageRecord = {
      id: nextId("MSG", runtime.messages.map((m) => m.id)),
      userId,
      riskId,
      type,
      title,
      body,
      read: false,
      createdAt: businessDate,
      cycleKey: key,
    };
    runtime.messages.push(msg);
  }
}

function openTodo(runtime: RuntimeState, risk: RiskCase, node: TodoRecord["node"], candidates: string[], due: string | null, businessDate: string) {
  runtime.todos
    .filter((t) => t.riskId === risk.id && t.status === "open" && t.node !== node)
    .forEach((t) => {
      t.status = "cancelled";
    });
  const existing = runtime.todos.find((t) => t.riskId === risk.id && t.status === "open" && t.node === node);
  if (existing) {
    existing.candidateUserIds = candidates;
    existing.assigneeUserId = risk.assignee_user_id ?? null;
    existing.dueDate = due;
    return existing;
  }
  const todo: TodoRecord = {
    id: nextId("TODO", runtime.todos.map((t) => t.id)),
    riskId: risk.id,
    node,
    candidateUserIds: candidates,
    assigneeUserId: risk.assignee_user_id ?? null,
    dueDate: due,
    status: "open",
    createdAt: businessDate,
  };
  runtime.todos.push(todo);
  return todo;
}

function sameOpenRisk(risks: RiskCase[], ruleId: string, fact: EvalFact, template?: string | null): RiskCase | undefined {
  const kind = templateForRule(ruleId, template);
  return risks.find((r) => {
    if (r.rule_id !== ruleId) return false;
    if (["closed", "excluded"].includes(r.status)) return false;
    if (r.hit_fingerprint && r.hit_fingerprint === fact.fingerprint) return true;
    if (kind === "event_route_exposure") return false;
    if (r.primary_object_id === fact.objectId) return true;
    return false;
  });
}

function excludedSameEvidence(risks: RiskCase[], ruleId: string, fact: EvalFact): RiskCase | undefined {
  return risks.find((r) => r.rule_id === ruleId && r.status === "excluded" && r.hit_fingerprint === fact.fingerprint);
}

function previousExcluded(risks: RiskCase[], ruleId: string, fact: EvalFact): RiskCase | undefined {
  return risks.find((r) => r.rule_id === ruleId && (r.status === "excluded" || r.status === "closed") && r.primary_object_id === fact.objectId);
}

export function trialOrRun(bundle: RuntimeBundle, req: RunRequest): { bundle: RuntimeBundle; batch: RunBatch; error?: string } {
  const runtime = cloneRuntime(bundle.runtime);
  const risks = bundle.risks.map((r) => ({ ...r }));
  const actions = bundle.actions.map((a) => ({ ...a }));

  if (req.kind === "formal" && (!req.published || !req.enabled)) {
    return {
      bundle,
      batch: failBatch(req, runtime, "规则未发布或已停用，正式运行未执行。"),
      error: "规则未发布或已停用，正式运行未执行。",
    };
  }

  const collected = collectFacts(req, runtime);
  if ("error" in collected) {
    return { bundle, batch: failBatch(req, runtime, collected.error), error: collected.error };
  }

  const batchKey = `${req.kind}|${req.sourceBatchId}|${req.ruleId}|${req.ruleVersion}|${req.orgId}|${req.includeChildren ? "desc" : "self"}`;
  if (req.kind === "formal" && runtime.submittedBatchKeys.includes(batchKey)) {
    const prev = [...runtime.batches].reverse().find((b) => b.kind === "formal" && b.sourceBatchId === req.sourceBatchId && b.ruleId === req.ruleId);
    return {
      bundle,
      batch: prev ?? failBatch(req, runtime, "同一执行批次重复提交，未重复生成结果。"),
      error: "同一执行批次重复提交，未重复生成结果、预警、事项、待办或通知。",
    };
  }

  const batch: RunBatch = {
    id: nextId(req.kind === "trial" ? "TRIAL" : "RUN", runtime.batches.map((b) => b.id)),
    kind: req.kind,
    trigger: req.trigger ?? "manual",
    actor: req.actor.name,
    businessDate: runtime.businessDate,
    sourceBatchId: req.sourceBatchId,
    ruleId: req.ruleId,
    ruleVersion: req.ruleVersion,
    orgId: req.orgId,
    periodStart: req.periodStart,
    periodEnd: req.periodEnd,
    template: collected.template,
    params: Object.fromEntries(Object.entries(mergeParams(collected.template, req.params)).filter(([, v]) => typeof v === "number" || typeof v === "string")) as Record<string, string | number>,
    facts: collected.facts,
    createdRiskIds: [],
    appendedRiskIds: [],
    status: "completed",
    recorded_at: new Date().toISOString(),
  };

  for (const fact of collected.facts) {
    const evaluation: RuleEvaluation = {
      id: `${batch.id}-${fact.objectId}`,
      rule_id: req.ruleId,
      subject_object_id: fact.objectId,
      evaluated_at: runtime.businessDate,
      period_start: req.periodStart,
      period_end: req.periodEnd,
      window_start: req.periodStart,
      window_end: req.periodEnd,
      result: fact.outcome === "hit" || fact.outcome === "clear" ? fact.outcome : fact.outcome,
      rule_version: req.ruleVersion,
      inputs: fact.inputs,
      formula: fact.formula,
      risk_ids: [],
      evidence_ids: [],
      data_nature: "runtime",
      effective_result: fact.outcome === "hit" ? "hit" : "clear",
      hit_validity: fact.outcome,
      generic_formula: fact.formula,
      formula_role: req.kind,
      input_snapshot_note: fact.reason,
      input_bindings: [],
    };

    if (req.kind === "trial") {
      runtime.evaluations.push(evaluation);
      continue;
    }

    runtime.evaluations.push(evaluation);
    if (fact.outcome !== "hit") continue;

    const excluded = excludedSameEvidence(risks, req.ruleId, fact);
    if (excluded) {
      batch.appendedRiskIds.push(excluded.id);
      continue;
    }

    const open = sameOpenRisk(risks, req.ruleId, fact, collected.template);
    if (open) {
      const upgraded = open.severity === "yellow" && fact.severity === "red";
      open.last_seen_at = runtime.businessDate;
      open.severity = (fact.severity ?? open.severity) as Severity;
      open.hit_fingerprint = fact.fingerprint;
      open.rule_version = req.ruleVersion;
      runtime.hitLogs.push({
        id: nextId("HIT", runtime.hitLogs.map((h) => h.id)),
        riskId: open.id,
        batchId: batch.id,
        ruleId: req.ruleId,
        ruleVersion: req.ruleVersion,
        severity: open.severity,
        reason: fact.reason,
        fingerprint: fact.fingerprint,
        businessDate: runtime.businessDate,
        inputs: fact.inputs,
      });
      const alert = runtime.alerts.find((a) => a.riskId === open.id);
      if (alert) {
        alert.lastTriggeredAt = runtime.businessDate;
        alert.severity = open.severity;
        alert.reason = fact.reason;
        alert.batchIds.push(batch.id);
        alert.ruleVersion = req.ruleVersion;
      }
      evaluation.risk_ids = [open.id];
      batch.appendedRiskIds.push(open.id);
      if (upgraded) {
        pushMessage(
          runtime,
          receivers(req.users, open.owner_org_id, open),
          open.id,
          "upgrade",
          `${open.id} 风险升级为高风险`,
          `${fact.objectName}：${fact.reason} 下一步：继续核查或处置。期限 ${open.current_task_due_date ?? "待确认"}。`,
          `upgrade|${open.id}|${batch.id}`,
          runtime.businessDate,
        );
      }
      continue;
    }

    const closedPrev = previousExcluded(risks, req.ruleId, fact);
    const riskId = nextId("R-RUN", risks.map((r) => r.id));
    const due = addDaysSafe(runtime.businessDate, runtime.reminderPolicy.investigationDays);
    const risk: RiskCase = {
      id: riskId,
      title: `${req.ruleName}：${fact.objectName}`,
      primary_domain: DOMAIN_OF_TEMPLATE[collected.template],
      domains: [DOMAIN_OF_TEMPLATE[collected.template]],
      primary_object_id: fact.objectId,
      owner_org_id: fact.orgId === "ORG-TEST" ? "ORG-TEST" : fact.orgId,
      severity: (fact.severity ?? "yellow") as Severity,
      status: "pending_review",
      current_task_due_date: due,
      first_seen_at: runtime.businessDate,
      last_seen_at: runtime.businessDate,
      rule_id: req.ruleId,
      scenario_ids: [req.scenarioId],
      evidence_ids: [],
      data_nature: "runtime",
      responsible_role: "监管核查人员",
      assignee_display_name: null,
      current_task_type: "investigation",
      source_kind: "auto",
      hit_fingerprint: fact.fingerprint,
      rule_version: req.ruleVersion,
      previous_risk_id: closedPrev?.id ?? null,
    };
    risks.push(risk);
    actions.push({
      id: `ACT-${riskId}-CREATE`,
      risk_id: riskId,
      action: "create",
      date: runtime.businessDate,
      actor: "系统监测任务",
      from_status: undefined,
      to_status: "pending_review",
      note: `正式运行形成预警：${fact.reason}`,
      evidence_ids: [],
      effective_date: runtime.businessDate,
      sequence: nextSequence(actions),
      recorded_at: new Date().toISOString(),
      recorded_at_nature: "本地操作实际时间，不替代业务生效日期",
      local: true,
    });
    const alert: AlertRecord = {
      id: nextId("ALT", runtime.alerts.map((a) => a.id)),
      riskId,
      ruleId: req.ruleId,
      ruleVersion: req.ruleVersion,
      objectId: fact.objectId,
      objectName: fact.objectName,
      orgId: risk.owner_org_id,
      severity: risk.severity,
      reason: fact.reason,
      firstTriggeredAt: runtime.businessDate,
      lastTriggeredAt: runtime.businessDate,
      fingerprint: fact.fingerprint,
      batchIds: [batch.id],
      status: "open",
    };
    runtime.alerts.push(alert);
    risk.alert_id = alert.id;
    runtime.hitLogs.push({
      id: nextId("HIT", runtime.hitLogs.map((h) => h.id)),
      riskId,
      batchId: batch.id,
      ruleId: req.ruleId,
      ruleVersion: req.ruleVersion,
      severity: risk.severity,
      reason: fact.reason,
      fingerprint: fact.fingerprint,
      businessDate: runtime.businessDate,
      inputs: fact.inputs,
    });
    const candidateIds = receivers(req.users, risk.owner_org_id, risk);
    if (!candidateIds.length) {
      openTodo(runtime, risk, "assign", req.users.filter((u) => u.role_ids.includes("ROLE-HQ-SUPERVISE")).map((u) => u.id), due, runtime.businessDate);
      pushMessage(
        runtime,
        req.users.filter((u) => u.role_ids.includes("ROLE-HQ-SUPERVISE")).map((u) => u.id),
        riskId,
        "unassigned",
        `${riskId} 待分派`,
        `${fact.objectName} 已形成预警，但未匹配到接收人，已进入待分派清单。`,
        `unassigned|${riskId}`,
        runtime.businessDate,
      );
    } else {
      openTodo(runtime, risk, "investigation", candidateIds, due, runtime.businessDate);
      pushMessage(
        runtime,
        candidateIds,
        riskId,
        "new_alert",
        `${riskId} 新增预警`,
        `${fact.objectName}：${fact.reason} 下一步：认领核查。期限 ${due}。`,
        `new|${riskId}`,
        runtime.businessDate,
      );
    }
    evaluation.risk_ids = [riskId];
    batch.createdRiskIds.push(riskId);
  }

  runtime.batches.push(batch);
  if (req.kind === "formal") runtime.submittedBatchKeys.push(batchKey);
  return { bundle: { runtime, risks, actions }, batch };
}

function failBatch(req: RunRequest, runtime: RuntimeState, reason: string): RunBatch {
  return {
    id: nextId("RUN-FAIL", runtime.batches.map((b) => b.id)),
    kind: req.kind,
    trigger: req.trigger ?? "manual",
    actor: req.actor.name,
    businessDate: runtime.businessDate,
    sourceBatchId: req.sourceBatchId,
    ruleId: req.ruleId,
    ruleVersion: req.ruleVersion,
    orgId: req.orgId,
    periodStart: req.periodStart,
    periodEnd: req.periodEnd,
    template: templateOfRule(req.ruleId, req.template) ?? "eac_ratio",
    params: {},
    facts: [],
    createdRiskIds: [],
    appendedRiskIds: [],
    status: "failed",
    failureReason: reason,
    recorded_at: new Date().toISOString(),
  };
}

function addDaysSafe(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function syncTodosAfterAction(
  runtime: RuntimeState,
  risk: RiskCase,
  users: RunRequest["users"],
  businessDate: string,
  event: string,
): RuntimeState {
  const next = cloneRuntime(runtime);
  const candidates = receivers(users, risk.owner_org_id, risk);
  if (risk.status === "pending_review" || risk.status === "investigating") {
    openTodo(next, risk, "investigation", risk.assignee_user_id ? [risk.assignee_user_id] : candidates, risk.current_task_due_date, businessDate);
  } else if (risk.status === "tracking") {
    openTodo(next, risk, "tracking", risk.assignee_user_id ? [risk.assignee_user_id] : candidates, risk.tracking_next_date ?? risk.current_task_due_date, businessDate);
  } else if (risk.status === "rectifying") {
    const rectifier = risk.assignee_user_id ?? risk.rectification_plan?.responsible_user_id ?? "USER-A1";
    openTodo(next, { ...risk, assignee_user_id: rectifier }, "rectification", [rectifier], risk.rectification_plan?.due_date ?? risk.current_task_due_date, businessDate);
  } else if (risk.status === "pending_verification") {
    openTodo(next, { ...risk, assignee_user_id: "USER-HQ-REVIEW" }, "verification", ["USER-HQ-REVIEW"], risk.rectification_plan?.due_date ?? risk.current_task_due_date, businessDate);
  } else {
    next.todos.filter((t) => t.riskId === risk.id && t.status === "open").forEach((t) => {
      t.status = "done";
    });
    const alert = next.alerts.find((a) => a.riskId === risk.id);
    if (alert) alert.status = risk.status === "excluded" ? "closed" : "closed";
  }

  const notifyIds = (
    risk.status === "pending_verification"
      ? ["USER-HQ-REVIEW"]
      : risk.status === "rectifying"
        ? [risk.assignee_user_id ?? risk.rectification_plan?.responsible_user_id ?? "USER-A1"]
        : risk.assignee_user_id
          ? [risk.assignee_user_id]
          : candidates
  ).filter((id) => userCanSee(id, risk));
  const round = next.todos.filter((t) => t.riskId === risk.id && t.node === (risk.status === "pending_verification" ? "verification" : risk.status === "rectifying" ? "rectification" : "investigation")).length;
  pushMessage(
    next,
    notifyIds,
    risk.id,
    event,
    `${risk.id} ${event}`,
    `${risk.title} 当前状态已更新。下一步按当前节点办理。`,
    `${event}|${risk.id}|${risk.status}|r${round}`,
    businessDate,
  );
  return next;
}

export function checkDueReminders(runtime: RuntimeState, risks: RiskCase[], users: RunRequest["users"]): RuntimeState {
  const next = cloneRuntime(runtime);
  const today = next.businessDate;
  const upcoming = next.reminderPolicy.upcomingDays;
  for (const risk of risks) {
    if (["closed", "excluded"].includes(risk.status)) continue;
    const due = risk.status === "rectifying" || risk.status === "pending_verification"
      ? risk.rectification_plan?.due_date ?? risk.current_task_due_date
      : risk.status === "tracking"
        ? risk.tracking_next_date ?? risk.current_task_due_date
        : risk.current_task_due_date;
    if (!due) continue;
    const openTodo = next.todos.find((t) => t.riskId === risk.id && t.status === "open");
    const ids = (openTodo?.assigneeUserId ? [openTodo.assigneeUserId] : openTodo?.candidateUserIds ?? receivers(users, risk.owner_org_id, risk)).filter((id) => userCanSee(id, risk));
    if (due === today) {
      pushMessage(next, ids, risk.id, "due", `${risk.id} 今日到期`, `${risk.title} 当前节点今日到期，请办理。`, `due|${risk.id}|${due}|${risk.status}`, today);
    } else if (due < today) {
      pushMessage(next, ids, risk.id, "overdue", `${risk.id} 已逾期`, `${risk.title} 当前节点已超过期限 ${due}。`, `overdue|${risk.id}|${due}|${risk.status}|${today.slice(0, 7)}`, today);
    } else {
      const diff = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
      if (diff <= upcoming) {
        pushMessage(next, ids, risk.id, "upcoming", `${risk.id} 临期`, `${risk.title} 将于 ${due} 到期。`, `upcoming|${risk.id}|${due}|${risk.status}`, today);
      }
    }
  }
  return next;
}

export function ensureIsolated(runtime: RuntimeState): RuntimeState {
  if (runtime.isolated) return runtime;
  return { ...runtime, isolated: emptyIsolated() };
}

export function seedBaselineTodos(runtime: RuntimeState, risks: RiskCase[], users: RunRequest["users"]): RuntimeState {
  if (runtime.todos.length) return runtime;
  const next = cloneRuntime(runtime);
  for (const risk of risks) {
    if (["closed", "excluded"].includes(risk.status)) continue;
    const candidates = receivers(users, risk.owner_org_id, risk);
    if (risk.status === "rectifying") {
      const rectifiers = users.filter((u) => u.status === "enabled" && (u.role_ids.includes("ROLE-UNIT") || u.id === "USER-A1")).map((u) => u.id);
      openTodo(next, risk, "rectification", rectifiers.length ? rectifiers : candidates, risk.rectification_plan?.due_date ?? risk.current_task_due_date, runtime.businessDate);
    } else if (risk.status === "pending_verification") {
      openTodo(next, risk, "verification", users.filter((u) => u.id === "USER-HQ-REVIEW").map((u) => u.id), risk.rectification_plan?.due_date ?? risk.current_task_due_date, runtime.businessDate);
    } else if (risk.status === "tracking") {
      openTodo(next, risk, "tracking", risk.assignee_user_id ? [risk.assignee_user_id] : candidates, risk.tracking_next_date ?? risk.current_task_due_date, runtime.businessDate);
    } else if (risk.status === "pending_review" || risk.status === "investigating") {
      openTodo(next, risk, "investigation", risk.assignee_user_id ? [risk.assignee_user_id] : candidates, risk.current_task_due_date, runtime.businessDate);
    }
  }
  return next;
}

export { summarizeFacts };

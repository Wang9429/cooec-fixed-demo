/**
 * 可执行监测规则。试算与正式运行共用本模块，参数来自已发布或草稿版本。
 * 展示四舍五入不参与分级；缺失、零值、不完整预测不得判为正常。
 */

export type RuleTemplateId =
  | "eac_ratio"
  | "duplicate_payment"
  | "holding_consistency"
  | "event_route_exposure";

export type EvalOutcome = "hit" | "clear" | "insufficient" | "not_applicable" | "failed";
export type HitSeverity = "red" | "yellow";

export interface EngineParams {
  attention_eac_ratio_gte?: number;
  red_eac_ratio_gt?: number;
  comparison_tolerance_pp?: number;
  amount_tolerance_wan?: number;
  require_same_effective_date?: number | boolean | string;
  event_window_days?: number;
  [key: string]: string | number | boolean | undefined;
}

export interface EvalFact {
  objectId: string;
  objectName: string;
  orgId: string;
  outcome: EvalOutcome;
  severity: HitSeverity | null;
  reason: string;
  formula: string;
  inputs: Record<string, unknown>;
  fingerprint: string;
  missing: string[];
  relatedObjectIds: string[];
}

export interface FaProjectFact {
  id: string;
  name: string;
  owner_org_id: string;
  effective_approved_budget?: number | null;
  eac?: number | null;
  eac_complete?: boolean | null;
  budget_version_valid?: boolean | null;
}

export interface PaymentFact {
  id: string;
  voucher_id?: string | null;
  payer_org_id: string;
  counterparty_id?: string | null;
  amount_wan_cny?: number | null;
  currency?: string | null;
  contract_id?: string | null;
  obligation_id?: string | null;
  date?: string | null;
  direction?: string | null;
}

export interface HoldingFact {
  id: string;
  investor_id: string;
  investee_id: string;
  source_type: string;
  pct?: number | null;
  effective_date?: string | null;
  snapshot_date?: string | null;
  owner_org_id?: string | null;
}

export interface EventFact {
  id: string;
  title: string;
  event_date?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  route_ids?: string[] | null;
  status?: string | null;
}

export interface ProjectRouteFact {
  id: string;
  name: string;
  owner_org_id: string;
  route_ids?: string[] | null;
}

export interface ExposureFact {
  id: string;
  project_id: string;
  event_id?: string | null;
  route_id?: string | null;
  status?: string | null;
  ended?: boolean | null;
}

export const EXECUTABLE_RULE_TEMPLATES: Record<string, RuleTemplateId> = {
  "FA-R20-01": "eac_ratio",
  "CASH-R05": "duplicate_payment",
  "PTY-R01": "holding_consistency",
  "INT-R01": "event_route_exposure",
};

export const TEMPLATE_DEFAULTS: Record<RuleTemplateId, EngineParams> = {
  eac_ratio: { attention_eac_ratio_gte: 0.95, red_eac_ratio_gt: 1 },
  duplicate_payment: { amount_tolerance_wan: 0 },
  holding_consistency: { comparison_tolerance_pp: 0.01, require_same_effective_date: 1 },
  event_route_exposure: { event_window_days: 90 },
};

export function templateOfRule(ruleId: string, explicit?: string | null): RuleTemplateId | null {
  if (explicit && explicit in TEMPLATE_DEFAULTS) return explicit as RuleTemplateId;
  return EXECUTABLE_RULE_TEMPLATES[ruleId] ?? null;
}

export function templateFromParams(params?: { executable_template?: string | number } | Record<string, unknown> | null): RuleTemplateId | null {
  const raw = params?.executable_template;
  if (typeof raw === "string" && raw in TEMPLATE_DEFAULTS) return raw as RuleTemplateId;
  return null;
}

export function mergeParams(template: RuleTemplateId, raw?: EngineParams | null): EngineParams {
  return { ...TEMPLATE_DEFAULTS[template], ...(raw ?? {}) };
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function roundHalfUp(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round((value + Number.EPSILON) * f) / f;
}

/** 比例按业务精度比较：先按 6 位小数对齐，避免二进制误差改变分级。 */
export function ratioOf(eac: number, budget: number): number {
  return roundHalfUp(eac / budget, 6);
}

export function deviationOf(eac: number, budget: number): number {
  return roundHalfUp((eac - budget) / budget, 6);
}

export function evaluateEacProject(project: FaProjectFact, params: EngineParams): EvalFact {
  const attention = num(params.attention_eac_ratio_gte) ?? 0.95;
  const redGt = num(params.red_eac_ratio_gt) ?? 1;
  const budget = project.effective_approved_budget;
  const eac = project.eac;
  const missing: string[] = [];
  if (project.budget_version_valid === false) missing.push("有效批准概算版本");
  if (budget == null) missing.push("有效批准概算");
  if (eac == null) missing.push("预计完工投资");
  if (project.eac_complete === false) missing.push("完整完工预测");

  const base = {
    objectId: project.id,
    objectName: project.name,
    orgId: project.owner_org_id,
    relatedObjectIds: [project.id],
  };

  if (missing.length) {
    return {
      ...base,
      outcome: "insufficient",
      severity: null,
      reason: `必要数据不足：${missing.join("、")}。不作完整正常判断。`,
      formula: "预计完工投资占概算比例＝预计完工投资÷有效批准概算",
      inputs: { eac, budget, eac_complete: project.eac_complete ?? null },
      fingerprint: `${project.id}|insufficient|${missing.join(",")}`,
      missing,
    };
  }
  if (!(budget! > 0)) {
    return {
      ...base,
      outcome: "insufficient",
      severity: null,
      reason: "有效批准概算非正，不能计算占比，不作正常判断。",
      formula: "预计完工投资占概算比例＝预计完工投资÷有效批准概算",
      inputs: { eac, budget },
      fingerprint: `${project.id}|budget-nonpositive`,
      missing: ["有效批准概算为正"],
    };
  }

  const ratio = ratioOf(eac!, budget!);
  const deviation = deviationOf(eac!, budget!);
  const overrun = roundHalfUp(eac! - budget!, 4);
  const inputs = {
    eac,
    budget,
    ratio,
    ratio_pct: roundHalfUp(ratio * 100, 4),
    deviation,
    deviation_pct: roundHalfUp(deviation * 100, 4),
    overrun_wan: overrun,
    attention_eac_ratio_gte: attention,
    red_eac_ratio_gt: redGt,
  };
  const formula = `占比 ${eac}÷${budget}＝${(ratio * 100).toFixed(2)}%；偏差率＝（${eac}－${budget}）÷${budget}＝${(deviation * 100).toFixed(2)}%`;

  if (ratio > redGt) {
    return {
      ...base,
      outcome: "hit",
      severity: "red",
      reason: `预计完工投资占概算 ${ (ratio * 100).toFixed(2) }%，超过 ${ (redGt * 100).toFixed(2) }%，判定高风险。预计超概 ${overrun} 万元，仅为风险线索。`,
      formula,
      inputs,
      fingerprint: `${project.id}|${eac}|${budget}|red`,
      missing: [],
    };
  }
  if (ratio >= attention) {
    return {
      ...base,
      outcome: "hit",
      severity: "yellow",
      reason: `预计完工投资占概算 ${ (ratio * 100).toFixed(2) }%，达到关注下限 ${ (attention * 100).toFixed(2) }% 且未超过 ${ (redGt * 100).toFixed(2) }%，判定关注。`,
      formula,
      inputs,
      fingerprint: `${project.id}|${eac}|${budget}|yellow`,
      missing: [],
    };
  }
  return {
    ...base,
    outcome: "clear",
    severity: null,
    reason: `预计完工投资占概算 ${ (ratio * 100).toFixed(2) }%，低于关注下限 ${ (attention * 100).toFixed(2) }%，未命中。`,
    formula,
    inputs,
    fingerprint: `${project.id}|${eac}|${budget}|clear`,
    missing: [],
  };
}

export function evaluateFaProjects(projects: FaProjectFact[], params: EngineParams): EvalFact[] {
  return projects.map((p) => evaluateEacProject(p, params));
}

function paymentKey(p: PaymentFact): string {
  return (p.voucher_id || p.id).trim();
}

export function dedupePayments(payments: PaymentFact[]): { unique: PaymentFact[]; duplicateImports: string[] } {
  const seen = new Map<string, PaymentFact>();
  const duplicateImports: string[] = [];
  for (const p of payments) {
    const key = paymentKey(p);
    if (seen.has(key)) {
      duplicateImports.push(p.id);
      continue;
    }
    seen.set(key, p);
  }
  return { unique: [...seen.values()], duplicateImports };
}

export function evaluateDuplicatePayments(payments: PaymentFact[], params: EngineParams, orgIdFallback = "ORG-HQ"): EvalFact[] {
  const tolerance = num(params.amount_tolerance_wan) ?? 0;
  const outflows = payments.filter((p) => (p.direction ?? "outflow") === "outflow");
  const { unique, duplicateImports } = dedupePayments(outflows);
  const groups = new Map<string, PaymentFact[]>();
  const incomplete: EvalFact[] = [];

  for (const p of unique) {
    if (p.amount_wan_cny == null || !p.payer_org_id || !p.counterparty_id) {
      incomplete.push({
        objectId: p.id,
        objectName: p.id,
        orgId: p.payer_org_id || orgIdFallback,
        outcome: "insufficient",
        severity: null,
        reason: "付款主体、交易对手或金额缺失，不能判断是否构成重复付款候选。",
        formula: "按付款主体、交易对手、金额匹配候选，同一凭证去重",
        inputs: { ...p },
        fingerprint: `${p.id}|insufficient`,
        missing: [p.amount_wan_cny == null ? "金额" : !p.payer_org_id ? "付款主体" : "交易对手"],
        relatedObjectIds: [p.id],
      });
      continue;
    }
    const amountBucket = roundHalfUp(p.amount_wan_cny / Math.max(tolerance || 0.000001, 0.000001), 0);
    const key = `${p.payer_org_id}|${p.counterparty_id ?? ""}|${tolerance === 0 ? p.amount_wan_cny : amountBucket}|${p.currency ?? "CNY"}`;
    const list = groups.get(key) ?? [];
    list.push(p);
    groups.set(key, list);
  }

  const facts: EvalFact[] = [...incomplete];
  for (const [, list] of groups) {
    if (list.length < 2) {
      const p = list[0];
      facts.push({
        objectId: p.id,
        objectName: p.id,
        orgId: p.payer_org_id,
        outcome: "clear",
        severity: null,
        reason: "未发现同一付款主体、交易对手和金额的第二笔独立支付。",
        formula: "独立支付凭证去重后按主体、对手、金额匹配",
        inputs: { payment_ids: [p.id], voucher_ids: [paymentKey(p)], duplicate_imports: duplicateImports },
        fingerprint: `${p.id}|single`,
        missing: [],
        relatedObjectIds: [p.id],
      });
      continue;
    }
    const ids = list.map((p) => p.id).sort();
    const contracts = list.map((p) => p.contract_id ?? "—");
    const obligations = list.map((p) => p.obligation_id ?? p.contract_id ?? "—");
    facts.push({
      objectId: ids[0],
      objectName: ids.join(" / "),
      orgId: list[0].payer_org_id,
      outcome: "hit",
      severity: "yellow",
      reason: `发现 ${list.length} 笔独立支付金额相同，形成疑似重复付款核查线索。两笔相同金额不能直接认定重复支付，须核对合同与义务。`,
      formula: "同主体、对手、金额的独立支付≥2 形成候选；同一凭证重复导入已去重",
      inputs: {
        payment_ids: ids,
        voucher_ids: list.map(paymentKey),
        amounts: list.map((p) => p.amount_wan_cny),
        contract_ids: contracts,
        obligation_ids: obligations,
        duplicate_imports: duplicateImports,
      },
      fingerprint: ids.join("+"),
      missing: [],
      relatedObjectIds: ids,
    });
  }
  return facts;
}

function pctKey(pct: number): number {
  return roundHalfUp(pct, 4);
}

export function evaluateHoldings(rows: HoldingFact[], params: EngineParams): EvalFact[] {
  const tolerance = num(params.comparison_tolerance_pp) ?? 0.01;
  const requireSameDate = params.require_same_effective_date !== 0 && params.require_same_effective_date !== false && params.require_same_effective_date !== "0";
  const groups = new Map<string, HoldingFact[]>();
  for (const row of rows) {
    const key = `${row.investor_id}|${row.investee_id}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  const facts: EvalFact[] = [];
  for (const [key, list] of groups) {
    const investee = list[0].investee_id;
    const orgId = list.find((r) => r.owner_org_id)?.owner_org_id ?? "ORG-HQ";
    const missingSource = list.filter((r) => r.pct == null || !r.effective_date || !r.snapshot_date);
    const sourceTypes = new Set(list.map((r) => r.source_type).filter(Boolean));
    if (sourceTypes.size < 2 || missingSource.length) {
      facts.push({
        objectId: investee,
        objectName: investee,
        orgId,
        outcome: "insufficient",
        severity: null,
        reason: "必要来源不足或比例、有效日、快照日缺失，待补核验，不直接判异常。",
        formula: "同一投资主体、被投资企业、有效日和快照日下，持股比例最大值减最小值与容差比较",
        inputs: { sources: list, tolerance_pp: tolerance },
        fingerprint: `${key}|insufficient`,
        missing: ["适用来源比例及同一有效日、快照日"],
        relatedObjectIds: list.map((r) => r.id),
      });
      continue;
    }

    const byPoint = new Map<string, HoldingFact[]>();
    for (const row of list) {
      const point = requireSameDate ? `${row.effective_date}|${row.snapshot_date}` : `${row.snapshot_date}`;
      const bucket = byPoint.get(point) ?? [];
      bucket.push(row);
      byPoint.set(point, bucket);
    }

    let compared = false;
    for (const [point, bucket] of byPoint) {
      if (bucket.length < 2) continue;
      compared = true;
      const values = bucket.map((r) => pctKey(r.pct!));
      const max = Math.max(...values);
      const min = Math.min(...values);
      const diff = roundHalfUp(max - min, 4);
      const hit = diff > tolerance;
      facts.push({
        objectId: investee,
        objectName: investee,
        orgId,
        outcome: hit ? "hit" : "clear",
        severity: hit ? "yellow" : null,
        reason: hit
          ? `同一时点来源持股比例差异 ${diff} 个百分点，严格大于容差 ${tolerance} 个百分点，需核对，不能直接认定登记逾期或违规。`
          : `同一时点来源持股比例差异 ${diff} 个百分点，未严格大于容差 ${tolerance} 个百分点，未命中。`,
        formula: `max(${values.join(", ")})－min＝${diff}；容差 ${tolerance} 个百分点`,
        inputs: {
          point,
          sources: bucket.map((r) => ({ id: r.id, source: r.source_type, pct: r.pct, effective_date: r.effective_date, snapshot_date: r.snapshot_date })),
          diff_pp: diff,
          tolerance_pp: tolerance,
        },
        fingerprint: `${key}|${point}|${values.join(",")}|${tolerance}`,
        missing: [],
        relatedObjectIds: bucket.map((r) => r.id),
      });
    }

    if (!compared) {
      facts.push({
        objectId: investee,
        objectName: investee,
        orgId,
        outcome: "insufficient",
        severity: null,
        reason: "适用来源不在同一有效日和快照日，不能直接混比，待补核验。",
        formula: "不同日期不可直接混比",
        inputs: { sources: list },
        fingerprint: `${key}|date-mismatch`,
        missing: ["同一有效日和快照日的适用来源"],
        relatedObjectIds: list.map((r) => r.id),
      });
    }
  }
  return facts;
}

function inEventWindow(event: EventFact, asOf: string, windowDays: number): boolean | null {
  const start = event.valid_from || event.event_date;
  if (!start) return null;
  if (event.valid_to) return start <= asOf && asOf <= event.valid_to;
  const end = addDays(start, windowDays);
  return start <= asOf && asOf <= end;
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function evaluateEventExposure(
  events: EventFact[],
  projects: ProjectRouteFact[],
  exposures: ExposureFact[],
  params: EngineParams,
  asOf: string,
): EvalFact[] {
  const windowDays = num(params.event_window_days) ?? 90;
  const facts: EvalFact[] = [];
  for (const event of events) {
    const routes = event.route_ids ?? [];
    if (!event.event_date && !event.valid_from) {
      facts.push({
        objectId: event.id,
        objectName: event.title,
        orgId: "ORG-HQ",
        outcome: "insufficient",
        severity: null,
        reason: "事件日期缺失，无法判断是否在适用影响期内。",
        formula: "事件有效影响期内，影响航线与项目运输航线相交且存在在执行敞口",
        inputs: { event },
        fingerprint: `${event.id}|no-date`,
        missing: ["事件日期"],
        relatedObjectIds: [event.id],
      });
      continue;
    }
    const active = inEventWindow(event, asOf, windowDays);
    if (active === false) {
      facts.push({
        objectId: event.id,
        objectName: event.title,
        orgId: "ORG-HQ",
        outcome: "clear",
        severity: null,
        reason: "事件不在适用影响期内，完整数据下不触发本规则。",
        formula: "事件须处于有效影响期",
        inputs: { event_id: event.id, asOf, windowDays },
        fingerprint: `${event.id}|out-of-window|${asOf}`,
        missing: [],
        relatedObjectIds: [event.id],
      });
      continue;
    }
    if (!routes.length) {
      facts.push({
        objectId: event.id,
        objectName: event.title,
        orgId: "ORG-HQ",
        outcome: "insufficient",
        severity: null,
        reason: "事件影响航线缺失，无法判断。",
        formula: "事件影响航线与项目运输航线求交",
        inputs: { event_id: event.id },
        fingerprint: `${event.id}|no-route`,
        missing: ["事件影响航线"],
        relatedObjectIds: [event.id],
      });
      continue;
    }

    let anyProject = false;
    for (const project of projects) {
      const projectRoutes = project.route_ids ?? [];
      if (!projectRoutes.length) {
        facts.push({
          objectId: `${event.id}::${project.id}`,
          objectName: `${project.name} / ${event.title}`,
          orgId: project.owner_org_id,
          outcome: "insufficient",
          severity: null,
          reason: "项目运输航线缺失，无法判断是否受事件影响。",
          formula: "航线交集且存在在执行敞口",
          inputs: { event_id: event.id, project_id: project.id },
          fingerprint: `${event.id}|${project.id}|no-route`,
          missing: ["项目运输航线"],
          relatedObjectIds: [event.id, project.id],
        });
        continue;
      }
      const overlap = projectRoutes.filter((r) => routes.includes(r));
      const related = exposures.filter((e) => e.project_id === project.id && (!e.event_id || e.event_id === event.id));
      const missingRoute = related.filter((e) => !e.route_id);
      if (!overlap.length) {
        facts.push({
          objectId: `${event.id}::${project.id}`,
          objectName: `${project.name} / ${event.title}`,
          orgId: project.owner_org_id,
          outcome: "clear",
          severity: null,
          reason: "项目运输航线与事件影响航线不相交，不触发本规则。",
          formula: "航线交集为空则不触发",
          inputs: { event_routes: routes, project_routes: projectRoutes },
          fingerprint: `${event.id}|${project.id}|no-overlap`,
          missing: [],
          relatedObjectIds: [event.id, project.id],
        });
        continue;
      }
      if (!related.length) {
        facts.push({
          objectId: `${event.id}::${project.id}`,
          objectName: `${project.name} / ${event.title}`,
          orgId: project.owner_org_id,
          outcome: "insufficient",
          severity: null,
          reason: "航线相交但敞口资料欠缺，无法判断。",
          formula: "须存在相关在执行敞口",
          inputs: { overlap, exposures: [] },
          fingerprint: `${event.id}|${project.id}|no-exposure`,
          missing: ["相关在执行敞口"],
          relatedObjectIds: [event.id, project.id],
        });
        continue;
      }
      if (missingRoute.length) {
        facts.push({
          objectId: `${event.id}::${project.id}`,
          objectName: `${project.name} / ${event.title}`,
          orgId: project.owner_org_id,
          outcome: "insufficient",
          severity: null,
          reason: "敞口未标明对应航线，无法判断是否落在受影响航线上。",
          formula: "敞口须对应受影响航线",
          inputs: { overlap, exposures: related.map((e) => e.id) },
          fingerprint: `${event.id}|${project.id}|exposure-route-missing`,
          missing: ["敞口对应航线"],
          relatedObjectIds: [event.id, project.id, ...related.map((e) => e.id)],
        });
        continue;
      }
      const open = related.filter((e) => !e.ended && e.status !== "ended" && e.status !== "closed" && e.route_id && overlap.includes(e.route_id));
      if (!open.length) {
        facts.push({
          objectId: `${event.id}::${project.id}`,
          objectName: `${project.name} / ${event.title}`,
          orgId: project.owner_org_id,
          outcome: "clear",
          severity: null,
          reason: "相关敞口已结束，完整数据下不触发本规则。",
          formula: "敞口已结束不触发",
          inputs: { overlap, exposures: related.map((e) => e.id) },
          fingerprint: `${event.id}|${project.id}|exposure-ended`,
          missing: [],
          relatedObjectIds: [event.id, project.id, ...related.map((e) => e.id)],
        });
        continue;
      }
      anyProject = true;
      facts.push({
        objectId: project.id,
        objectName: project.name,
        orgId: project.owner_org_id,
        outcome: "hit",
        severity: "yellow",
        reason: `事件 ${event.id} 影响航线与项目运输航线相交（${overlap.join("、")}），且存在在执行敞口，形成影响核查线索。关联不等于已确认受影响，更不等于实际损失。`,
        formula: "事件有效期内航线相交且存在在执行敞口",
        inputs: {
          event_id: event.id,
          route_ids: overlap,
          exposure_ids: open.map((e) => e.id),
          project_id: project.id,
        },
        fingerprint: `${event.id}|${project.id}|${overlap.join(",")}|${open.map((e) => e.id).sort().join(",")}`,
        missing: [],
        relatedObjectIds: [event.id, project.id, ...overlap, ...open.map((e) => e.id)],
      });
    }
    if (!projects.length) {
      facts.push({
        objectId: event.id,
        objectName: event.title,
        orgId: "ORG-HQ",
        outcome: "insufficient",
        severity: null,
        reason: "范围内没有可评估的境外项目运输安排。",
        formula: "事件—航线—项目—敞口",
        inputs: { event_id: event.id },
        fingerprint: `${event.id}|no-project`,
        missing: ["境外项目"],
        relatedObjectIds: [event.id],
      });
    }
    void anyProject;
  }
  return facts;
}

export function summarizeFacts(facts: EvalFact[]) {
  return {
    shouldEvaluate: facts.length,
    evaluated: facts.filter((f) => f.outcome === "hit" || f.outcome === "clear").length,
    insufficient: facts.filter((f) => f.outcome === "insufficient").length,
    notApplicable: facts.filter((f) => f.outcome === "not_applicable").length,
    failed: facts.filter((f) => f.outcome === "failed").length,
    hits: facts.filter((f) => f.outcome === "hit"),
  };
}

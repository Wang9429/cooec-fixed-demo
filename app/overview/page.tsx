"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useRef, useState } from "react";
import IndicatorDrawer, { formatMetricParts } from "@/components/IndicatorDrawer";
import ObjectDrawer from "@/components/ObjectDrawer";
import OrgPanorama from "@/components/OrgPanorama";
import RiskCaseDrawer from "@/components/RiskCaseDrawer";
import ScenarioDrawer from "@/components/ScenarioDrawer";
import FilterBar from "@/components/FilterBar";
import PageHeader from "@/components/PageHeader";
import { Card, DataTable, KpiCard, Modal, Notice } from "@/components/ui";
import { IconAlert, IconClipboard, IconLayers, IconOverview, DOMAIN_ICONS } from "@/components/icons";
import { DOMAIN_META, objectTypeLabel, scenarioName, seed } from "@/lib/seed";
import { isRetiredSupervisionDomain } from "@/lib/supervision-scope";
import { indicatorById } from "@/lib/metrics";
import { orgName, orgUnitTypeLabel, orgById, orgFilterCaption, ROOT_ORG_ID } from "@/lib/org";
import { authorizedObjectIds, authorizedOrgIds, can, canDomain, intersectOrgScope, riskVisible } from "@/lib/config";
import { liveRuleLabel } from "@/lib/live-config";
import { findObject } from "@/lib/objects";
import { statusLabel } from "@/lib/risks";
import { fmtAmountSmart } from "@/lib/format";
import { useDemoStore } from "@/lib/store";
import type { DomainId, RiskCase } from "@/lib/types";
import {
  completedRectificationCases,
  hitObjectsByType,
  hitOrgMetric,
  hitRuleIds,
  includesHeadquarters,
  inScopeProjects,
  managedOrganizations,
  managedOrgCount,
  monitorStatusLabel,
  openRectificationCases,
  openSupervisionCases,
  orgMonitorStatus,
  overdueRectificationCases,
  overviewDomainCards,
  pendingInvestigationCases,
  trackingCases,
  relatedObjects,
  showsHitCount,
  validHitRecords,
  type DomainCardModel,
  type HitRecord,
  type MetricSlot,
  type OrgMonitorStatus,
  type OverviewProjectRow,
  type OverviewScope,
} from "@/lib/overview";

type CaseQuery =
  | { title: string; mode: "open-rectification"; orgIds?: Set<string>; domain?: DomainId }
  | { title: string; mode: "overdue-rectification"; orgIds?: Set<string>; domain?: DomainId }
  | { title: string; mode: "completed-rectification"; orgIds?: Set<string> }
  | { title: string; mode: "ids"; ids: string[] };

type ObjectQuery =
  | { title: string; mode: "projects"; orgIds: Set<string>; focusOrgId: string; includeChildren: boolean }
  | { title: string; mode: "related"; orgIds: Set<string> }
  | { title: string; mode: "ids"; ids: string[] };

type UnitQuery = { title: string; orgIds: Set<string>; hitOnly?: boolean };

function metricValueText(slot: MetricSlot): { value: string; unit: string } {
  if (slot.status !== "ok" || !slot.def || !slot.metric) return { value: "—", unit: "" };
  if (slot.display === "numerator") {
    return { value: fmtAmountSmart(slot.metric.numerator), unit: slot.def.unit === "%" ? "万元" : slot.def.unit };
  }
  return formatMetricParts(slot.def, slot.metric);
}

function hitListSubtitle(scope: OverviewScope, domain: DomainId | undefined, scopeLabel: string): string {
  const status = orgMonitorStatus(scope.orgIds, scope, domain);
  if (!showsHitCount(status)) {
    return `来源范围：${scopeLabel}｜${monitorStatusLabel[status]}`;
  }
  const n = hitRuleIds(scope, domain).length;
  const extra = status === "partial" ? "｜部分完成" : "";
  return `来源范围：${scopeLabel}｜命中规则 ${n} 条，不按运行次数累加${extra}`;
}

function scenariosForRule(ruleId: string): string[] {
  const fromRisk = seed.risk_cases.filter((r) => r.rule_id === ruleId).flatMap((r) => r.scenario_ids);
  const fromCov = seed.scenario_monitoring_coverage.filter((r) => r.rule_ids?.includes(ruleId)).map((r) => r.scenario_id);
  return [...new Set([...fromRisk, ...fromCov])];
}

export default function OverviewPage() {
  const { filters, risks, actions, setFilters, user, catalog, runtime } = useDemoStore();
  const [riskId, setRiskId] = useState<string | null>(null);
  const [indicatorId, setIndicatorId] = useState<string | null>(null);
  const [objectId, setObjectId] = useState<string | null>(null);
  const [scenarioId, setScenarioId] = useState<string | null>(null);
  const [caseScope, setCaseScope] = useState<CaseQuery | null>(null);
  const [objectScope, setObjectScope] = useState<ObjectQuery | null>(null);
  const [unitScope, setUnitScope] = useState<UnitQuery | null>(null);
  const [hitList, setHitList] = useState<{ title: string; orgIds: Set<string>; domain?: DomainId } | null>(null);
  const [sceneListOpen, setSceneListOpen] = useState(false);
  const [execListOpen, setExecListOpen] = useState(false);
  const [projectType, setProjectType] = useState<string>("all");
  const listScrollRef = useRef(0);

  const orgIds = useMemo(
    () => intersectOrgScope(filters.orgId, filters.includeChildren, user),
    [filters.orgId, filters.includeChildren, user],
  );
  const authOrgs = useMemo(() => authorizedOrgIds(user), [user]);

  const ctx = useMemo(
    () => ({
      periodStart: filters.periodStart,
      periodEnd: filters.periodEnd,
      asOf: filters.asOf,
      risks,
      allowedObjectIds: authorizedObjectIds(user),
    }),
    [filters.periodStart, filters.periodEnd, filters.asOf, risks, user],
  );

  const visibleRisks = useMemo(() => risks.filter((r) => riskVisible(user, r)), [risks, user]);

  const overviewScope: OverviewScope = useMemo(
    () => ({
      orgIds,
      authorizedOrgIds: authOrgs,
      allowedObjectIds: ctx.allowedObjectIds ?? null,
      risks: visibleRisks,
      actions,
      asOf: filters.asOf,
      periodStart: filters.periodStart,
      periodEnd: filters.periodEnd,
      ctx,
    }),
    [orgIds, authOrgs, ctx, visibleRisks, actions, filters.asOf, filters.periodStart, filters.periodEnd],
  );

  const unitRows = useMemo(() => managedOrganizations(orgIds), [orgIds]);
  const projectRows = useMemo(
    () => inScopeProjects(orgIds, overviewScope.allowedObjectIds, filters.periodStart, filters.periodEnd, filters.asOf),
    [orgIds, overviewScope.allowedObjectIds, filters.periodStart, filters.periodEnd, filters.asOf],
  );
  const openRect = useMemo(() => openRectificationCases(overviewScope), [overviewScope]);
  const overdueRect = useMemo(() => overdueRectificationCases(overviewScope), [overviewScope]);
  const completedRect = useMemo(() => completedRectificationCases(overviewScope), [overviewScope]);
  const pendingCases = useMemo(() => pendingInvestigationCases(overviewScope), [overviewScope]);
  const trackingOpen = useMemo(() => trackingCases(overviewScope), [overviewScope]);
  const openSupervision = useMemo(() => openSupervisionCases(overviewScope), [overviewScope]);
  const newAlerts = useMemo(
    () =>
      (runtime.alerts ?? []).filter(
        (a) =>
          a.firstTriggeredAt >= filters.periodStart &&
          a.firstTriggeredAt <= filters.periodEnd &&
          a.firstTriggeredAt <= filters.asOf &&
          orgIds.has(a.orgId),
      ),
    [runtime.alerts, filters.periodStart, filters.periodEnd, filters.asOf, orgIds],
  );
  const executedRuleCount = useMemo(() => {
    const ids = new Set<string>();
    for (const e of seed.rule_evaluations) {
      if (e.window_end >= filters.periodStart && e.window_end <= filters.periodEnd && e.evaluated_at <= filters.asOf) ids.add(e.rule_id);
    }
    for (const b of runtime.batches ?? []) {
      if (b.kind === "formal" && b.status === "completed" && b.businessDate <= filters.asOf && (orgIds.has(b.orgId) || b.orgId === "ORG-HQ")) ids.add(b.ruleId);
    }
    return ids.size;
  }, [runtime.batches, filters.periodStart, filters.periodEnd, filters.asOf, orgIds]);
  const monitoredScenarioCount = useMemo(() => {
    const ids = new Set<string>();
    for (const row of seed.scenario_monitoring_coverage) {
      if (row.rule_ids?.length) ids.add(row.scenario_id);
    }
    return ids.size;
  }, []);
  const hitMetric = useMemo(() => hitOrgMetric(overviewScope), [overviewScope]);
  const hitOrgs = hitMetric.orgIds;

  const domainCards = useMemo(
    () => overviewDomainCards(overviewScope, (d) => canDomain(user, d)),
    [overviewScope, user, catalog],
  );

  const scopeLabel = `${orgName(filters.orgId)}${filters.includeChildren ? "（含下级）" : "（仅本级）"}｜${filters.periodStart}~${filters.periodEnd}`;

  useEffect(() => {
    setCaseScope(null);
    setObjectScope(null);
    setUnitScope(null);
    setHitList(null);
    setRiskId(null);
    setIndicatorId(null);
    setObjectId(null);
    setScenarioId(null);
    setProjectType("all");
  }, [filters.orgId, filters.includeChildren, filters.periodStart, filters.periodEnd, filters.asOf, user?.id]);

  const openOverlay = () => {
    listScrollRef.current = typeof window !== "undefined" ? window.scrollY : 0;
  };
  const restoreScroll = () => {
    const y = listScrollRef.current;
    requestAnimationFrame(() => window.scrollTo(0, y));
  };

  const scoped = (ids?: Set<string>): OverviewScope => (ids ? { ...overviewScope, orgIds: ids } : overviewScope);

  const caseRows: RiskCase[] = (() => {
    if (!caseScope) return [];
    if (caseScope.mode === "open-rectification") return openRectificationCases(scoped(caseScope.orgIds), caseScope.domain);
    if (caseScope.mode === "overdue-rectification")
      return overdueRectificationCases(scoped(caseScope.orgIds), caseScope.domain);
    if (caseScope.mode === "completed-rectification") return completedRectificationCases(scoped(caseScope.orgIds));
    return caseScope.ids.map((id) => visibleRisks.find((r) => r.id === id)).filter((r): r is RiskCase => Boolean(r));
  })();

  const objectOrgIds = objectScope && "orgIds" in objectScope ? objectScope.orgIds : orgIds;
  const rawObjectRows =
    objectScope?.mode === "projects"
      ? inScopeProjects(
          objectOrgIds,
          overviewScope.allowedObjectIds,
          filters.periodStart,
          filters.periodEnd,
          filters.asOf,
        )
      : objectScope?.mode === "related"
        ? relatedObjects(
            objectOrgIds,
            overviewScope.allowedObjectIds,
            filters.periodStart,
            filters.periodEnd,
            filters.asOf,
          )
        : objectScope?.mode === "ids"
          ? objectScope.ids.map((id) => {
              const obj = findObject(id);
              return {
                id,
                name: obj?.name ?? id,
                orgId: obj?.orgId ?? "",
                kind: (obj?.type ?? "object") as OverviewProjectRow["kind"] | "asset" | "object",
                projectType: obj?.typeLabel ?? "",
                status: "",
              };
            })
          : [];
  const objectRows =
    objectScope?.mode === "projects" && projectType !== "all"
      ? rawObjectRows.filter((r) => "kind" in r && r.kind === projectType)
      : rawObjectRows;

  const selectUnit = (orgId: string) => {
    setFilters({ orgId, includeChildren: true });
  };

  const unitTableIds = unitScope?.hitOnly ? hitOrgs : unitRows.map((o) => o.id);
  const hitScope = hitList ? scoped(hitList.orgIds) : overviewScope;
  const hitListStatus = hitList ? orgMonitorStatus(hitScope.orgIds, hitScope, hitList.domain) : hitMetric.status;
  const hitRows = hitList && showsHitCount(hitListStatus) ? validHitRecords(hitScope, hitList.domain) : [];

  return (
    <div className="space-y-4">
      {!can(user, "business.read") && (
        <Notice tone="amber" title="当前身份无业务数据权限">
          配置维护权限不自动带来业务数据。请切换总部或单位监管身份查看指标与事项，或进入系统配置。
        </Notice>
      )}

      <PageHeader title="综合总览">
        <FilterBar />
      </PageHeader>

      <section className="space-y-3">
        <h2 className="text-[16px] font-semibold text-textmain">监管范围与执行情况</h2>
        <div className="reg-kpi-strip">
          {[
            { key: "units", name: "纳管单位", value: managedOrgCount(orgIds), unit: "家", note: includesHeadquarters(orgIds) ? "含当前单位及授权范围内下属" : "当前组织范围", open: () => setUnitScope({ title: "纳管单位", orgIds }) },
            { key: "projects", name: "纳管项目", value: projectRows.length, unit: "个", note: "投资项目与境外项目按统一标识去重", open: () => { setProjectType("all"); setObjectScope({ title: `纳管项目｜${orgFilterCaption(filters.orgId, filters.includeChildren)}`, mode: "projects", orgIds, focusOrgId: filters.orgId, includeChildren: filters.includeChildren }); } },
            { key: "hits", name: "规则命中涉及单位", value: hitMetric.display, unit: hitMetric.display === "—" ? "" : "家", note: hitMetric.caption, open: () => setUnitScope({ title: "规则命中涉及单位", orgIds, hitOnly: true }) },
            { key: "scenes", name: "纳入监测场景", value: monitoredScenarioCount, unit: "项", note: "已配置监测关联的场景，不等于线下识别总量", open: () => setSceneListOpen(true) },
            { key: "rules", name: "实际执行规则", value: executedRuleCount, unit: "条", note: "统计窗口内留下执行记录的规则编号去重", open: () => setExecListOpen(true) },
          ].map((item) => (
            <button key={item.key} type="button" onClick={() => { openOverlay(); item.open(); }}>
              <div className="text-[13px] text-textsub">{item.name}</div>
              <div className="mt-1 flex items-end gap-1">
                <span className="num text-[28px] font-semibold leading-none">{item.value}</span>
                {item.unit ? <span className="text-[13px] text-textsub mb-0.5">{item.unit}</span> : null}
              </div>
              <div className="mt-1 text-[12px] text-textsub leading-4">{item.note}</div>
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-[16px] font-semibold text-textmain">预警与处置</h2>
        <div className="reg-kpi-strip cols-6">
          {[
            { key: "alerts", name: "本期新增预警", value: newAlerts.length, unit: "条", ids: newAlerts.map((a) => a.riskId) },
            { key: "pending", name: "当前待核查", value: pendingCases.length, unit: "件", ids: pendingCases.map((r) => r.id) },
            { key: "tracking", name: "持续跟踪", value: trackingOpen.length, unit: "件", ids: trackingOpen.map((r) => r.id) },
            { key: "open-rect", name: "未关闭整改", value: openRect.length, unit: "件", ids: openRect.map((r) => r.id) },
            { key: "overdue", name: "其中逾期整改", value: overdueRect.length, unit: "件", ids: overdueRect.map((r) => r.id) },
            { key: "done", name: "本期完成整改", value: completedRect.length, unit: "件", ids: completedRect.map((r) => r.id) },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                openOverlay();
                setCaseScope({ title: item.name, mode: "ids", ids: item.ids });
              }}
            >
              <div className="text-[13px] text-textsub">{item.name}</div>
              <div className="mt-1 flex items-end gap-1">
                <span className="num text-[28px] font-semibold leading-none" style={{ color: item.key === "overdue" && item.value ? "var(--risk-red-fg)" : undefined }}>{item.value}</span>
                <span className="text-[13px] text-textsub mb-0.5">{item.unit}</span>
              </div>
              <div className="mt-1 text-[12px] text-textsub">{item.key === "pending" ? `未关闭监管事项 ${openSupervision.length} 件` : "点击查看明细"}</div>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-[16px] font-semibold text-textmain mb-3">四领域对比</h2>
        <div className="bg-surface border border-line rounded-[10px] overflow-hidden">
          <table className="w-full text-[13px]">
            <thead className="bg-[#f7faff] text-textsub">
              <tr>
                <th className="text-left font-medium px-3 py-2">领域</th>
                <th className="text-left font-medium px-3 py-2">核心业务指标</th>
                <th className="text-left font-medium px-3 py-2">监测状态</th>
                <th className="text-right font-medium px-3 py-2">待核查</th>
                <th className="text-right font-medium px-3 py-2">未关闭整改</th>
                <th className="text-right font-medium px-3 py-2">逾期</th>
              </tr>
            </thead>
            <tbody>
              {domainCards.map((card) => {
                const pending = pendingInvestigationCases(overviewScope, card.domain).length;
                return (
                  <tr key={card.domain} className="border-t border-line">
                    <td className="px-3 py-2">
                      <Link href={DOMAIN_META[card.domain].route} className="text-brand hover:underline">{DOMAIN_META[card.domain].label}</Link>
                    </td>
                    <td className="px-3 py-2">
                      {card.metrics.map((slot) => {
                        const parts = metricValueText(slot);
                        return (
                          <button key={`${slot.indicatorId}-${slot.display}`} type="button" className="mr-3 text-left hover:text-brand" onClick={() => slot.indicatorId && setIndicatorId(slot.indicatorId)}>
                            <span className="text-textsub">{slot.label} </span>
                            <span className="num font-semibold">{parts.value}{parts.unit === "%" ? "%" : parts.unit ? ` ${parts.unit}` : ""}</span>
                          </button>
                        );
                      })}
                    </td>
                    <td className="px-3 py-2">{card.hitMonitorLabel}</td>
                    <td className="px-3 py-2 text-right num">{pending}</td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" className="num text-brand" onClick={() => setCaseScope({ title: `${DOMAIN_META[card.domain].label}未关闭整改`, mode: "open-rectification", domain: card.domain })}>
                        {card.openRectificationCount}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-right num" style={{ color: card.overdueRectificationCount ? "var(--risk-red-fg)" : undefined }}>{card.overdueRectificationCount}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <Card title="所属单位监管情况">
          <OrgPanorama
            selectedOrgId={authOrgs.has(filters.orgId) ? filters.orgId : [...authOrgs][0] ?? ROOT_ORG_ID}
            authorizedOrgIds={authOrgs}
            scope={overviewScope}
            onSelect={selectUnit}
            onReturnHq={() => selectUnit(ROOT_ORG_ID)}
            onOpenProjects={(ids, meta) => {
              openOverlay();
              setProjectType("all");
              setObjectScope({
                title: `纳管项目｜${orgFilterCaption(meta.orgId, meta.includeChildren)}`,
                mode: "projects",
                orgIds: ids,
                focusOrgId: meta.orgId,
                includeChildren: meta.includeChildren,
              });
            }}
            onOpenRules={(ids) => {
              openOverlay();
              setHitList({ title: "命中规则", orgIds: ids });
            }}
            onOpenRectification={(ids) => {
              openOverlay();
              setCaseScope({ title: "未关闭整改事项", mode: "open-rectification", orgIds: ids });
            }}
            onOpenRelated={(ids) => {
              openOverlay();
              setObjectScope({ title: "关联项目与资产", mode: "related", orgIds: ids });
            }}
          />
        </Card>
      </section>

      <Modal
        open={Boolean(caseScope)}
        onClose={() => {
          setCaseScope(null);
          restoreScroll();
        }}
        title={caseScope?.title ?? "事项清单"}
        subtitle={`来源范围：${scopeLabel}｜截至日 ${filters.asOf}｜共 ${caseRows.length} 条`}
        width={920}
      >
        <DataTable
          rows={caseRows}
          rowKey={(r) => r.id}
          onRowClick={(r) => setRiskId(r.id)}
          empty="该范围内没有事项。"
          compactEmpty
          columns={[
            { key: "title", title: "名称", render: (r) => r.title },
            { key: "status", title: "状态", width: "100px", nowrap: true, render: (r) => statusLabel[r.status] },
            { key: "org", title: "主责单位", width: "150px", nowrap: true, render: (r) => orgName(r.owner_org_id) },
            {
              key: "due",
              title: "整改期限",
              width: "120px",
              nowrap: true,
              render: (r) => r.rectification_plan?.due_date ?? r.current_task_due_date ?? "缺期限",
            },
            {
              key: "domains",
              title: "涉及领域",
              width: "168px",
              nowrap: true,
              render: (r) => r.domains.filter((d) => !isRetiredSupervisionDomain(d)).map((d) => DOMAIN_META[d].short).join("、"),
            },
            {
              key: "act",
              title: "操作",
              width: "88px",
              align: "right",
              nowrap: true,
              render: (r) => (
                <button
                  type="button"
                  className="text-[13px] text-brand hover:underline"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRiskId(r.id);
                  }}
                >
                  查看详情
                </button>
              ),
            },
          ]}
        />
      </Modal>

      <Modal
        open={Boolean(unitScope)}
        onClose={() => {
          setUnitScope(null);
          restoreScroll();
        }}
        title={unitScope?.title ?? "单位清单"}
        subtitle={
          unitScope?.hitOnly && !showsHitCount(hitMetric.status)
            ? `来源范围：${scopeLabel}｜${hitMetric.caption}`
            : `来源范围：${scopeLabel}｜共 ${unitTableIds.length} 家`
        }
        width={720}
      >
        <DataTable
          rows={unitTableIds.map((id) => ({ id }))}
          rowKey={(r) => r.id}
          pageSize={12}
          empty={
            unitScope?.hitOnly && !showsHitCount(hitMetric.status)
              ? `当前范围、期间及截至日内，没有适用的监测执行记录：${hitMetric.caption}。`
              : "当前范围没有单位。"
          }
          compactEmpty
          columns={[
            { key: "name", title: "单位", render: (r) => orgName(r.id) },
            {
              key: "type",
              title: "类型",
              width: "110px",
              nowrap: true,
              render: (r) => {
                const org = orgById(r.id);
                return org ? orgUnitTypeLabel(org) : "单位";
              },
            },
            {
              key: "n",
              title: unitScope?.hitOnly ? "命中规则" : "本级纳管项目数",
              width: "128px",
              nowrap: true,
              render: (r) => {
                if (unitScope?.hitOnly) {
                  return hitRuleIds({ ...overviewScope, orgIds: new Set([r.id]) }).length;
                }
                const n = inScopeProjects(
                  new Set([r.id]),
                  overviewScope.allowedObjectIds,
                  filters.periodStart,
                  filters.periodEnd,
                  filters.asOf,
                ).length;
                return (
                  <button
                    type="button"
                    className="text-brand hover:underline num"
                    onClick={() => {
                      setProjectType("all");
                      setObjectScope({
                        title: `本级纳管项目｜${orgFilterCaption(r.id, false)}`,
                        mode: "projects",
                        orgIds: new Set([r.id]),
                        focusOrgId: r.id,
                        includeChildren: false,
                      });
                    }}
                  >
                    {n}
                  </button>
                );
              },
            },
            {
              key: "act",
              title: "操作",
              width: "120px",
              align: "right",
              nowrap: true,
              render: (r) =>
                unitScope?.hitOnly ? (
                  <button
                    type="button"
                    className="text-[13px] text-brand hover:underline"
                    onClick={() => {
                      setHitList({ title: `${orgName(r.id)}命中规则与对象`, orgIds: new Set([r.id]) });
                    }}
                  >
                    查看命中
                  </button>
                ) : (
                  <button
                    type="button"
                    className="text-[13px] text-brand hover:underline"
                    onClick={() => setObjectScope({ title: `${orgName(r.id)}关联对象`, mode: "related", orgIds: new Set([r.id]) })}
                  >
                    关联对象
                  </button>
                ),
            },
          ]}
        />
      </Modal>

      <Modal
        open={Boolean(objectScope)}
        onClose={() => {
          setObjectScope(null);
          restoreScroll();
        }}
        title={objectScope?.title ?? "对象清单"}
        subtitle={`来源范围：${
          objectScope && "focusOrgId" in objectScope
            ? orgFilterCaption(objectScope.focusOrgId, objectScope.includeChildren)
            : objectScope && "orgIds" in objectScope && objectScope.orgIds.size === 1
              ? orgFilterCaption([...objectScope.orgIds][0], false)
              : scopeLabel.split("｜")[0]
        }｜截至日 ${filters.asOf}｜共 ${objectRows.length} 条`}
        width={800}
      >
        {objectScope?.mode === "projects" && (
          <div className="mb-3 flex flex-wrap gap-2">
            {[
              ["all", "全部"],
              ["fixed_asset_project", "投资项目"],
              ["engineering_project", "工程项目"],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`text-[13px] rounded-full px-3 py-1 border ${projectType === id ? "border-brand text-brand" : "border-line text-textsub"}`}
                onClick={() => setProjectType(id)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <DataTable
          rows={objectRows}
          rowKey={(r) => r.id}
          pageSize={12}
          onRowClick={(r) => setObjectId(r.id)}
          empty="当前范围没有关联对象。"
          compactEmpty
          columns={[
            { key: "name", title: "名称", render: (r) => r.name },
            {
              key: "kind",
              title: "类型",
              width: "140px",
              nowrap: true,
              render: (r) =>
                "kind" in r
                  ? r.kind === "fixed_asset_project"
                    ? "固定资产投资项目"
                    : r.kind === "equity_project"
                      ? "股权投资项目"
                      : r.kind === "engineering_project"
                        ? "工程项目"
                        : r.kind === "asset"
                          ? "资产"
                          : "对象"
                  : "对象",
            },
            {
              key: "org",
              title: "归属单位",
              width: "150px",
              nowrap: true,
              render: (r) => ("orgId" in r && r.orgId ? orgName(r.orgId) : "—"),
            },
            {
              key: "act",
              title: "操作",
              width: "88px",
              align: "right",
              nowrap: true,
              render: (r) => (
                <button
                  type="button"
                  className="text-[13px] text-brand hover:underline"
                  onClick={(e) => {
                    e.stopPropagation();
                    setObjectId(r.id);
                  }}
                >
                  查看档案
                </button>
              ),
            },
          ]}
        />
      </Modal>

      <Modal
        open={sceneListOpen}
        onClose={() => setSceneListOpen(false)}
        title="纳入监测场景"
        subtitle={scopeLabel}
        width={720}
      >
        <ul className="space-y-1 text-[13px]">
          {[...new Set(seed.scenario_monitoring_coverage.filter((row) => row.rule_ids?.length).map((row) => row.scenario_id))].map((id) => (
            <li key={id}>{id}</li>
          ))}
        </ul>
      </Modal>
      <Modal
        open={execListOpen}
        onClose={() => setExecListOpen(false)}
        title="实际执行规则"
        subtitle={scopeLabel}
        width={720}
      >
        <ul className="space-y-1 text-[13px]">
          {[...new Set([
            ...seed.rule_evaluations.filter((e) => e.window_end >= filters.periodStart && e.window_end <= filters.periodEnd && e.evaluated_at <= filters.asOf).map((e) => e.rule_id),
            ...(runtime.batches ?? []).filter((b) => b.kind === "formal" && b.status === "completed" && b.businessDate <= filters.asOf).map((b) => b.ruleId),
          ])].sort().map((id) => (
            <li key={id}>{id}</li>
          ))}
        </ul>
      </Modal>
      <Modal
        open={Boolean(hitList)}
        onClose={() => {
          setHitList(null);
          restoreScroll();
        }}
        title={hitList?.title ?? "监测结果"}
        subtitle={hitListSubtitle(hitScope, hitList?.domain, scopeLabel)}
        width={920}
      >
        <HitResultPanel
          hits={hitRows}
          monitorStatus={hitListStatus}
          onOpenObject={setObjectId}
          onOpenScenario={setScenarioId}
        />
      </Modal>

      <IndicatorDrawer
        open={Boolean(indicatorId)}
        onClose={() => {
          setIndicatorId(null);
          restoreScroll();
        }}
        indicator={indicatorId ? indicatorById(indicatorId) ?? null : null}
        indicatorOptions={[]}
        onSwitchIndicator={() => undefined}
        allowIndicatorSwitch={false}
        initialOrgId={filters.orgId}
        includeChildren={filters.includeChildren}
        scopeLabel={scopeLabel}
        onOpenObject={setObjectId}
        onOpenRisk={setRiskId}
      />
      <ObjectDrawer objectId={objectId} onClose={() => setObjectId(null)} onOpenRisk={setRiskId} />
      <RiskCaseDrawer riskId={riskId} onClose={() => setRiskId(null)} sourceLabel="综合总览" />
      <ScenarioDrawer scenarioId={scenarioId} onClose={() => setScenarioId(null)} onOpenRisk={setRiskId} onOpenObject={setObjectId} />
    </div>
  );
}

function HitResultPanel({
  hits,
  monitorStatus,
  onOpenObject,
  onOpenScenario,
}: {
  hits: HitRecord[];
  monitorStatus: OrgMonitorStatus;
  onOpenObject: (id: string) => void;
  onOpenScenario: (id: string) => void;
}) {
  const byType = hitObjectsByType(hits);
  const rules = [...new Set(hits.map((h) => h.ruleId))];
  const scenarios = [...new Set(hits.flatMap((h) => scenariosForRule(h.ruleId)))];
  const emptyNote =
    monitorStatus === "not_started"
      ? "当前范围、期间及截至日内，没有适用的监测执行记录。"
      : monitorStatus === "unevaluated"
        ? "已有监测对象，但尚未形成评估结论。"
        : monitorStatus === "uncovered"
          ? "当前范围存在明确的数据未覆盖记录。"
          : monitorStatus === "pending"
            ? "适用性尚未确认，不计入已开展监测。"
            : monitorStatus === "no_business"
              ? "当前范围无业务。"
              : "已运行监测，没有命中。";
  return (
    <div className="space-y-4">
      {!showsHitCount(monitorStatus) && (
        <p className="text-[13px] text-textsub">
          {emptyNote}状态：{monitorStatusLabel[monitorStatus]}。
        </p>
      )}
      <div>
        <h3 className="text-[14px] font-medium mb-2">命中规则</h3>
        {rules.length === 0 ? (
          <p className="text-[13px] text-textsub">
            {showsHitCount(monitorStatus) ? "已运行监测，没有命中。" : emptyNote}
          </p>
        ) : (
          <ul className="text-[13px] space-y-1">
            {rules.map((id) => (
              <li key={id}>{liveRuleLabel(id)}</li>
            ))}
          </ul>
        )}
      </div>
      {scenarios.length > 0 && (
        <div>
          <h3 className="text-[14px] font-medium mb-2">监管子场景</h3>
          <div className="flex flex-wrap gap-2">
            {scenarios.map((id) => (
              <button key={id} type="button" className="text-[13px] text-brand hover:underline" onClick={() => onOpenScenario(id)}>
                {scenarioName(id)}
              </button>
            ))}
          </div>
        </div>
      )}
      <div>
        <h3 className="text-[14px] font-medium mb-2">命中对象（按类型分列）</h3>
        {byType.length === 0 ? (
          <p className="text-[13px] text-textsub">没有可展示的命中对象。</p>
        ) : (
          byType.map((group) => (
            <div key={group.type} className="mb-3">
              <div className="text-[13px] text-textsub mb-1">
                {objectTypeLabel[group.type] ?? group.type} {group.objects.length}
              </div>
              <DataTable
                rows={group.objects}
                rowKey={(r) => `${r.ruleId}-${r.objectId}`}
                compactEmpty
                columns={[
                  { key: "name", title: "对象", render: (r) => findObject(r.objectId)?.name ?? r.objectId },
                  { key: "org", title: "归属单位", width: "140px", nowrap: true, render: (r) => orgName(r.orgId) },
                  { key: "rule", title: "规则", width: "160px", nowrap: true, render: (r) => r.ruleId },
                  {
                    key: "act",
                    title: "操作",
                    width: "88px",
                    align: "right",
                    nowrap: true,
                    render: (r) => (
                      <button type="button" className="text-[13px] text-brand hover:underline" onClick={() => onOpenObject(r.objectId)}>
                        查看档案
                      </button>
                    ),
                  },
                ]}
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function DomainOverviewCard({
  card,
  onOpenIndicator,
  onOpenHits,
  onOpenRectification,
  onOpenOverdue,
}: {
  card: DomainCardModel;
  onOpenIndicator: (id: string) => void;
  onOpenHits: () => void;
  onOpenRectification: () => void;
  onOpenOverdue: () => void;
}) {
  const meta = DOMAIN_META[card.domain];
  const Icon = DOMAIN_ICONS[card.domain];
  return (
    <article className="reg-domain-card bg-surface border border-line rounded-[10px] shadow-[0_2px_10px_rgba(17,43,77,0.04)] p-5">
      <div className="flex items-center justify-between gap-2 min-h-8">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-[8px] bg-[#EAF1FD] text-brand flex items-center justify-center shrink-0">
            {Icon && <Icon size={16} />}
          </span>
          <Link href={meta.route} className="text-[16px] font-semibold text-textmain hover:text-brand leading-5 truncate">
            {meta.label}
          </Link>
        </div>
        <Link href={meta.route} className="text-[13px] text-brand shrink-0 hover:underline whitespace-nowrap">
          进入领域
        </Link>
      </div>
      <div className="reg-domain-metrics">
        {card.metrics.map((slot, i) => {
          const parts = metricValueText(slot);
          const clickable = slot.status === "ok" && slot.def;
          const inner = (
            <>
              <div className="text-[13px] text-textsub leading-5">{slot.label}</div>
              <div className="flex items-baseline gap-1 mt-1 min-w-0">
                <span className="num text-[22px] font-semibold text-textmain leading-none truncate">
                  {parts.unit === "%" ? `${parts.value}%` : parts.value}
                </span>
                {parts.unit && parts.unit !== "%" && (
                  <span className="text-[13px] text-textsub whitespace-nowrap">{parts.unit}</span>
                )}
              </div>
              {slot.status !== "ok" && (
                <div className="text-[12px] text-textsub mt-1 leading-4">{slot.emptyReason ?? "—"}</div>
              )}
            </>
          );
          if (clickable) {
            return (
              <button
                key={`${slot.indicatorId}-${slot.display}-${i}`}
                type="button"
                className="text-left min-w-0"
                onClick={() => onOpenIndicator(slot.indicatorId)}
                data-overlay-return={slot.indicatorId}
              >
                {inner}
              </button>
            );
          }
          return (
            <div key={`${slot.indicatorId}-${slot.display}-${i}`} className="min-w-0">
              {inner}
            </div>
          );
        })}
      </div>
      <div className="reg-domain-exceptions">
        <button type="button" className="text-[12px] rounded-full px-2 py-0.5 border border-line whitespace-nowrap" onClick={onOpenHits}>
          {card.hitRuleDisplay === "—"
            ? `命中规则 —｜${card.hitMonitorLabel}`
            : `命中规则 ${card.hitRuleDisplay} 条${card.hitMonitorStatus === "partial" ? "｜部分完成" : ""}`}
        </button>
        <button
          type="button"
          className="text-[12px] rounded-full px-2 py-0.5 border border-line whitespace-nowrap"
          onClick={onOpenRectification}
        >
          未关闭整改 {card.openRectificationCount} 件
        </button>
        {card.overdueRectificationCount > 0 && (
          <button
            type="button"
            className="text-[12px] rounded-full px-2 py-0.5 border border-line whitespace-nowrap"
            style={{ color: "var(--risk-red-fg)" }}
            onClick={onOpenOverdue}
          >
            逾期整改 {card.overdueRectificationCount} 件
          </button>
        )}
      </div>
    </article>
  );
}

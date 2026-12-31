"use client";

import React, { useMemo } from "react";
import { seed } from "@/lib/seed";
import { SNAPSHOT_PERIOD } from "@/lib/period";
import { authorizedOrgIds } from "@/lib/config";
import { useDemoStore } from "@/lib/store";
import { selectClass } from "@/components/ui";

export const PERIOD_OPTIONS = [
  { id: "h1-2026", label: "2026年上半年", start: "2026-01-01", end: "2026-06-30" },
  { id: "q2-2026", label: "2026年第二季度", start: "2026-04-01", end: "2026-06-30" },
  { id: "q1-2026", label: "2026年第一季度", start: "2026-01-01", end: "2026-03-31" },
  { id: "y2025-h2", label: "2025年下半年", start: "2025-07-01", end: "2025-12-31" },
];

/** 已有办理记录可还原的截至日。默认 6 月末快照；5 月 15 日可还原 R11 关闭前状态，无独立财务快照。 */
export const AS_OF_OPTIONS = [
  { value: SNAPSHOT_PERIOD.asOf, label: "2026-06-30", note: "期间快照" },
  { value: "2026-06-28", label: "2026-06-28", note: "办理过程还原" },
  { value: "2026-06-25", label: "2026-06-25", note: "办理过程还原" },
  { value: "2026-06-20", label: "2026-06-20", note: "新事项办理前" },
  { value: "2026-05-15", label: "2026-05-15", note: "事项状态还原" },
];

function encodeOrg(orgId: string, includeChildren: boolean) {
  return `${orgId}::${includeChildren ? "desc" : "self"}`;
}

export default function FilterBar({ className = "" }: { className?: string }) {
  const { filters, setFilters, user, businessDate } = useDemoStore();
  const allowedOrgs = useMemo(() => authorizedOrgIds(user), [user]);
  const { runtime } = useDemoStore();
  const asOfOptions = useMemo(() => {
    const extra = [businessDate, filters.asOf].filter((d) => d && !AS_OF_OPTIONS.some((o) => o.value === d));
    return [...AS_OF_OPTIONS, ...extra.map((value) => ({ value, label: value, note: "办理生效日" }))];
  }, [businessDate, filters.asOf]);
  const orgOptions = [
    ...seed.organizations.filter((o) => allowedOrgs.has(o.id)),
    ...(runtime.isolated && allowedOrgs.has("ORG-HQ")
      ? [{ id: "ORG-TEST", name: runtime.isolated.orgName, parent_id: "ORG-HQ", management_level: 2, node_type: "company", legal_entity_id: "LE-A" }]
      : []),
  ];
  const list = orgOptions.length ? orgOptions : seed.organizations;
  const currentOrg = filters.orgId === "ORG-TEST" || allowedOrgs.has(filters.orgId) ? filters.orgId : list[0]?.id ?? filters.orgId;
  const currentPeriodId =
    PERIOD_OPTIONS.find((p) => p.start === filters.periodStart && p.end === filters.periodEnd)?.id ??
    "custom";

  return (
    <div className={`reg-filters ${className}`} role="group" aria-label="业务筛选">
      <div className="reg-filter-item">
        <label htmlFor="filter-org">组织范围</label>
        <select
          id="filter-org"
          className={`${selectClass} min-w-[200px] w-[240px] max-w-full`}
          value={encodeOrg(currentOrg, filters.includeChildren)}
          onChange={(e) => {
            const [orgId, scope] = e.target.value.split("::");
            setFilters({ orgId, includeChildren: scope === "desc" });
          }}
          aria-label="全局组织范围"
        >
          {list.map((o) => (
            <React.Fragment key={o.id}>
              <option value={encodeOrg(o.id, true)}>{o.name}（含下级）</option>
              <option value={encodeOrg(o.id, false)}>{o.name}（仅本级）</option>
            </React.Fragment>
          ))}
        </select>
      </div>
      <div className="reg-filter-item">
        <label htmlFor="filter-period">统计期</label>
        <select
          id="filter-period"
          className={`${selectClass} w-[176px] min-w-[148px] max-w-full`}
          value={currentPeriodId}
          onChange={(e) => {
            const p = PERIOD_OPTIONS.find((x) => x.id === e.target.value);
            if (p) setFilters({ periodStart: p.start, periodEnd: p.end });
          }}
          aria-label="统计期间"
        >
          {PERIOD_OPTIONS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          {currentPeriodId === "custom" && (
            <option value="custom">
              {filters.periodStart} 至 {filters.periodEnd}
            </option>
          )}
        </select>
      </div>
      <div className="reg-filter-item">
        <label htmlFor="filter-asof">截至日</label>
        <select
          id="filter-asof"
          className={`${selectClass} w-[132px] min-w-[120px] max-w-full`}
          value={filters.asOf}
          aria-label="业务截至日"
          onChange={(e) => setFilters({ asOf: e.target.value })}
        >
          {asOfOptions.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </select>
      </div>
      {filters.asOf !== businessDate && (
        <button
          type="button"
          className="h-9 px-3 rounded-[8px] border border-brand text-[13px] text-brand hover:bg-tint"
          onClick={() => setFilters({ asOf: businessDate })}
        >
          返回当前办理
        </button>
      )}
    </div>
  );
}

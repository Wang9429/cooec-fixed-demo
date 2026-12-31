"use client";

import React, { useMemo, useState } from "react";
import { Tag } from "@/components/ui";
import { orgPath, ROOT_ORG_ID } from "@/lib/org";
import {
  authorizedDescendantOrgIds,
  orgNodeStats,
  orgStatsInOrgSet,
  panoramaRootId,
  visibleChildOrgs,
  type OrgNodeStats,
  type OverviewScope,
} from "@/lib/overview";

function monitorTag(stats: OrgNodeStats) {
  if (stats.overdueRectificationCount > 0) {
    return <Tag tone="red">逾期整改 {stats.overdueRectificationCount}</Tag>;
  }
  if (stats.monitorStatus === "complete") return <Tag tone="green">{stats.monitorLabel}</Tag>;
  if (stats.monitorStatus === "partial") return <Tag tone="amber">{stats.monitorLabel}</Tag>;
  return <Tag tone="neutral">{stats.monitorLabel}</Tag>;
}

export default function OrgPanorama({
  selectedOrgId,
  authorizedOrgIds,
  scope,
  onSelect,
  onReturnHq,
  onOpenProjects,
  onOpenRules,
  onOpenRectification,
  onOpenRelated,
}: {
  selectedOrgId: string;
  authorizedOrgIds: Set<string>;
  scope: OverviewScope;
  onSelect: (orgId: string) => void;
  onReturnHq: () => void;
  onOpenProjects: (orgIds: Set<string>, meta: { orgId: string; includeChildren: boolean }) => void;
  onOpenRules: (orgIds: Set<string>) => void;
  onOpenRectification: (orgIds: Set<string>) => void;
  onOpenRelated: (orgIds: Set<string>) => void;
}) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const rootId = panoramaRootId(authorizedOrgIds);
  const focusId = authorizedOrgIds.has(selectedOrgId) ? selectedOrgId : rootId;
  const path = orgPath(focusId);
  const parent = path.length > 1 ? path[path.length - 2] : undefined;
  const children = useMemo(() => visibleChildOrgs(focusId, authorizedOrgIds), [focusId, authorizedOrgIds]);
  const currentStats = orgStatsInOrgSet(focusId, scope.orgIds, scope);
  const canReturnHq = authorizedOrgIds.has(ROOT_ORG_ID) && focusId !== ROOT_ORG_ID;
  const q = query.trim();
  const visibleChildren = children.filter((unit) => !q || unit.name.includes(q) || unit.id.includes(q));
  const currentVisible = !q || currentStats.name.includes(q) || currentStats.orgId.includes(q);

  const rows: { stats: OrgNodeStats; selected: boolean; orgIds: Set<string>; includeChildren: boolean }[] = [];
  if (currentVisible) {
    rows.push({
      stats: currentStats,
      selected: true,
      orgIds: scope.orgIds,
      includeChildren: scope.orgIds.size > 1,
    });
  }
  if (!collapsed) {
    for (const unit of visibleChildren) {
      const childOrgs = authorizedDescendantOrgIds(unit.id, authorizedOrgIds);
      rows.push({
        stats: orgNodeStats(unit.id, scope),
        selected: false,
        orgIds: childOrgs,
        includeChildren: childOrgs.size > 1,
      });
    }
  }

  return (
    <div className="reg-org-panorama">
      <div className="reg-org-path">
        <span className="text-[13px] text-textsub shrink-0">当前层级</span>
        <ol className="reg-org-path-list">
          {path.map((o, i) => (
            <li key={o.id}>
              {i > 0 && <span className="text-textsub px-1">/</span>}
              <button
                type="button"
                className={o.id === focusId ? "text-textmain font-medium" : "text-brand hover:underline"}
                onClick={() => onSelect(o.id)}
              >
                {o.name}
              </button>
            </li>
          ))}
        </ol>
        {parent && (
          <button type="button" className="text-[13px] text-brand hover:underline shrink-0" onClick={() => onSelect(parent.id)}>
            {parent.id === ROOT_ORG_ID ? "返回总部" : "返回上级"}
          </button>
        )}
        {canReturnHq && parent && parent.id !== ROOT_ORG_ID && (
          <button type="button" className="text-[13px] text-brand hover:underline shrink-0" onClick={onReturnHq}>
            返回总部
          </button>
        )}
      </div>

      <div className="reg-org-toolbar">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索当前层级单位"
          className="reg-org-search"
          aria-label="搜索单位"
        />
        {children.length > 0 && (
          <button type="button" className="text-[13px] text-brand hover:underline shrink-0" onClick={() => setCollapsed((v) => !v)}>
            {collapsed ? "展开下属单位" : "收起下属单位"}
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="bg-[#f7faff] text-textsub">
            <tr>
              <th className="text-left font-medium px-3 py-2">单位</th>
              <th className="text-left font-medium px-3 py-2">层级</th>
              <th className="text-right font-medium px-3 py-2">纳管项目</th>
              <th className="text-right font-medium px-3 py-2">命中规则</th>
              <th className="text-right font-medium px-3 py-2">未关闭整改</th>
              <th className="text-left font-medium px-3 py-2">监测状态</th>
              <th className="text-left font-medium px-3 py-2">操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.stats.orgId} className={`border-t border-line ${row.selected ? "bg-[#fcfdff]" : ""}`}>
                <td className="px-3 py-2">
                  <button type="button" className="text-brand hover:underline" onClick={() => onSelect(row.stats.orgId)}>
                    {row.stats.name}
                  </button>
                </td>
                <td className="px-3 py-2 text-textsub">{row.stats.unitType}{row.includeChildren ? "（含下级）" : "（本级）"}</td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className="num text-brand" onClick={() => onOpenProjects(row.orgIds, { orgId: row.stats.orgId, includeChildren: row.includeChildren })}>
                    {row.stats.projectCount}
                  </button>
                </td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className="num text-brand" onClick={() => onOpenRules(row.orgIds)}>
                    {row.stats.hitRuleDisplay}
                  </button>
                </td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className="num text-brand" onClick={() => onOpenRectification(row.orgIds)}>
                    {row.stats.openRectificationCount}
                  </button>
                </td>
                <td className="px-3 py-2">{monitorTag(row.stats)}</td>
                <td className="px-3 py-2">
                  <button type="button" className="text-brand hover:underline" onClick={() => onOpenRelated(row.orgIds)}>
                    查看关联对象
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {q && !currentVisible && visibleChildren.length === 0 && (
        <p className="text-[13px] text-textsub">没有匹配的单位。</p>
      )}
    </div>
  );
}

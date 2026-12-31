"use client";

import React, { useMemo, useState } from "react";
import ScenarioDrawer from "@/components/ScenarioDrawer";
import RiskCaseDrawer from "@/components/RiskCaseDrawer";
import PageHeader from "@/components/PageHeader";
import { Button, Card, DataTable, DescList, LinkButton, Modal, Tabs, Tag, inputClass, selectClass } from "@/components/ui";
import { DOMAIN_META, SUPPLEMENTAL_SCENARIO_LABEL, catalog, coverageRows, phaseName, scenarioName, seed } from "@/lib/seed";
import { isRetiredSupervisionDomain, isRetiredSupervisionRuleId } from "@/lib/supervision-scope";
import { downloadCsv } from "@/lib/export";
import { useDemoStore } from "@/lib/store";
import type { CatalogIndicator, CatalogScenario } from "@/lib/types";
import { RULE_RUNTIME_LABEL, ruleRuntimeKind, type CatalogRule } from "@/lib/config-catalog";

function ScenarioFormationNote() {
  const [open, setOpen] = useState(false);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const rows = [
    ["识别监管场景", "对照国资委46号令等监管要求，结合同业典型风险事件，识别各业务领域的监管场景。"],
    ["拆解监管子场景", "围绕业务环节、涉及对象和风险表现，将监管场景拆解为可独立判断的具体风险事项。"],
    ["筛选重点场景", "结合集团关注重点、业务相关性、现有管控效果、历史问题及风险影响，确定公司重点监管场景。"],
    ["明确监测范围", "根据现有系统和数据条件，确定可纳入平台监测的事项，明确监测对象、取数口径和异常判定规则。"],
  ];
  return (
    <div>
      <button
        type="button"
        className="inline-flex items-center gap-1 text-[12px] text-brand"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="场景形成说明"
      >
        <span aria-hidden>ⓘ</span>
        场景形成说明
      </button>
      {open && (
        <div className="mt-2 bg-surface border border-line rounded-[8px] px-4 py-3">
          <p className="text-[13px] text-textmain mb-3">业务人员结合监管要求和公司实际，梳理、筛选监管场景，确认后在平台中配置。</p>
          <ol className="space-y-2">
            {rows.map(([title, text], i) => (
              <li key={title} className="flex gap-3">
                <span className="shrink-0 text-[12px] text-white bg-[#105FC0] rounded-[6px] px-2 py-1" style={{ width: `${148 - i * 12}px` }}>{title}</span>
                <span className="text-[13px] text-textsub leading-5">{text}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

/**
 * 场景规则库：投资子场景与监管指标保留附件工作表与行号，
 * 补充监管场景单独标注来源，不伪装为投资底稿原始场景。
 */

export default function ScenarioLibraryPage() {
  const { canAct, catalog: liveCatalog, runtime } = useDemoStore();
  const [tab, setTab] = useState("scenarios");
  const [q, setQ] = useState("");
  const [domainFilter, setDomainFilter] = useState("all");
  const [adoptionFilter, setAdoptionFilter] = useState("all");
  const [scenarioId, setScenarioId] = useState<string | null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [riskId, setRiskId] = useState<string | null>(null);
  const [indicatorSource, setIndicatorSource] = useState<CatalogIndicator | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "graph">("list");
  const [graphFocus, setGraphFocus] = useState<string | null>(null);

  const openScenario = (id: string, withSource = false) => {
    setSourceOpen(withSource);
    setScenarioId(id);
  };

  const supplemental = seed.supplemental_scenarios;

  const catalogRows = useMemo(
    () =>
      liveCatalog.subscenarios.filter((s) => {
        if (isRetiredSupervisionDomain(s.domain)) return false;
        if (domainFilter !== "all" && s.domain !== domainFilter) return false;
        if (adoptionFilter !== "all" && s.execution_mode !== adoptionFilter) return false;
        if (q.trim()) {
          const k = q.trim().toLowerCase();
          return `${s.id}${s.name}`.toLowerCase().includes(k);
        }
        return true;
      }),
    [liveCatalog.subscenarios, domainFilter, adoptionFilter, q],
  );

  const suppRows = useMemo(
    () =>
      supplemental.filter((s) => {
        if (isRetiredSupervisionDomain(s.domain)) return false;
        if (domainFilter !== "all" && s.domain !== domainFilter) return false;
        if (adoptionFilter !== "all" && adoptionFilter !== SUPPLEMENTAL_SCENARIO_LABEL) return false;
        if (q.trim()) {
          const k = q.trim().toLowerCase();
          return `${s.id}${s.name}`.toLowerCase().includes(k);
        }
        return true;
      }),
    [supplemental, domainFilter, adoptionFilter, q],
  );

  const rules = liveCatalog.rules.filter((r) => {
    const sub = liveCatalog.subscenarios.find((s) => s.id === r.primary_subscenario_id);
    if (sub && isRetiredSupervisionDomain(sub.domain)) return false;
    return true;
  });
  const indicators = catalog.indicators.filter((i) => !isRetiredSupervisionDomain(i.domain));
  const domainOptions = Object.values(DOMAIN_META).filter((m) => !isRetiredSupervisionDomain(m.id));
  const scenarioTotal = liveCatalog.subscenarios.filter((s) => !isRetiredSupervisionDomain(s.domain)).length;
  const supplementalTotal = 0;
  const parameterRows = Object.entries(seed.demo_rule_parameters).filter(
    ([k, v]) => typeof v === "object" && v !== null && !isRetiredSupervisionRuleId(k),
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            场景规则库
            <ScenarioFormationNote />
          </span>
        }
      >
        <Tag tone="neutral">
          场景目录版本 {catalog.version}｜{catalog.document_date}
        </Tag>
      </PageHeader>

      <Tabs
        tabs={[
          { id: "scenarios", label: `监管场景（${scenarioTotal + supplementalTotal}）` },
          { id: "indicators", label: `监管指标（${indicators.length}）` },
          { id: "rules", label: `监测规则（${rules.length}）` },
          { id: "params", label: "规则参数与边界" },
        ]}
        value={tab}
        onChange={setTab}
      />

      {(tab === "scenarios" || tab === "supplemental") && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-[240px] max-w-full">
            <input className={inputClass} placeholder="搜索场景ID、名称或原文" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="w-[160px] max-w-full">
            <select className={selectClass} value={domainFilter} onChange={(e) => setDomainFilter(e.target.value)}>
              <option value="all">全部领域</option>
              {domainOptions.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          {tab === "scenarios" && (
            <div className="w-[150px] max-w-full">
              <select className={selectClass} value={adoptionFilter} onChange={(e) => setAdoptionFilter(e.target.value)}>
                <option value="all">全部执行方式</option>
                <option value="structured_automatic">自动监测</option>
                <option value="rule_ai_human">规则辅助人工</option>
                <option value="professional_review_support">专业核查支持</option>
              </select>
            </div>
          )}
          <div className="flex rounded-[6px] border border-line overflow-hidden">
            <button type="button" className={`h-8 px-3 text-[12px] ${viewMode === "list" ? "bg-brand text-white" : "bg-surface text-textsub"}`} onClick={() => setViewMode("list")}>清单</button>
            <button type="button" className={`h-8 px-3 text-[12px] ${viewMode === "graph" ? "bg-brand text-white" : "bg-surface text-textsub"}`} onClick={() => setViewMode("graph")}>关系图</button>
          </div>
          <Button
            disabled={!canAct("business.export") && !canAct("config.export")}
            title={
              canAct("business.export") || canAct("config.export")
                ? "导出当前筛选"
                : "当前身份不能导出"
            }
            onClick={() => {
              if (!canAct("business.export") && !canAct("config.export")) return;
              downloadCsv(
                "监管场景清单.csv",
                ["场景ID", "领域", "监管子场景", "一级监管场景", "执行方式", "主归属阶段", "来源工作表", "来源行号", "关联指标"],
                (tab === "scenarios" ? catalogRows : []).map((s) => [
                  s.id,
                  DOMAIN_META[s.domain as keyof typeof DOMAIN_META]?.label ?? s.domain,
                  s.name,
                  liveCatalog.groups.find((g) => g.id === s.parent_id)?.name ?? s.parent_id,
                  s.execution_mode === "structured_automatic" ? "自动监测" : s.execution_mode === "rule_ai_human" ? "规则辅助人工" : s.execution_mode === "professional_review_support" ? "专业核查支持" : s.execution_mode,
                  phaseName(s.primary_phase_id),
                  "当前配置",
                  "",
                  (catalog.scenarios.find((x) => x.id === s.id)?.indicator_ids ?? []).join("/"),
                ]),
                { title: "监管场景清单", scopeLines: [`版本 ${catalog.version}`, `来源文件 ${catalog.source.filename}`] },
              );
            }}
          >
            导出当前筛选
          </Button>
        </div>
      )}

      {tab === "scenarios" && viewMode === "graph" && (
        <Card title="配置关系图">
          <p className="text-[12px] text-textsub mb-3">按当前配置展示领域、一级场景、子场景、规则和可选指标。只展开选中分支，不展示线下筛选过程。</p>
          <div className="space-y-2">
            {Object.values(DOMAIN_META).filter((m) => !isRetiredSupervisionDomain(m.id) && (domainFilter === "all" || domainFilter === m.id)).map((domain) => {
              const groups = liveCatalog.groups.filter((g) => g.domain === domain.id);
              return (
                <div key={domain.id} className="border border-line rounded-[8px]">
                  <button type="button" className="w-full text-left px-3 py-2 text-[14px] font-medium" onClick={() => setGraphFocus(graphFocus === domain.id ? null : domain.id)}>
                    {domain.label}
                  </button>
                  {graphFocus === domain.id || graphFocus?.startsWith(domain.id) || groups.some((g) => graphFocus === g.id || liveCatalog.subscenarios.some((s) => s.parent_id === g.id && s.id === graphFocus)) ? (
                    <div className="px-3 pb-3 space-y-2">
                      {groups.map((g) => {
                        const visibleIds = new Set(catalogRows.map((row) => row.id));
                        const subs = liveCatalog.subscenarios.filter((s) => s.parent_id === g.id && visibleIds.has(s.id));
                        const openGroup = graphFocus === g.id || subs.some((s) => s.id === graphFocus);
                        return (
                          <div key={g.id} className="pl-3 border-l border-line">
                            <button type="button" className="text-[13px] text-textmain" onClick={() => setGraphFocus(openGroup && graphFocus === g.id ? domain.id : g.id)}>
                              {g.name}
                            </button>
                            {openGroup && subs.map((s) => {
                              const linked = liveCatalog.rules.filter((r) => r.primary_subscenario_id === s.id);
                              const inds = catalog.scenarios.find((x) => x.id === s.id)?.indicator_ids ?? [];
                              return (
                                <div key={s.id} className="pl-3 mt-1">
                                  <button type="button" className="text-[13px] text-brand" onClick={() => { setGraphFocus(s.id); openScenario(s.id); }}>
                                    {s.id} {s.name}
                                  </button>
                                  {graphFocus === s.id && (
                                    <div className="pl-3 mt-1 text-[12px] text-textsub">
                                      <div>关联规则：{linked.length ? linked.map((r) => `${r.id} ${r.published?.version ?? "未发布"}`).join("、") : "无关联规则"}</div>
                                      <div>可选指标：{inds.length ? inds.join("、") : "未设置指标，规则仍可独立运行"}</div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          {graphFocus && (
            <button type="button" className="mt-3 text-[13px] text-brand" onClick={() => setGraphFocus(null)}>回退到领域层</button>
          )}
        </Card>
      )}

      {tab === "scenarios" && viewMode === "list" && (
        <Card title="监管场景">
          <DataTable
            rows={catalogRows}
            rowKey={(s) => s.id}
            onRowClick={(s) => openScenario(s.id)}
            empty="当前筛选条件下没有匹配场景。"
            pageSize={10}
            compactEmpty
            columns={[
              { key: "id", title: "场景ID", width: "96px", nowrap: true, render: (s) => <span className="num">{s.id}</span> },
              { key: "domain", title: "领域", width: "110px", nowrap: true, render: (s) => DOMAIN_META[s.domain as keyof typeof DOMAIN_META]?.label ?? s.domain },
              { key: "name", title: "监管子场景", minWidth: "180px", render: (s) => s.name },
              {
                key: "origin",
                title: "一级监管场景",
                render: (s) => <span className="text-[13px] text-textsub">{liveCatalog.groups.find((g) => g.id === s.parent_id)?.name ?? s.parent_id}</span>,
              },
              {
                key: "adoption",
                title: "执行方式",
                width: "116px",
                render: (s) => <Tag tone="brand">{s.execution_mode === "structured_automatic" ? "自动监测" : s.execution_mode === "rule_ai_human" ? "规则辅助人工" : s.execution_mode === "professional_review_support" ? "专业核查支持" : s.execution_mode}</Tag>,
              },
              { key: "phase", title: "主归属阶段", width: "120px", render: (s) => phaseName(s.primary_phase_id) },
              {
                key: "src",
                title: "来源",
                width: "100px",
                nowrap: true,
                render: (s) => (
                  <LinkButton
                    onClick={(e) => {
                      e.stopPropagation();
                      openScenario(s.id, true);
                    }}
                  >
                    查看依据
                  </LinkButton>
                ),
              },
              {
                key: "kri",
                title: "关联指标",
                width: "120px",
                render: (s) => {
                  const ids = catalog.scenarios.find((x) => x.id === s.id)?.indicator_ids ?? [];
                  return ids.length ? ids.join("、") : <span className="text-textsub">无</span>;
                },
              },
            ]}
          />
        </Card>
      )}

      {false && tab === "scenarios" && viewMode === "list" && (
        <Card title="补充监管场景">
          <DataTable
            rows={suppRows}
            rowKey={(s) => s.id}
            onRowClick={(s) => openScenario(s.id)}
            empty="当前筛选条件下没有匹配场景。"
            pageSize={10}
            compactEmpty
            columns={[
              { key: "id", title: "场景ID", width: "110px", nowrap: true, render: (s) => <span className="num">{s.id}</span> },
              { key: "domain", title: "领域", width: "120px", nowrap: true, render: (s) => (s.domain ? DOMAIN_META[s.domain].label : "—") },
              { key: "name", title: "场景名称", minWidth: "180px", render: (s) => s.scenario_name ?? s.name },
              { key: "rule", title: "对应规则", width: "120px", render: (s) => <span className="num">{s.rule_id ?? "—"}</span> },
              {
                key: "phase",
                title: "主归属阶段",
                width: "130px",
                render: (s) => (s.primary_phase_id ? phaseName(s.primary_phase_id) : "—"),
              },
              {
                key: "assoc",
                title: "关联阶段",
                render: (s) => s.associated_phase_ids?.map((p) => phaseName(p)).join("、") || "—",
              },
              {
                key: "src",
                title: "来源",
                width: "160px",
                nowrap: true,
                render: (s) => (
                  <span className="inline-flex items-center gap-2">
                    <Tag tone="amber">{SUPPLEMENTAL_SCENARIO_LABEL}</Tag>
                    <LinkButton
                      onClick={(e) => {
                        e.stopPropagation();
                        openScenario(s.id, true);
                      }}
                    >
                      查看依据
                    </LinkButton>
                  </span>
                ),
              },
            ]}
          />
        </Card>
      )}

      {tab === "indicators" && (
        <Card title="监管指标">
          <DataTable
            rows={indicators}
            rowKey={(i) => i.id}
            pageSize={10}
            compactEmpty
            columns={[
              { key: "id", title: "指标ID", width: "96px", nowrap: true, render: (i) => <span className="num">{i.id}</span> },
              { key: "domain", title: "领域", width: "110px", nowrap: true, render: (i) => DOMAIN_META[i.domain].label },
              { key: "name", title: "指标名称", minWidth: "200px", render: (i) => i.name },
              { key: "role", title: "展示角色", width: "110px", render: (i) => i.display_role },
              {
                key: "note",
                title: "落地口径说明",
                render: (i) => <span className="text-[13px] text-textsub">{i.implementation_note}</span>,
              },
              {
                key: "param",
                title: "参数状态",
                width: "190px",
                render: (i) => <Tag tone="amber">{i.parameter_status}</Tag>,
              },
              {
                key: "src",
                title: "来源",
                width: "100px",
                nowrap: true,
                render: (i) => (
                  <LinkButton onClick={() => setIndicatorSource(i)}>查看依据</LinkButton>
                ),
              },
            ]}
          />
        </Card>
      )}

      {tab === "rules" && (
        <Card title="监测规则定义">
          <DataTable<CatalogRule>
            rows={rules}
            rowKey={(r) => r.id}
            pageSize={10}
            compactEmpty
            columns={[
              { key: "id", title: "规则ID", width: "116px", nowrap: true, render: (r) => <span className="num">{r.id}</span> },
              { key: "name", title: "规则名称", minWidth: "200px", render: (r) => r.name },
              {
                key: "formula",
                title: "判断逻辑",
                render: (r) => <span className="text-[13px] text-textsub">{r.condition_description || "见规则详情"}</span>,
              },
              {
                key: "ver",
                title: "版本",
                width: "90px",
                render: (r) => r.published?.version ?? "未发布",
              },
              {
                key: "scenes",
                title: "关联场景",
                width: "150px",
                render: (r) => (
                  <button className="num text-brand hover:underline" onClick={() => setScenarioId(r.primary_subscenario_id)}>
                    {r.primary_subscenario_id}
                  </button>
                ),
              },
              {
                key: "run",
                title: "运行能力",
                width: "120px",
                render: (r) => RULE_RUNTIME_LABEL[ruleRuntimeKind(r, liveCatalog.subscenarios.find((s) => s.id === r.primary_subscenario_id))],
              },
              {
                key: "en",
                title: "启用",
                width: "70px",
                render: (r) => (r.enabled ? "是" : "否"),
              },
              {
                key: "last",
                title: "最近执行",
                width: "140px",
                render: (r) => {
                  const last = [...runtime.batches].reverse().find((b) => b.ruleId === r.id && b.kind === "formal");
                  if (!last) return <span className="text-textsub">尚未正式执行</span>;
                  const hits = last.facts.filter((f) => f.outcome === "hit").length;
                  return `${last.businessDate}｜命中 ${hits}`;
                },
              },
            ]}
          />
        </Card>
      )}

      {tab === "params" && (
        <div className="space-y-4">
          <Card title="规则参数">
            <DataTable
              rows={parameterRows}
              rowKey={([k]) => k}
              pageSize={10}
              compactEmpty
              columns={[
                { key: "rule", title: "规则", width: "150px", render: ([k]) => <span className="num">{k}</span> },
                {
                  key: "params",
                  title: "参数",
                  render: ([, v]) => (
                    <span className="text-[13px]">
                      {Object.entries(v as Record<string, unknown>)
                        .filter(([pk]) => pk !== "source" && pk !== "note")
                        .map(([pk, pv]) => `${pk} = ${String(pv)}`)
                        .join("；")}
                    </span>
                  ),
                },
                {
                  key: "source",
                  title: "来源与说明",
                  render: ([, v]) => {
                    const o = v as Record<string, unknown>;
                    const text = [o.source, o.note].filter(Boolean).join("；");
                    return <span className="text-[13px] text-textsub">{text || "—"}</span>;
                  },
                },
              ]}
            />
          </Card>

          <Card title="参数边界与特殊值">
            <DescList
              cols={1}
              items={[
                {
                  label: "预计完工投资",
                  value: (() => {
                    const rule = liveCatalog.rules.find((r) => r.id === "FA-R20-01");
                    const attention = Number(rule?.published?.parameters.attention_eac_ratio_gte ?? 0.95) * 100;
                    const red = Number(rule?.published?.parameters.red_eac_ratio_gt ?? 1) * 100;
                    return `现行生效版本：达到概算 ${attention}% 为关注，超过 ${red}% 为高风险。底稿原文参数另行保留，不替代当前发布版本。`;
                  })(),
                },
                {
                  label: "进度与关键路径",
                  value: "总体进度落后 10 个百分点按“达到”触发；关键路径延期按达到 60 天，边界不一致处列为待确认参数。",
                },
                {
                  label: "投资计划偏差",
                  value: "预计全年投资偏差小于 −5% 或大于 5% 触发，等于 ±5% 不触发本项。",
                },
                {
                  label: "单位与零值",
                  value:
                    "收益率差值单位为百分点，收益金额偏差单位为百分比；计划为 0 但发生投资或支付时不做除法，直接形成计划外核查线索。",
                },
                {
                  label: "工作日历",
                  value: "Demo 使用标记为模拟的周一至周五日历，不宣称已包含实际法定节假日与调休。",
                },
              ]}
            />
          </Card>

          <Card title="场景覆盖候选统计">
            <DescList
              cols={4}
              items={[
                { label: "覆盖候选行数", value: <span className="num">{coverageRows.length}</span> },
                {
                  label: "已完成监测行数",
                  value: (
                    <span className="num">
                      {coverageRows.filter((r) => r.status === "evaluated_hit" || r.status === "evaluated_clear").length}
                    </span>
                  ),
                },
                {
                  label: "有效命中行数",
                  value: <span className="num">{coverageRows.filter((r) => r.status === "evaluated_hit").length}</span>,
                },
                {
                  label: "涉及场景数",
                  value: <span className="num">{new Set(coverageRows.map((r) => r.scenario_id)).size}</span>,
                },
              ]}
            />
          </Card>
        </div>
      )}

      <ScenarioDrawer
        scenarioId={scenarioId}
        sourceOpen={sourceOpen}
        onClose={() => {
          setScenarioId(null);
          setSourceOpen(false);
        }}
        onOpenRisk={(id) => {
          setScenarioId(null);
          setSourceOpen(false);
          setRiskId(id);
        }}
      />
      <Modal
        open={Boolean(indicatorSource)}
        onClose={() => setIndicatorSource(null)}
        title={indicatorSource ? `${indicatorSource.id} ${indicatorSource.name}` : "查看依据"}
      >
        {indicatorSource && (
          <DescList
            cols={1}
            items={[
              { label: "来源引用", value: <span className="num">{indicatorSource.source_references.join("；")}</span> },
              {
                label: "原文",
                value: (
                  <div className="space-y-2 whitespace-pre-wrap text-[13px] text-textmain">
                    {indicatorSource.source_blocks.map((b, i) => (
                      <p key={i}>{b}</p>
                    ))}
                  </div>
                ),
              },
            ]}
          />
        )}
      </Modal>
      <RiskCaseDrawer riskId={riskId} onClose={() => setRiskId(null)} sourceLabel={`场景规则库${scenarioId ? `·${scenarioName(scenarioId)}` : ""}`} />
    </div>
  );
}

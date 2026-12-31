"use client";

import React, { useMemo, useState } from "react";
import { Button, Card, Field, Notice, inputClass } from "@/components/ui";
import { emptyIsolated } from "@/lib/runtime-model";
import { ruleRuntimeKind } from "@/lib/config-catalog";
import { useDemoStore } from "@/lib/store";

export default function MonitorOps() {
  const { runtime, businessDate, setBusinessDate, saveIsolated, runMonitor, checkReminders, catalog, filters, setFilters, canAct } = useDemoStore();
  const [flash, setFlash] = useState<string | null>(null);
  const [eac, setEac] = useState("9600");
  const [budget, setBudget] = useState("10000");
  const [eacComplete, setEacComplete] = useState(true);
  const [holdingC, setHoldingC] = useState("60.02");
  const [holdingDate, setHoldingDate] = useState("2026-01-01");
  const [routeId, setRouteId] = useState("ROUTE-R1");
  const [eventValid, setEventValid] = useState(true);
  const [exposureOpen, setExposureOpen] = useState(true);
  const [ruleId, setRuleId] = useState("FA-R20-01");
  const canRun = canAct("config.data.rerun") || canAct("config.rules.publish") || canAct("config.test") || canAct("config.rules.edit");

  const isolated = runtime.isolated ?? emptyIsolated();
  const executableRules = useMemo(
    () => catalog.rules.filter((r) => ruleRuntimeKind(r, catalog.subscenarios.find((s) => s.id === r.primary_subscenario_id)) === "executable"),
    [catalog.rules, catalog.subscenarios],
  );

  const upsertProject = () => {
    const budgetValue = budget.trim() === "" ? null : Number(budget);
    const eacValue = eac.trim() === "" ? null : Number(eac);
    saveIsolated({
      ...isolated,
      projects: [
        ...isolated.projects.filter((p) => p.id !== "TEST-FA-9600"),
        {
          id: "TEST-FA-9600",
          name: "隔离测试投资项目",
          owner_org_id: "ORG-TEST",
          effective_approved_budget: budgetValue,
          eac: eacValue,
          eac_complete: eacComplete && eacValue != null,
          budget_version_valid: budgetValue != null && budgetValue > 0,
        },
      ],
    });
    setFlash("已写入隔离测试项目。原始样例未被改写。");
  };

  const run = (kind: "trial" | "formal", id: string, batch: string) => {
    const rule = catalog.rules.find((r) => r.id === id);
    if (!rule) {
      setFlash("未找到规则。");
      return;
    }
    const sub = catalog.subscenarios.find((s) => s.id === rule.primary_subscenario_id);
    const res = runMonitor({
      ruleId: rule.id,
      ruleName: rule.name,
      params: kind === "trial" ? rule.draft_parameters : (rule.published?.parameters ?? rule.draft_parameters),
      ruleVersion: rule.published?.version ?? rule.version_id,
      published: Boolean(rule.published),
      enabled: rule.enabled,
      kind,
      orgId: "ORG-TEST",
      periodStart: filters.periodStart,
      periodEnd: filters.periodEnd,
      sourceBatchId: batch,
      scenarioId: rule.primary_subscenario_id,
      domain: (sub?.domain as "FA") ?? "FA",
      template: rule.executable_template ?? (typeof rule.draft_parameters.executable_template === "string" ? rule.draft_parameters.executable_template : undefined),
    });
    setFlash(res.message);
  };

  return (
    <Card title="监测运行与隔离测试数据">
      <p className="text-[13px] text-textsub mb-3">
        业务日期与历史查询截至日分开。当前办理生效日 {businessDate}。试算不写正式预警。正式运行读取已发布版本。本页为本地模拟，关闭浏览器后不会继续后台调度。
      </p>
      {flash && <Notice tone="brand">{flash}</Notice>}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
        <Field label="办理生效日">
          <input
            className={inputClass}
            type="date"
            value={businessDate}
            onChange={(e) => {
              setBusinessDate(e.target.value);
              if (filters.asOf === businessDate) setFilters({ asOf: e.target.value });
            }}
          />
        </Field>
        <Field label="测试项目批准概算（万元）">
          <input className={inputClass} value={budget} onChange={(e) => setBudget(e.target.value)} />
        </Field>
        <Field label="测试项目预计完工投资（万元）">
          <input className={inputClass} value={eac} onChange={(e) => setEac(e.target.value)} />
        </Field>
        <Field label="完工预测是否完整">
          <select className={inputClass} value={eacComplete ? "yes" : "no"} onChange={(e) => setEacComplete(e.target.value === "yes")}>
            <option value="yes">完整</option>
            <option value="no">不完整</option>
          </select>
        </Field>
        <Field label="执行规则">
          <select className={inputClass} data-testid="monitor-rule-select" value={ruleId} onChange={(e) => setRuleId(e.target.value)}>
            {executableRules.map((r) => (
              <option key={r.id} value={r.id}>{r.id} {r.name}</option>
            ))}
          </select>
        </Field>
        <Field label="临期提醒天数">
          <input className={inputClass} value={runtime.reminderPolicy.upcomingDays} readOnly />
        </Field>
      </div>
      <div className="flex flex-wrap gap-2 mt-3">
        <Button disabled={!canRun} onClick={upsertProject}>保存隔离测试项目</Button>
        <Button disabled={!canRun} onClick={() => run("trial", ruleId, `ISO-TRIAL-${Date.now()}`)}>试算所选规则</Button>
        <Button disabled={!canRun} onClick={() => run("formal", ruleId, `ISO-${ruleId}-${eac}-${budget}-${runtime.batches.length}`)}>正式运行所选规则</Button>
        <Button disabled={!canRun} onClick={() => {
          saveIsolated({
            ...isolated,
            payments: [
              { id: "TEST-PAY-A", voucher_id: "V-TEST-A", payer_org_id: "ORG-TEST", counterparty_id: "CP-TEST", amount_wan_cny: 500, currency: "CNY", contract_id: "HT-A", obligation_id: "OB-A", date: businessDate, direction: "outflow" },
              { id: "TEST-PAY-B", voucher_id: "V-TEST-B", payer_org_id: "ORG-TEST", counterparty_id: "CP-TEST", amount_wan_cny: 500, currency: "CNY", contract_id: "HT-B", obligation_id: "OB-B", date: businessDate, direction: "outflow" },
            ],
          });
          setFlash("已写入两笔独立支付。可运行疑似重复付款规则。");
        }}>写入重复付款测试凭证</Button>
        <Button disabled={!canRun} onClick={() => {
          saveIsolated({
            ...isolated,
            payments: [
              ...(isolated.payments ?? []),
              { id: "TEST-PAY-A-COPY", voucher_id: "V-TEST-A", payer_org_id: "ORG-TEST", counterparty_id: "CP-TEST", amount_wan_cny: 500, currency: "CNY", contract_id: "HT-A", obligation_id: "OB-A", date: businessDate, direction: "outflow" },
            ],
          });
          setFlash("已重复导入同一凭证。同一凭证不应形成第二笔支付。");
        }}>重复导入同一凭证</Button>
        <Button disabled={!canRun} onClick={() => {
          saveIsolated({
            ...isolated,
            holdings: [
              { id: "H1", investor_id: "LE-TEST", investee_id: "JV-TEST", source_type: "批准", pct: 60, effective_date: "2026-01-01", snapshot_date: businessDate, owner_org_id: "ORG-TEST" },
              { id: "H2", investor_id: "LE-TEST", investee_id: "JV-TEST", source_type: "工商", pct: 60, effective_date: "2026-01-01", snapshot_date: businessDate, owner_org_id: "ORG-TEST" },
              { id: "H3", investor_id: "LE-TEST", investee_id: "JV-TEST", source_type: "台账", pct: Number(holdingC), effective_date: holdingDate, snapshot_date: businessDate, owner_org_id: "ORG-TEST" },
            ],
          });
          setFlash("已写入产权比对来源。");
        }}>写入产权比对测试数据</Button>
        <Button disabled={!canRun} onClick={() => {
          saveIsolated({
            ...isolated,
            events: [{ id: "EVT-TEST", title: "测试航线事件", event_date: businessDate, valid_from: businessDate, valid_to: eventValid ? null : "2026-01-01", route_ids: ["ROUTE-R1"], status: eventValid ? "持续关注" : "已结束" }],
            projectRoutes: [{ id: "TEST-OV-P1", name: "隔离境外项目", owner_org_id: "ORG-TEST", route_ids: [routeId] }],
            exposures: [{ id: "EXP-TEST", project_id: "TEST-OV-P1", event_id: "EVT-TEST", route_id: routeId, status: exposureOpen ? "open" : "ended", ended: !exposureOpen }],
          });
          setFlash("已写入国际事件测试数据。");
        }}>写入国际事件测试数据</Button>
        <Button disabled={!canRun} onClick={() => { checkReminders(); setFlash("已按当前办理生效日检查临期、到期和逾期提醒。同一周期不会重复发送。"); }}>检查到期任务</Button>
        <Button
          disabled={!canRun}
          onClick={() => {
            saveIsolated({
              ...isolated,
              holdings: ["批准", "工商", "台账"].map((source_type, i) => ({
                id: `H-TEST-${i}`,
                source_type,
                investor_id: "LE-TEST",
                investee_id: "JV-TEST",
                owner_org_id: "ORG-TEST",
                effective_date: holdingDate,
                snapshot_date: businessDate,
                pct: i === 2 ? Number(holdingC) : 60,
              })),
            });
            setFlash("已保存产权测试数据。");
          }}
        >
          保存产权测试数据
        </Button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
        <Field label="台账持股比例">
          <input className={inputClass} value={holdingC} onChange={(e) => setHoldingC(e.target.value)} />
        </Field>
        <Field label="台账有效日">
          <input className={inputClass} value={holdingDate} onChange={(e) => setHoldingDate(e.target.value)} />
        </Field>
        <Field label="项目航线">
          <select className={inputClass} value={routeId} onChange={(e) => setRouteId(e.target.value)}>
            <option value="ROUTE-R1">ROUTE-R1</option>
            <option value="ROUTE-R2">ROUTE-R2</option>
          </select>
        </Field>
        <Field label="事件是否在影响期">
          <select className={inputClass} value={eventValid ? "yes" : "no"} onChange={(e) => setEventValid(e.target.value === "yes")}>
            <option value="yes">有效</option>
            <option value="no">已失效</option>
          </select>
        </Field>
        <Field label="敞口是否存续">
          <select className={inputClass} value={exposureOpen ? "yes" : "no"} onChange={(e) => setExposureOpen(e.target.value === "yes")}>
            <option value="yes">存续</option>
            <option value="no">已结束</option>
          </select>
        </Field>
      </div>
      <div className="mt-3 text-[12px] text-textsub">
        已记录批次 {runtime.batches.length} 个，预警 {runtime.alerts.length} 条，待办 {runtime.todos.filter((t) => t.status === "open").length} 条，消息 {runtime.messages.length} 条。
      </div>
      {runtime.batches.slice(-5).reverse().map((b) => (
        <div key={b.id} className="mt-2 text-[12px] text-textmain border border-line rounded-[8px] px-3 py-2">
          {b.id}｜{b.kind === "trial" ? "试算" : "正式"}｜{b.ruleId} {b.ruleVersion}｜命中 {b.facts.filter((f) => f.outcome === "hit").length}｜新增事项 {b.createdRiskIds.join("、") || "无"}
          <div className="text-textsub mt-1">{b.facts.slice(0, 4).map((f) => `${f.objectId} ${f.outcome} ${f.reason}`).join("；")}</div>
        </div>
      ))}
    </Card>
  );
}

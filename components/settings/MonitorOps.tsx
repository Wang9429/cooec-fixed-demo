"use client";

import React, { useState } from "react";
import { Button, Card, Field, Notice, inputClass } from "@/components/ui";
import { emptyIsolated } from "@/lib/runtime-model";
import { useDemoStore } from "@/lib/store";

export default function MonitorOps() {
  const { runtime, businessDate, setBusinessDate, saveIsolated, runMonitor, checkReminders, catalog, filters, canAct } = useDemoStore();
  const [flash, setFlash] = useState<string | null>(null);
  const [eac, setEac] = useState("9600");
  const [budget, setBudget] = useState("10000");
  const canRun = canAct("config.data.rerun") || canAct("config.rules.publish") || canAct("config.test") || canAct("config.rules.edit");

  const isolated = runtime.isolated ?? emptyIsolated();

  const upsertProject = () => {
    const next = {
      ...isolated,
      projects: [
        ...isolated.projects.filter((p) => p.id !== "TEST-FA-9600"),
        {
          id: "TEST-FA-9600",
          name: "隔离测试投资项目",
          owner_org_id: "ORG-TEST",
          effective_approved_budget: budget === "" ? null : Number(budget),
          eac: eac === "" ? null : Number(eac),
          eac_complete: eac !== "",
          budget_version_valid: budget !== "" && Number(budget) > 0,
        },
      ],
    };
    saveIsolated(next);
    setFlash("已写入隔离测试项目。原始样例未被改写。");
  };

  const run = (kind: "trial" | "formal", ruleId: string, batch: string) => {
    const rule = catalog.rules.find((r) => r.id === ruleId);
    if (!rule) {
      setFlash("未找到规则。");
      return;
    }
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
      domain: "FA",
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
          <input className={inputClass} type="date" value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} />
        </Field>
        <Field label="测试项目批准概算（万元）">
          <input className={inputClass} value={budget} onChange={(e) => setBudget(e.target.value)} />
        </Field>
        <Field label="测试项目预计完工投资（万元）">
          <input className={inputClass} value={eac} onChange={(e) => setEac(e.target.value)} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-2 mt-3">
        <Button disabled={!canRun} onClick={upsertProject}>保存隔离测试项目</Button>
        <Button disabled={!canRun} onClick={() => run("trial", "FA-R20-01", `ISO-TRIAL-${Date.now()}`)}>试算超概规则</Button>
        <Button disabled={!canRun} onClick={() => run("formal", "FA-R20-01", `ISO-FA-${eac}-${budget}-${runtime.batches.length}`)}>正式运行超概规则</Button>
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
        <Button disabled={!canRun} onClick={() => run("formal", "CASH-R05", `ISO-CASH-${runtime.batches.length}`)}>正式运行重复付款规则</Button>
        <Button disabled={!canRun} onClick={() => {
          saveIsolated({
            ...isolated,
            holdings: [
              { id: "H1", investor_id: "LE-TEST", investee_id: "JV-TEST", source_type: "批准", pct: 60, effective_date: "2026-01-01", snapshot_date: businessDate, owner_org_id: "ORG-TEST" },
              { id: "H2", investor_id: "LE-TEST", investee_id: "JV-TEST", source_type: "工商", pct: 60, effective_date: "2026-01-01", snapshot_date: businessDate, owner_org_id: "ORG-TEST" },
              { id: "H3", investor_id: "LE-TEST", investee_id: "JV-TEST", source_type: "台账", pct: 60.02, effective_date: "2026-01-01", snapshot_date: businessDate, owner_org_id: "ORG-TEST" },
            ],
          });
          setFlash("已写入产权比对来源。");
        }}>写入产权比对测试数据</Button>
        <Button disabled={!canRun} onClick={() => run("formal", "PTY-R01", `ISO-PTY-${runtime.batches.length}`)}>正式运行产权一致性规则</Button>
        <Button disabled={!canRun} onClick={() => {
          saveIsolated({
            ...isolated,
            events: [{ id: "EVT-TEST", title: "测试航线事件", event_date: businessDate, valid_from: businessDate, valid_to: null, route_ids: ["ROUTE-R1"], status: "持续关注" }],
            projectRoutes: [{ id: "TEST-OV-P1", name: "隔离境外项目", owner_org_id: "ORG-TEST", route_ids: ["ROUTE-R1"] }],
            exposures: [{ id: "EXP-TEST", project_id: "TEST-OV-P1", event_id: "EVT-TEST", route_id: "ROUTE-R1", status: "open", ended: false }],
          });
          setFlash("已写入国际事件测试数据。");
        }}>写入国际事件测试数据</Button>
        <Button disabled={!canRun} onClick={() => run("formal", "INT-R01", `ISO-INT-${runtime.batches.length}`)}>正式运行国际事件规则</Button>
        <Button disabled={!canRun} onClick={() => { checkReminders(); setFlash("已按当前办理生效日检查临期、到期和逾期提醒。同一周期不会重复发送。"); }}>检查到期任务</Button>
      </div>
      <div className="mt-3 text-[12px] text-textsub">
        已记录批次 {runtime.batches.length} 个，预警 {runtime.alerts.length} 条，待办 {runtime.todos.filter((t) => t.status === "open").length} 条，消息 {runtime.messages.length} 条。
      </div>
      {runtime.batches.slice(-3).reverse().map((b) => (
        <div key={b.id} className="mt-2 text-[12px] text-textmain border border-line rounded-[8px] px-3 py-2">
          {b.id}｜{b.kind === "trial" ? "试算" : "正式"}｜{b.ruleId} {b.ruleVersion}｜命中 {b.facts.filter((f) => f.outcome === "hit").length}｜新增事项 {b.createdRiskIds.join("、") || "无"}
          <div className="text-textsub mt-1">{b.facts.slice(0, 4).map((f) => `${f.objectId} ${f.outcome} ${f.reason}`).join("；")}</div>
        </div>
      ))}
    </Card>
  );
}

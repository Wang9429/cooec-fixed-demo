"use client";

import React, { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore } from "react";
import { AS_OF, DEFAULT_PERIOD, seed } from "./seed";
import { applyCaseAction, type ActionInput, type ActionKind } from "./case-workflow";
import { riskAtAsOf } from "./risks";
import type { CaseAction, RiskCase } from "./types";
import { isolatedDataFingerprint, resolveRunParams, sourceBatchIdFor } from "./monitor-run";
import { can, canCaseAction, config, defaultOrgFor, initialUserId, riskVisible, userById, type ConfigUser } from "./config";
import type { CatalogRule, RuleVersion } from "./config-catalog";
import {
  extractCatalog,
  hydrateCatalog,
  isTrialRulePublished,
  migrateConfigUsers,
  trialPctFromCatalog,
  type CatalogPersist,
} from "./config-catalog";
import { syncLiveFromCatalog } from "./live-config";
import { emptyRuntime, type IsolatedDataset, type RuntimeState } from "./runtime-model";
import { syncRuntime } from "./runtime-live";
import { checkDueReminders, seedBaselineTodos, syncTodosAfterAction, trialOrRun, type RunRequest } from "./monitoring-runtime";
import { templateFromParams, templateOfRule } from "./rule-engine";

/**
 * 本地业务与配置状态：首次从种子复制，刷新保留修改。
 * 重置业务办理状态与重置配置分开；办理后各领域与总览同步。
 */

const STORAGE_KEY = "cnooc-supervision-business-v16";
const CONFIG_KEY = "cnooc-supervision-config-v16";

export type RoleId = string;

export const ROLES: { id: RoleId; name: string; scopeNote: string; canHandle: boolean; canVerify: boolean }[] = [
  { id: "ROLE-HQ-VIEW", name: "总部查看人员", scopeNote: "总部授权范围只读", canHandle: false, canVerify: false },
  { id: "ROLE-HQ-SUPERVISE", name: "总部监管人员", scopeNote: "总部授权范围；可核查与复核", canHandle: true, canVerify: true },
  { id: "ROLE-UNIT", name: "单位管理人员", scopeNote: "本单位授权范围；可核查并提交整改", canHandle: true, canVerify: false },
  { id: "ROLE-PROJECT", name: "项目经办人员", scopeNote: "授权对象；可补充整改进展", canHandle: true, canVerify: false },
  { id: "ROLE-SYSTEM-ADMIN", name: "系统配置管理员", scopeNote: "配置维护，不自动拥有业务数据", canHandle: false, canVerify: false },
];

export interface GlobalFilters {
  orgId: string;
  includeChildren: boolean;
  periodStart: string;
  periodEnd: string;
  asOf: string;
}

export interface UrgeRecord {
  id: string;
  riskId: string;
  actor: string;
  note: string;
  effective_date: string;
  recorded_at: string;
}

export interface ImportBatch {
  id: string;
  template: string;
  recorded_at: string;
  effective_date: string;
  validRows: number;
  errorRows: number;
  note: string;
}

export interface AdoptedMaterial {
  id: string;
  riskId: string;
  materialId: string;
  title: string;
  actorUserId: string;
  actorName: string;
  note: string;
  effective_date: string;
  recorded_at: string;
}

interface PersistedState {
  risks: RiskCase[];
  actions: CaseAction[];
  urges: UrgeRecord[];
  imports: ImportBatch[];
  adoptedMaterials: AdoptedMaterial[];
  role: RoleId;
  userId: string;
  runtime: RuntimeState;
}

interface ConfigPersist {
  users: ConfigUser[];
  eacTrialPct: number;
  publishedTrial: boolean;
  catalog: CatalogPersist;
}

interface StoreValue extends PersistedState {
  filters: GlobalFilters;
  setFilters: (f: Partial<GlobalFilters>) => void;
  setRole: (r: RoleId) => void;
  setUserId: (id: string) => void;
  user: ConfigUser | undefined;
  saveError: string | null;
  dirty: boolean;
  resetDemo: () => void;
  resetBusiness: () => void;
  resetConfig: () => void;
  act: (input: ActionInput) => { ok: boolean; message: string };
  addUrge: (riskId: string, note: string) => void;
  addImportBatch: (b: Omit<ImportBatch, "id" | "recorded_at" | "effective_date">) => void;
  adoptMaterial: (input: Omit<AdoptedMaterial, "id" | "recorded_at" | "effective_date">) => void;
  riskById: (id: string) => RiskCase | undefined;
  actionsFor: (id: string) => CaseAction[];
  materialsFor: (riskId: string) => AdoptedMaterial[];
  canAct: (action: string) => boolean;
  canCase: (kind: string) => boolean;
  runtime: RuntimeState;
  businessDate: string;
  setBusinessDate: (date: string) => void;
  saveIsolated: (data: IsolatedDataset) => void;
  runMonitor: (input: Omit<RunRequest, "actor" | "users">) => { ok: boolean; message: string; batchId?: string };
  markMessageRead: (id: string) => void;
  markAllMessagesRead: () => void;
  checkReminders: () => void;
  eacTrialPct: number;
  setEacTrialPct: (n: number) => void;
  publishedTrial: boolean;
  publishTrial: () => void;
  configUsers: ConfigUser[];
  saveConfigUsers: (users: ConfigUser[]) => void;
  catalog: CatalogPersist;
  saveCatalog: (catalog: CatalogPersist, action: string) => boolean;
}

export type { ActionInput, ActionKind };

const StoreContext = createContext<StoreValue | null>(null);

function initialState(): PersistedState {
  return {
    risks: JSON.parse(JSON.stringify(seed.risk_cases)) as RiskCase[],
    actions: JSON.parse(JSON.stringify(seed.case_actions)) as CaseAction[],
    urges: [],
    imports: [],
    adoptedMaterials: [],
    role: "ROLE-HQ-SUPERVISE",
    userId: initialUserId,
    runtime: seedBaselineTodos(emptyRuntime(AS_OF), JSON.parse(JSON.stringify(seed.risk_cases)) as RiskCase[], config.users),
  };
}

function initialConfig(): ConfigPersist {
  const catalog = extractCatalog();
  return {
    users: migrateConfigUsers(JSON.parse(JSON.stringify(config.users)) as ConfigUser[]),
    eacTrialPct: trialPctFromCatalog(catalog, config.rule_editor.new_rule_example.parameters.deviation_gt_pct),
    publishedTrial: false,
    catalog,
  };
}

const applyAction = applyCaseAction;

function publishedVersionAt(rule: CatalogRule | undefined, businessDate: string): RuleVersion | null {
  if (!rule) return null;
  const versions = [...(rule.versions ?? [])]
    .filter((v) => v.effective_date <= businessDate)
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date) || a.at.localeCompare(b.at));
  if (versions.length) return versions[versions.length - 1];
  if (rule.published && rule.published.effective_date <= businessDate) return rule.published;
  return null;
}

/**
 * 业务状态放在模块级外部存储中，通过 useSyncExternalStore 订阅：
 * 服务端渲染与客户端首帧都使用种子快照，读取 localStorage 在订阅时完成，
 * 因此既不会产生水合不一致，也不需要在 effect 里同步 setState。
 */
interface Snapshot {
  state: PersistedState;
  config: ConfigPersist;
  dirty: boolean;
  saveError: string | null;
}

const SERVER_SNAPSHOT: Snapshot = { state: initialState(), config: initialConfig(), dirty: false, saveError: null };
syncRuntime(SERVER_SNAPSHOT.state.runtime);
let snapshot: Snapshot = SERVER_SNAPSHOT;
let storageChecked = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function update(patch: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...patch };
  emit();
}

function readStorage() {
  if (storageChecked) return;
  storageChecked = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedState;
      if (parsed?.risks?.length) {
        if (!parsed.userId) parsed.userId = initialUserId;
        if (!parsed.role) parsed.role = "ROLE-HQ-SUPERVISE";
        if (!parsed.adoptedMaterials) parsed.adoptedMaterials = [];
        if (!parsed.runtime) parsed.runtime = emptyRuntime(AS_OF);
        parsed.runtime = seedBaselineTodos(parsed.runtime, parsed.risks, config.users);
        syncRuntime(parsed.runtime);
        const known = new Set(parsed.risks.map((r) => r.id));
        for (const r of seed.risk_cases) {
          if (!known.has(r.id)) parsed.risks.push(JSON.parse(JSON.stringify(r)) as RiskCase);
        }
        const r07 = parsed.risks.find((r) => r.id === "R07");
        if (r07 && !r07.scenario_ids.includes("CASH2-S039")) r07.scenario_ids = [...r07.scenario_ids, "CASH2-S039"];
        const knownAct = new Set(parsed.actions.map((a) => a.id));
        for (const a of seed.case_actions) {
          if (!knownAct.has(a.id)) parsed.actions.push(JSON.parse(JSON.stringify(a)) as CaseAction);
        }
        update({ state: parsed, dirty: true });
      }
    }
    const cfg = window.localStorage.getItem(CONFIG_KEY);
    if (cfg) {
      const parsed = JSON.parse(cfg) as Partial<ConfigPersist> & { users?: ConfigUser[] };
      if (parsed?.users?.length) {
        const catalog = hydrateCatalog(parsed.catalog);
        const trialId = config.rule_editor.new_rule_example.id;
        const trial = catalog.rules.find((r) => r.id === trialId);
        if (parsed.publishedTrial && trial && !trial.published) {
          const published = {
            version: "V1",
            at: new Date().toISOString(),
            operator: "历史发布记录",
            scope: "授权范围内固定资产投资项目",
            effective_date: "2026-06-30",
            parameters: { deviation_gt_pct: parsed.eacTrialPct ?? 10 },
          };
          trial.published = published;
          trial.versions = [published];
          trial.status = "published";
          trial.enabled = true;
          trial.version_id = published.version;
        }
        const next: ConfigPersist = {
          users: migrateConfigUsers(parsed.users),
          eacTrialPct: trialPctFromCatalog(catalog, parsed.eacTrialPct ?? 10),
          publishedTrial: isTrialRulePublished(catalog) || Boolean(parsed.publishedTrial),
          catalog,
        };
        syncLiveFromCatalog(catalog);
        update({ config: next });
        try {
          const serialized = JSON.stringify(next);
          if (serialized !== cfg) window.localStorage.setItem(CONFIG_KEY, serialized);
        } catch {
          update({ saveError: "配置迁移后保存失败，本次刷新仍按已迁移结果展示。" });
        }
      }
    }
  } catch {
    update({ saveError: "本地状态读取失败，已使用种子数据。" });
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  readStorage();
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => snapshot;
const getServerSnapshot = () => SERVER_SNAPSHOT;

function writeState(next: PersistedState, dirty = true) {
  if (!next.runtime) next = { ...next, runtime: emptyRuntime(AS_OF) };
  syncRuntime(next.runtime);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    update({ state: next, dirty, saveError: null });
  } catch {
    update({ state: next, dirty, saveError: "业务办理状态保存失败，本次修改仅在当前页面有效。" });
  }
}

function writeConfig(next: ConfigPersist) {
  const catalog = hydrateCatalog(next.catalog);
  const normalized: ConfigPersist = {
    ...next,
    catalog,
    eacTrialPct: trialPctFromCatalog(catalog, next.eacTrialPct),
    publishedTrial: isTrialRulePublished(catalog),
  };
  syncLiveFromCatalog(catalog);
  try {
    window.localStorage.setItem(CONFIG_KEY, JSON.stringify(normalized));
    update({ config: normalized, saveError: null });
  } catch {
    update({ config: normalized, saveError: "配置保存失败，本次修改仅在当前页面有效。" });
  }
}

function clearBusiness() {
  storageChecked = true;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    update({ state: initialState(), dirty: false, saveError: null });
  } catch {
    update({ state: initialState(), dirty: false, saveError: "业务办理状态清除失败。" });
  }
}

function clearConfig() {
  try {
    window.localStorage.removeItem(CONFIG_KEY);
    const next = initialConfig();
    syncLiveFromCatalog(next.catalog);
    update({ config: next, saveError: null });
  } catch {
    const next = initialConfig();
    syncLiveFromCatalog(next.catalog);
    update({ config: next, saveError: "配置清除失败。" });
  }
}

const DEFAULT_FILTERS: GlobalFilters = {
  orgId: "ORG-HQ",
  includeChildren: true,
  periodStart: DEFAULT_PERIOD.start,
  periodEnd: DEFAULT_PERIOD.end,
  asOf: AS_OF,
};

export function DemoStoreProvider({ children }: { children: React.ReactNode }) {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [filters, setFiltersState] = useState<GlobalFilters>(DEFAULT_FILTERS);
  React.useEffect(() => {
    try {
      const raw = sessionStorage.getItem("cnooc-supervision-filters-v16");
      if (raw) setFiltersState({ ...DEFAULT_FILTERS, ...JSON.parse(raw) });
    } catch {
      /* 会话筛选不可用时保持默认范围 */
    }
  }, []);

  const user = snap.config.users.find((u) => u.id === snap.state.userId) ?? userById(snap.state.userId);

  const act = useCallback(
    (input: ActionInput) => {
      if (!canCaseAction(user, input.kind)) return { ok: false, message: "当前身份无权办理该节点。" };
      const cur = snapshot.state;
      if (filters.asOf !== cur.runtime.businessDate) {
        return { ok: false, message: "当前查看的是历史截至日，不能改写过去。请先返回当前办理。" };
      }
      const before = cur.risks.find((r) => r.id === input.riskId);
      if (!before) return { ok: false, message: "未找到事项。" };
      if (input.kind === "claim" && before.assignee_user_id && before.assignee_user_id !== user?.id && before.status === "investigating") {
        return { ok: false, message: "该事项已被其他人员认领，不能重复认领。" };
      }
      if (input.kind === "confirm_rectification") {
        const rectifier = snapshot.config.users.find((u) => u.id === input.assigneeUserId);
        if (!input.assigneeUserId || !rectifier || !riskVisible(rectifier, before) || !canCaseAction(rectifier, "submit_rectification")) {
          return { ok: false, message: "所选整改责任人无权查看或办理该事项，未生成待办。请改派有权人员。" };
        }
      }
      const res = applyAction(cur.risks, cur.actions, input, cur.runtime.businessDate);
      const updated = res.risks.find((r) => r.id === input.riskId);
      if (!updated || (updated.status === before.status && updated.assignee_user_id === before.assignee_user_id && input.kind !== "continue_tracking" && input.kind !== "assign")) {
        return { ok: false, message: "当前状态不允许该操作，或必填条件未满足。" };
      }
      const runtime = syncTodosAfterAction(cur.runtime, updated, snapshot.config.users, cur.runtime.businessDate, input.kind);
      writeState({ ...cur, ...res, runtime });
      return { ok: true, message: "办理成功。" };
    },
    [filters.asOf, user],
  );

  const addUrge = useCallback(
    (riskId: string, note: string) => {
      if (!canCaseAction(user, "urge")) return;
      const rec: UrgeRecord = {
        id: `URGE-${riskId}-${Date.now()}`,
        riskId,
        actor: user?.name ?? "监管人员",
        note,
        effective_date: filters.asOf,
        recorded_at: new Date().toISOString(),
      };
      writeState({ ...snapshot.state, urges: [...snapshot.state.urges, rec] });
    },
    [filters.asOf, user],
  );

  const addImportBatch = useCallback(
    (b: Omit<ImportBatch, "id" | "recorded_at" | "effective_date">) => {
      if (!can(user, "config.import") && !can(user, "config.data.validate")) return;
      const rec: ImportBatch = {
        ...b,
        id: `IMP-${Date.now()}`,
        recorded_at: new Date().toISOString(),
        effective_date: filters.asOf,
      };
      writeState({ ...snapshot.state, imports: [...snapshot.state.imports, rec] });
    },
    [filters.asOf, user],
  );

  const adoptMaterial = useCallback(
    (input: Omit<AdoptedMaterial, "id" | "recorded_at" | "effective_date">) => {
      const verify = /VERIFY|复核/.test(input.materialId + input.title);
      if (!canCaseAction(user, verify ? "adopt_verification" : "adopt_rectification")) return;
      const rec: AdoptedMaterial = {
        ...input,
        id: `MAT-ADOPT-${input.materialId}-${Date.now()}`,
        effective_date: filters.asOf,
        recorded_at: new Date().toISOString(),
      };
      writeState({ ...snapshot.state, adoptedMaterials: [...(snapshot.state.adoptedMaterials ?? []), rec] });
    },
    [filters.asOf, user],
  );

  const resetBusiness = useCallback(() => {
    if (!can(user, "config.reset") && !can(user, "config.data.rerun")) return;
    const uid = snapshot.state.userId;
    clearBusiness();
    writeState({ ...initialState(), userId: uid }, false);
    const u = snapshot.config.users.find((x) => x.id === uid);
    setFiltersState({ ...DEFAULT_FILTERS, ...defaultOrgFor(u) });
  }, [user]);

  const resetConfig = useCallback(() => {
    if (!can(user, "config.reset")) return;
    clearConfig();
  }, [user]);

  const resetDemo = useCallback(() => {
    resetBusiness();
  }, [resetBusiness]);

  const setFilters = useCallback((f: Partial<GlobalFilters>) => {
    setFiltersState((cur) => {
      const next = { ...cur, ...f };
      try {
        sessionStorage.setItem("cnooc-supervision-filters-v16", JSON.stringify(next));
      } catch {
        /* 会话筛选写入失败时仍保留本次页面范围 */
      }
      return next;
    });
  }, []);

  const setRole = useCallback((r: RoleId) => {
    writeState({ ...snapshot.state, role: r }, snapshot.dirty);
  }, []);

  const setUserId = useCallback((id: string) => {
    const u = snapshot.config.users.find((x) => x.id === id) ?? userById(id);
    writeState({ ...snapshot.state, userId: id, role: u?.role_ids[0] ?? snapshot.state.role }, snapshot.dirty);
    setFiltersState({ ...DEFAULT_FILTERS, ...defaultOrgFor(u) });
  }, []);

  const value = useMemo<StoreValue>(
    () => ({
      ...snap.state,
      filters,
      setFilters,
      setRole,
      setUserId,
      user,
      saveError: snap.saveError,
      dirty: snap.dirty,
      resetDemo,
      resetBusiness,
      resetConfig,
      act,
      addUrge,
      addImportBatch,
      adoptMaterial,
      riskById: (id: string) => {
        const current = snap.state.risks.find((r) => r.id === id);
        if (!current) return undefined;
        if (filters.asOf === (snap.state.runtime?.businessDate ?? filters.asOf)) return current;
        return riskAtAsOf(current, filters.asOf, snap.state.actions, snap.state.runtime?.hitLogs ?? []) ?? undefined;
      },
      actionsFor: (id: string) =>
        snap.state.actions
          .filter((a) => a.risk_id === id && a.effective_date <= filters.asOf)
          .sort((a, b) => a.sequence - b.sequence),
      materialsFor: (id: string) => snap.state.adoptedMaterials.filter((m) => m.riskId === id && m.effective_date <= filters.asOf),
      canAct: (action: string) => can(user, action),
      canCase: (kind: string) => canCaseAction(user, kind),
      eacTrialPct: snap.config.eacTrialPct,
      setEacTrialPct: (n: number) => {
        if (!can(user, "config.rules.edit") && !can(user, "config.test")) return;
        const catalog = structuredClone(snapshot.config.catalog);
        const trialId = config.rule_editor.new_rule_example.id;
        const rule = catalog.rules.find((r) => r.id === trialId);
        if (rule) rule.draft_parameters = { ...rule.draft_parameters, deviation_gt_pct: n };
        writeConfig({ ...snapshot.config, catalog, eacTrialPct: n });
      },
      publishedTrial: snap.config.publishedTrial,
      publishTrial: () => {
        if (!can(user, "config.rules.publish")) return;
        const catalog = structuredClone(snapshot.config.catalog);
        const trialId = config.rule_editor.new_rule_example.id;
        const rule = catalog.rules.find((r) => r.id === trialId);
        if (rule) {
          const version = {
            version: `V${rule.versions.length + 1}`,
            at: new Date().toISOString(),
            operator: user?.name ?? "监管人员",
            scope: "授权范围内固定资产投资项目",
            effective_date: filters.asOf,
            parameters: { ...rule.draft_parameters },
          };
          rule.published = version;
          rule.versions = [...rule.versions, version];
          rule.status = "published";
          rule.enabled = true;
          rule.version_id = version.version;
        }
        writeConfig({ ...snapshot.config, catalog, publishedTrial: true });
      },
      configUsers: snap.config.users,
      saveConfigUsers: (next) => {
        if (!can(user, "config.users.edit")) return;
        writeConfig({ ...snapshot.config, users: migrateConfigUsers(next) });
      },
      catalog: snap.config.catalog,
      saveCatalog: (next, action) => {
        if (!can(user, action)) return false;
        writeConfig({ ...snapshot.config, catalog: next });
        return true;
      },
      runtime: snap.state.runtime ?? emptyRuntime(AS_OF),
      businessDate: snap.state.runtime?.businessDate ?? AS_OF,
      setBusinessDate: (date: string) => {
        const cur = snapshot.state;
        const runtime = checkDueReminders({ ...cur.runtime, businessDate: date }, cur.risks, snapshot.config.users);
        writeState({ ...cur, runtime });
      },
      saveIsolated: (data: IsolatedDataset) => {
        const cur = snapshot.state;
        const prev = cur.runtime.isolated;
        const revisions = { ...(prev?.sourceRevisions ?? {}) };
        for (const template of ["eac_ratio", "duplicate_payment", "holding_consistency", "event_route_exposure"] as const) {
          const before = isolatedDataFingerprint(prev, "RULE", template);
          const after = isolatedDataFingerprint(data, "RULE", template);
          if (before !== after) revisions[template] = (revisions[template] ?? 0) + 1;
        }
        writeState({ ...cur, runtime: { ...cur.runtime, isolated: { ...data, sourceRevisions: revisions } } });
      },
      runMonitor: (input) => {
        const cur = snapshot.state;
        const rule = snapshot.config.catalog.rules.find((r) => r.id === input.ruleId);
        const effective = input.kind === "formal" ? publishedVersionAt(rule, cur.runtime.businessDate) : null;
        const params = resolveRunParams(
          input.kind,
          input.params,
          rule?.draft_parameters ?? input.params,
          effective?.parameters ?? rule?.published?.parameters ?? input.params,
        );
        const version = input.kind === "trial" ? `DRAFT-${rule?.version_id ?? "V0"}` : (effective?.version ?? rule?.published?.version ?? input.ruleVersion);
        const template =
          input.template ??
          rule?.executable_template ??
          templateFromParams(params) ??
          templateOfRule(input.ruleId);
        const fingerprint = isolatedDataFingerprint(cur.runtime.isolated, input.ruleId, template);
        const sourceBatchId = input.sourceBatchId.startsWith("SRC-")
          ? input.sourceBatchId
          : sourceBatchIdFor({
              ruleId: input.ruleId,
              ruleVersion: version,
              orgId: input.orgId,
              dataFingerprint: fingerprint,
              periodStart: input.periodStart,
              periodEnd: input.periodEnd,
              businessDate: cur.runtime.businessDate,
              includeChildren: input.includeChildren,
              savedBatchKey: `${fingerprint}|r${cur.runtime.isolated?.sourceRevisions?.[template ?? ""] ?? 0}`,
            });
        const scopedOrg = rule?.scope_org_id ?? (typeof params.scope_org_id === "string" ? params.scope_org_id : undefined);
        const result = trialOrRun(
          { runtime: cur.runtime, risks: cur.risks, actions: cur.actions },
          {
            ...input,
            sourceBatchId,
            orgId: input.orgId,
            ruleScopeOrgId: scopedOrg,
            params,
            ruleVersion: version,
            published: Boolean(effective) && rule?.status === "published",
            enabled: rule?.enabled !== false && rule?.status !== "disabled",
            template,
            actor: { id: user?.id ?? "unknown", name: user?.name ?? "监管人员" },
            users: snapshot.config.users,
          },
        );
        if (result.error && result.batch.status === "failed") {
          return { ok: false, message: result.error, batchId: result.batch.id };
        }
        if (result.error) return { ok: false, message: result.error, batchId: result.batch.id };
        writeState({ ...cur, risks: result.bundle.risks, actions: result.bundle.actions, runtime: result.bundle.runtime });
        const summary = result.batch.facts.filter((f) => f.outcome === "hit").length;
        return {
          ok: true,
          message:
            input.kind === "trial"
              ? `试算完成：评估 ${result.batch.facts.length} 个对象，命中 ${summary} 个。试算不写入正式预警、待办和消息。`
              : `正式运行完成：批次 ${result.batch.id}，新增事项 ${result.batch.createdRiskIds.join("、") || "无"}，追加命中 ${result.batch.appendedRiskIds.join("、") || "无"}。`,
          batchId: result.batch.id,
        };
      },
      markMessageRead: (id: string) => {
        const cur = snapshot.state;
        const runtime = {
          ...cur.runtime,
          messages: cur.runtime.messages.map((m) => (m.id === id && m.userId === cur.userId ? { ...m, read: true } : m)),
        };
        writeState({ ...cur, runtime });
      },
      markAllMessagesRead: () => {
        const cur = snapshot.state;
        const runtime = {
          ...cur.runtime,
          messages: cur.runtime.messages.map((m) => (m.userId === cur.userId ? { ...m, read: true } : m)),
        };
        writeState({ ...cur, runtime });
      },
      checkReminders: () => {
        const cur = snapshot.state;
        writeState({ ...cur, runtime: checkDueReminders(cur.runtime, cur.risks, snapshot.config.users) });
      },
    }),
    [snap, filters, setFilters, setRole, setUserId, resetDemo, resetBusiness, resetConfig, act, addUrge, addImportBatch, adoptMaterial, user],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useDemoStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useDemoStore 必须在 DemoStoreProvider 内使用");
  return ctx;
}

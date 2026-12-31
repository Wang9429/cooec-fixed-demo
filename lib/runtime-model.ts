import type { CaseAction, RiskCase, RuleEvaluation, Severity } from "./types";
import type { EvalFact, EvalOutcome, RuleTemplateId } from "./rule-engine";

export interface IsolatedProject {
  id: string;
  name: string;
  owner_org_id: string;
  effective_approved_budget: number | null;
  eac: number | null;
  eac_complete: boolean;
  budget_version_valid: boolean;
}

export interface IsolatedPayment {
  id: string;
  voucher_id: string;
  payer_org_id: string;
  counterparty_id: string;
  amount_wan_cny: number | null;
  currency: string;
  contract_id: string | null;
  obligation_id: string | null;
  date: string;
  direction: "outflow" | "inflow";
}

export interface IsolatedHolding {
  id: string;
  investor_id: string;
  investee_id: string;
  source_type: string;
  pct: number | null;
  effective_date: string | null;
  snapshot_date: string | null;
  owner_org_id: string;
}

export interface IsolatedEvent {
  id: string;
  title: string;
  event_date: string | null;
  valid_from: string | null;
  valid_to: string | null;
  route_ids: string[] | null;
  status: string;
}

export interface IsolatedExposure {
  id: string;
  project_id: string;
  event_id: string | null;
  route_id: string | null;
  status: string;
  ended: boolean;
}

export interface IsolatedProjectRoute {
  id: string;
  name: string;
  owner_org_id: string;
  route_ids: string[] | null;
}

export interface IsolatedDataset {
  orgId: string;
  orgName: string;
  projects: IsolatedProject[];
  payments: IsolatedPayment[];
  holdings: IsolatedHolding[];
  events: IsolatedEvent[];
  exposures: IsolatedExposure[];
  projectRoutes: IsolatedProjectRoute[];
  savedBatchKey?: string;
  sourceRevisions?: Partial<Record<string, number>>;
}

export interface RunBatch {
  id: string;
  kind: "trial" | "formal";
  trigger: "manual" | "schedule" | "data_update";
  actor: string;
  businessDate: string;
  sourceBatchId: string;
  ruleId: string;
  ruleVersion: string;
  orgId: string;
  periodStart: string;
  periodEnd: string;
  template: RuleTemplateId;
  params: Record<string, string | number>;
  facts: EvalFact[];
  createdRiskIds: string[];
  appendedRiskIds: string[];
  status: "completed" | "failed";
  failureReason?: string;
  recorded_at: string;
}

export interface AlertRecord {
  id: string;
  riskId: string;
  ruleId: string;
  ruleVersion: string;
  objectId: string;
  objectName: string;
  orgId: string;
  severity: Severity;
  reason: string;
  firstTriggeredAt: string;
  lastTriggeredAt: string;
  fingerprint: string;
  batchIds: string[];
  status: "open" | "closed";
}

export interface TodoRecord {
  id: string;
  riskId: string;
  node: "investigation" | "tracking" | "rectification" | "verification" | "assign";
  candidateUserIds: string[];
  assigneeUserId: string | null;
  dueDate: string | null;
  status: "open" | "done" | "cancelled";
  createdAt: string;
}

export interface MessageRecord {
  id: string;
  userId: string;
  riskId: string | null;
  type: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
  cycleKey: string;
}

export interface ReminderPolicy {
  investigationDays: number;
  rectificationDays: number;
  trackingDays: number;
  upcomingDays: number;
  receiverRoles: string[];
}

export interface HitLog {
  id: string;
  riskId: string;
  batchId: string;
  ruleId: string;
  ruleVersion: string;
  severity: Severity;
  reason: string;
  fingerprint: string;
  businessDate: string;
  inputs: Record<string, unknown>;
}

export interface RuntimeState {
  businessDate: string;
  isolated: IsolatedDataset | null;
  batches: RunBatch[];
  alerts: AlertRecord[];
  todos: TodoRecord[];
  messages: MessageRecord[];
  hitLogs: HitLog[];
  evaluations: RuleEvaluation[];
  reminderPolicy: ReminderPolicy;
  submittedBatchKeys: string[];
}

export const DEFAULT_REMINDER_POLICY: ReminderPolicy = {
  investigationDays: 10,
  rectificationDays: 15,
  trackingDays: 7,
  upcomingDays: 3,
  receiverRoles: ["ROLE-HQ-SUPERVISE", "ROLE-UNIT"],
};

export function emptyRuntime(businessDate = "2026-06-30"): RuntimeState {
  return {
    businessDate,
    isolated: null,
    batches: [],
    alerts: [],
    todos: [],
    messages: [],
    hitLogs: [],
    evaluations: [],
    reminderPolicy: { ...DEFAULT_REMINDER_POLICY },
    submittedBatchKeys: [],
  };
}

export function emptyIsolated(): IsolatedDataset {
  return {
    orgId: "ORG-TEST",
    orgName: "隔离测试组织",
    projects: [],
    payments: [],
    holdings: [],
    events: [],
    exposures: [],
    projectRoutes: [],
  };
}

export type { CaseAction, RiskCase, EvalFact, EvalOutcome };

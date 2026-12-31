import { canCaseAction, config, riskVisible } from "./config";
import { nextSequence } from "./risks";
import type { CaseAction, RiskCase, RiskStatus } from "./types";

export type ActionKind =
  | "claim"
  | "confirm_rectification"
  | "exclude"
  | "start_tracking"
  | "continue_tracking"
  | "end_tracking"
  | "recheck"
  | "submit_rectification"
  | "pass_verification"
  | "return_verification"
  | "reopen"
  | "assign";

export interface ActionInput {
  riskId: string;
  kind: ActionKind;
  actor: string;
  actorUserId?: string;
  note: string;
  evidenceIds?: string[];
  measure?: string;
  responsible?: string;
  dueDate?: string | null;
  nextDate?: string | null;
  assigneeUserId?: string | null;
}

const ACTION_LABEL: Record<ActionKind, string> = {
  claim: "认领核查",
  confirm_rectification: "核查确认需整改",
  exclude: "核查排除",
  start_tracking: "持续跟踪",
  continue_tracking: "继续跟踪",
  end_tracking: "结束跟踪",
  recheck: "再核查",
  submit_rectification: "提交整改并申请复核",
  pass_verification: "复核通过",
  return_verification: "复核退回",
  reopen: "新证据重开",
  assign: "分派办理",
};

export function userIdByName(name?: string | null): string | null {
  if (!name) return null;
  return config.users.find((u) => u.name === name || name.includes(u.name) || u.name.includes(name))?.id ?? null;
}

export function reviewerUserId(): string {
  return config.users.find((u) => u.id === "USER-HQ-REVIEW")?.id ?? "USER-HQ-REVIEW";
}

export function canHandleRectification(
  user: (typeof config.users)[number] | undefined,
  risk: Pick<RiskCase, "owner_org_id" | "primary_object_id" | "domains" | "rule_id" | "scenario_ids">,
): boolean {
  return Boolean(user && user.status === "enabled" && riskVisible(user, risk) && canCaseAction(user, "submit_rectification"));
}

export function eligibleRectifiers(
  risk: Pick<RiskCase, "owner_org_id" | "primary_object_id" | "domains" | "rule_id" | "scenario_ids">,
  users = config.users,
) {
  return users.filter((u) => canHandleRectification(u, risk));
}

export function applyCaseAction(
  risks: RiskCase[],
  actions: CaseAction[],
  input: ActionInput,
  asOf: string,
): { risks: RiskCase[]; actions: CaseAction[] } {
  const idx = risks.findIndex((r) => r.id === input.riskId);
  if (idx < 0) return { risks, actions };
  const prev = risks[idx];
  const next: RiskCase = { ...prev };
  let to: RiskStatus = prev.status;

  switch (input.kind) {
    case "claim":
      if (prev.status !== "pending_review" && !(prev.status === "investigating" && !prev.assignee_user_id)) return { risks, actions };
      to = "investigating";
      next.assignee_display_name = input.actor;
      next.assignee_user_id = input.actorUserId ?? null;
      next.current_task_type = "investigation";
      break;
    case "assign":
      next.assignee_display_name = input.responsible ?? input.actor;
      next.assignee_user_id = input.assigneeUserId ?? userIdByName(input.responsible) ?? null;
      if (prev.status === "pending_review") {
        to = "investigating";
        next.current_task_type = "investigation";
      }
      break;
    case "confirm_rectification": {
      if (prev.status !== "investigating" && prev.status !== "tracking") return { risks, actions };
      const rectifierId = input.assigneeUserId ?? userIdByName(input.responsible) ?? eligibleRectifiers(prev)[0]?.id ?? null;
      const rectifier = config.users.find((u) => u.id === rectifierId);
      if (!rectifierId || !canHandleRectification(rectifier, prev)) return { risks, actions };
      to = "rectifying";
      next.current_task_type = "rectification";
      next.investigation_conclusion = input.note;
      const rectifierName = input.responsible ?? rectifier?.name ?? input.actor;
      next.assignee_user_id = rectifierId;
      next.assignee_display_name = rectifierName;
      next.rectification_plan = {
        measure: input.measure ?? input.note,
        responsible_display_name: rectifierName,
        responsible_user_id: rectifierId,
        due_date: input.dueDate ?? null,
        progress_note: "措施执行中。",
      };
      next.current_task_due_date = input.dueDate ?? null;
      break;
    }
    case "exclude":
      if (prev.status !== "investigating") return { risks, actions };
      to = "excluded";
      next.exclusion_reason = input.note;
      next.close_reason = "excluded";
      next.closed_at = asOf;
      next.assignee_user_id = input.actorUserId ?? prev.assignee_user_id ?? null;
      break;
    case "start_tracking":
      if (prev.status !== "investigating") return { risks, actions };
      to = "tracking";
      next.current_task_type = "tracking";
      next.tracking_owner = input.responsible ?? input.actor;
      next.tracking_next_date = input.nextDate ?? input.dueDate ?? null;
      next.current_task_due_date = next.tracking_next_date;
      next.investigation_conclusion = input.note;
      next.assignee_user_id = input.assigneeUserId ?? input.actorUserId ?? prev.assignee_user_id ?? null;
      next.assignee_display_name = input.responsible ?? input.actor;
      break;
    case "continue_tracking":
      if (prev.status !== "tracking") return { risks, actions };
      to = "tracking";
      next.tracking_next_date = input.nextDate ?? input.dueDate ?? null;
      next.current_task_due_date = next.tracking_next_date;
      break;
    case "end_tracking":
      if (prev.status !== "tracking") return { risks, actions };
      to = "closed";
      next.close_reason = "tracking_ended";
      next.closed_at = asOf;
      next.investigation_conclusion = input.note;
      break;
    case "recheck":
      if (prev.status !== "tracking") return { risks, actions };
      to = "investigating";
      next.current_task_type = "investigation";
      break;
    case "submit_rectification":
      if (prev.status !== "rectifying") return { risks, actions };
      to = "pending_verification";
      next.current_task_type = "verification";
      next.rectification_completion_note = input.note;
      next.assignee_user_id = reviewerUserId();
      next.assignee_display_name = config.users.find((u) => u.id === reviewerUserId())?.name ?? "总部复核人员B";
      break;
    case "pass_verification":
      if (prev.status !== "pending_verification") return { risks, actions };
      to = "closed";
      next.verification_result = "passed";
      next.verified_at = asOf;
      next.closed_at = asOf;
      next.verified_closed_at = asOf;
      next.close_reason = "rectified";
      break;
    case "return_verification": {
      if (prev.status !== "pending_verification") return { risks, actions };
      to = "rectifying";
      next.verification_result = "returned";
      next.current_task_type = "rectification";
      next.verified_at = null;
      next.closed_at = null;
      next.verified_closed_at = null;
      next.close_reason = null;
      const rectifierId = prev.rectification_plan?.responsible_user_id ?? userIdByName(prev.rectification_plan?.responsible_display_name) ?? "USER-A1";
      next.assignee_user_id = rectifierId;
      next.assignee_display_name = prev.rectification_plan?.responsible_display_name ?? config.users.find((u) => u.id === rectifierId)?.name ?? null;
      break;
    }
    case "reopen":
      to = "investigating";
      next.current_task_type = "investigation";
      next.closed_at = null;
      next.verified_closed_at = null;
      next.close_reason = null;
      next.verification_result = null;
      next.verified_at = null;
      next.reopened_count = (prev.reopened_count ?? 0) + 1;
      next.assignee_user_id = input.actorUserId ?? null;
      next.assignee_display_name = input.actor;
      break;
  }
  next.status = to;
  if (input.kind === "claim" || input.kind === "confirm_rectification" || input.kind === "submit_rectification" || input.kind === "return_verification") {
    next.last_handler_user_id = input.actorUserId ?? prev.last_handler_user_id ?? null;
  }

  const action: CaseAction = {
    id: `ACT-LOCAL-${input.riskId}-${nextSequence(actions)}`,
    risk_id: input.riskId,
    action: input.kind,
    date: asOf,
    actor: input.actor,
    from_status: prev.status,
    to_status: to,
    note: `${ACTION_LABEL[input.kind]}：${input.note}`,
    evidence_ids: input.evidenceIds ?? [],
    due_date: next.current_task_due_date,
    effective_date: asOf,
    sequence: nextSequence(actions),
    recorded_at: new Date().toISOString(),
    recorded_at_nature: "本地操作实际时间，不替代业务生效日期",
    local: true,
  };

  const newRisks = [...risks];
  newRisks[idx] = next;
  return { risks: newRisks, actions: [...actions, action] };
}

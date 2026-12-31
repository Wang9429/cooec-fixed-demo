"use client";

import React, { useMemo, useState } from "react";
import { IconBell } from "@/components/icons";
import { useDemoStore } from "@/lib/store";
import { riskVisible } from "@/lib/config";

export default function MessageBell({ onOpenRisk }: { onOpenRisk: (riskId: string) => void }) {
  const { runtime, user, markMessageRead, markAllMessagesRead, risks } = useDemoStore();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"unread" | "all">("unread");
  const mine = useMemo(
    () =>
      (runtime.messages ?? [])
        .filter((m) => m.userId === user?.id)
        .filter((m) => {
          if (!m.riskId) return true;
          const risk = risks.find((r) => r.id === m.riskId);
          return !risk || riskVisible(user, risk);
        })
        .slice()
        .reverse(),
    [runtime.messages, user, risks],
  );
  const unread = mine.filter((m) => !m.read);
  const rows = tab === "unread" ? unread : mine;

  return (
    <div className="relative">
      <button
        type="button"
        className="relative inline-flex items-center justify-center h-9 w-9 rounded-[8px] border border-line text-textsub hover:bg-tint hover:text-brand"
        aria-label={`未读消息 ${unread.length} 条`}
        onClick={() => setOpen((v) => !v)}
      >
        <IconBell size={18} />
        {unread.length > 0 && (
          <span className="num absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brand text-white text-[11px] flex items-center justify-center">
            {unread.length}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-1 w-[360px] bg-surface border border-line rounded-[8px] shadow-[0_8px_24px_rgba(17,43,77,0.12)] z-40">
          <div className="flex items-center justify-between px-3 py-2 border-b border-line">
            <div className="flex gap-2 text-[13px]">
              <button type="button" className={tab === "unread" ? "text-brand font-medium" : "text-textsub"} onClick={() => setTab("unread")}>
                未读 {unread.length}
              </button>
              <button type="button" className={tab === "all" ? "text-brand font-medium" : "text-textsub"} onClick={() => setTab("all")}>
                全部
              </button>
            </div>
            <button type="button" className="text-[12px] text-brand" onClick={() => markAllMessagesRead()}>
              全部已读
            </button>
          </div>
          <ul className="max-h-[360px] overflow-auto">
            {rows.length === 0 && <li className="px-3 py-4 text-[13px] text-textsub">当前没有{tab === "unread" ? "未读" : ""}消息。</li>}
            {rows.map((m) => (
              <li key={m.id} className="px-3 py-2 border-b border-line last:border-0">
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => {
                    markMessageRead(m.id);
                    if (m.riskId) onOpenRisk(m.riskId);
                    setOpen(false);
                  }}
                >
                  <div className="text-[13px] text-textmain font-medium">{m.title}</div>
                  <div className="text-[12px] text-textsub leading-5">{m.body}</div>
                  <div className="text-[11px] text-textsub mt-1">{m.read ? "已读" : "未读"} · 阅读消息不会认领或办结事项</div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

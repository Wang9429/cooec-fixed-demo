"use client";

import React from "react";
import type { ChevronItem } from "@/components/ChevronFlow";

/**
 * 投资管理监管总览的横向流程链。八个环节保持同一行，用肩形箭头表示衔接。
 * 窄屏改为四列两排；空间不足时只在链条区域内滚动，不压小关键名称。
 */
export default function LifecycleChain({
  items,
  value,
  onChange,
}: {
  items: ChevronItem[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  return (
    <section
      className="bg-surface border border-line rounded-[10px] shadow-[0_2px_10px_rgba(17,43,77,0.04)] px-4 py-3"
      data-testid="lifecycle-chain"
    >
      <div className="flex items-center justify-between gap-3 mb-2.5">
        <h2 className="text-[16px] font-semibold text-textmain">投资全生命周期</h2>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline text-[12px] text-textsub">各环节按未关闭监管事项统计</span>
          <button
            type="button"
            data-testid="lifecycle-all"
            aria-pressed={value === null}
            onClick={() => onChange(null)}
            className={`shrink-0 h-8 px-3 rounded-[6px] border text-[13px] transition-colors duration-150 ${
              value === null ? "border-brand bg-tint text-brand font-medium" : "border-line bg-surface text-textsub hover:bg-tint"
            }`}
          >
            全部环节
          </button>
        </div>
      </div>
      <div role="tablist" aria-label="投资管理业务阶段" className="reg-lifecycle-row">
        {items.map((item, index) => {
          const selected = value === item.id;
          const hasOpen = item.openCount > 0;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              data-testid={`lifecycle-node-${item.id}`}
              onClick={() => onChange(item.id)}
              title={`${item.name}｜未关闭监管事项 ${item.openCount} 件`}
              className={`reg-lifecycle-node ${selected ? "is-selected" : ""} ${hasOpen ? "has-open" : ""}`}
            >
              <span className="reg-lifecycle-index">{String(index + 1).padStart(2, "0")}</span>
              <span className="reg-lifecycle-name">{item.name}</span>
              <span className="reg-lifecycle-count">
                未关闭 <span className="num">{item.openCount}</span> 件
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

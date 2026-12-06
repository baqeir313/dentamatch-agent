"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, Cpu, Terminal } from "lucide-react";
import type { AgentLogItem } from "@/components/HybridPatientChat";

interface LiveAgentTraceProps {
  pushedLogs?: AgentLogItem[];
  refreshKey?: number;
}

const STEP_BADGE_STYLES: Record<string, { label: string; className: string }> = {
  SAFETY_GATE: {
    label: "SAFETY_GATE",
    className: "bg-[#B91C1C] text-white border border-red-400",
  },
  REASONING: {
    label: "REASONING",
    className: "bg-sky-700 text-white border border-sky-400",
  },
  TOOL_CALL: {
    label: "TOOL_CALL",
    className: "bg-[#0D6E6E] text-white border border-teal-400",
  },
  TOOL_RESULT: {
    label: "TOOL_RESULT",
    className: "bg-emerald-700 text-white border border-emerald-400",
  },
  AUTO_BACKFILL: {
    label: "AUTO_BACKFILL",
    className: "bg-amber-400 text-slate-950 font-extrabold border border-amber-200",
  },
  MINUTE_15_ALARM: {
    label: "MINUTE_15_ALARM",
    className: "bg-rose-600 text-white font-extrabold border border-rose-300",
  },
  CLINICAL_OVERRIDE: {
    label: "CLINICAL_OVERRIDE",
    className: "bg-violet-700 text-white border border-violet-400",
  },
  HITL_REVIEW: {
    label: "HITL_REVIEW",
    className: "bg-orange-600 text-white border border-orange-300",
  },
  GATE_ARRIVAL: {
    label: "GATE_ARRIVAL",
    className: "bg-lime-500 text-slate-950 font-extrabold border border-lime-200",
  },
  WALKIN_REFERRAL: {
    label: "WALKIN_REFERRAL",
    className: "bg-cyan-500 text-slate-950 font-extrabold border border-cyan-200",
  },
  LLM_ERROR: {
    label: "LLM_ERROR",
    className: "bg-red-900 text-red-100 font-bold border border-red-500",
  },
};

export function LiveAgentTrace({
  pushedLogs = [],
  refreshKey = 0,
}: LiveAgentTraceProps) {
  const [logs, setLogs] = useState<AgentLogItem[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [pollingActive, setPollingActive] = useState<boolean>(true);

  const fetchLogs = useCallback(async () => {
    try {
      const res = await fetch("/api/agent-logs?limit=45", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs, refreshKey]);

  useEffect(() => {
    if (!pollingActive) return;
    const timer = setInterval(() => {
      void fetchLogs();
    }, 2000);
    return () => clearInterval(timer);
  }, [fetchLogs, pollingActive]);

  const mergedLogs: AgentLogItem[] = (() => {
    const map = new Map<string, AgentLogItem>();
    for (const item of [...pushedLogs, ...logs]) {
      map.set(item.id, item);
    }
    return Array.from(map.values())
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
      .slice(0, 50);
  })();

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="bg-slate-950 text-slate-100 border border-slate-900 rounded-none h-[680px] flex flex-col">
      <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between bg-slate-900">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-teal-400" />
          <span className="text-xs font-bold tracking-wide">
            سجل تفكير الوكيل الحي — AGENT BRAIN
          </span>
        </div>
        <button
          type="button"
          onClick={() => setPollingActive((p) => !p)}
          className={`px-2 py-0.5 text-[10px] font-mono border rounded-none flex items-center gap-1.5 ${
            pollingActive
              ? "border-teal-500 text-teal-300 bg-teal-950/60"
              : "border-slate-700 text-slate-400 bg-slate-900"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 inline-block ${
              pollingActive ? "bg-teal-400 animate-pulse" : "bg-slate-500"
            }`}
          />
          <span>{pollingActive ? "LIVE 2s" : "PAUSED"}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/90 p-2.5 space-y-2">
        {mergedLogs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs gap-2">
            <Cpu className="w-6 h-6" />
            <span>بانتظار أول عملية فرز أو حدث سريري...</span>
          </div>
        ) : (
          mergedLogs.map((log) => {
            const badge = STEP_BADGE_STYLES[log.stepType] ?? {
              label: log.stepType,
              className: "bg-slate-700 text-white border border-slate-500",
            };
            const isExpanded = Boolean(expandedIds[log.id]);
            const isAutoBackfill =
              log.stepType === "AUTO_BACKFILL" || log.stepType === "MINUTE_15_ALARM";
            const isSafety =
              log.stepType === "SAFETY_GATE" || log.stepType === "LLM_ERROR";

            let formattedPayload = log.payloadJson;
            try {
              formattedPayload = JSON.stringify(JSON.parse(log.payloadJson), null, 2);
            } catch {
              // Keep raw string
            }

            return (
              <div
                key={log.id}
                className={`p-2.5 border text-xs rounded-none ${
                  isAutoBackfill
                    ? "bg-amber-950/40 border-amber-500/70"
                    : isSafety
                    ? "bg-red-950/40 border-red-600/70"
                    : "bg-slate-900/70 border-slate-800"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-mono rounded-none ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    {log.toolName && (
                      <span className="font-mono text-[10px] text-teal-300">
                        {log.toolName}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[10px] text-slate-400 tabular-nums">
                    {typeof log.latencyMs === "number" && (
                      <span className="text-amber-300 font-bold">
                        {log.latencyMs}ms
                      </span>
                    )}
                    <span>
                      {new Date(log.createdAt).toLocaleTimeString("en-GB", {
                        hour12: false,
                      })}
                    </span>
                  </div>
                </div>

                <p className="text-slate-100 leading-relaxed font-sans text-xs">
                  {log.summaryAr}
                </p>

                <button
                  type="button"
                  onClick={() => toggleExpand(log.id)}
                  className="mt-2 text-[10px] font-mono text-slate-400 hover:text-teal-300 flex items-center gap-1"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronLeft className="w-3 h-3" />
                  )}
                  <span>{isExpanded ? "إخفاء JSON" : "عرض JSON التفصيلي"}</span>
                </button>

                {isExpanded && (
                  <pre
                    dir="ltr"
                    className="mt-2 p-2 bg-black/70 border border-slate-800 text-[10px] text-emerald-300 overflow-x-auto leading-relaxed font-mono"
                  >
                    {formattedPayload}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

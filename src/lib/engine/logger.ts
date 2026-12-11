import crypto from "node:crypto";
import { prisma } from "@/lib/db";
import { AgentStepType } from "@/generated/prisma/client";

export interface LogAgentStepInput {
  sessionId?: string | null;
  triageCaseId?: string | null;
  stepType: AgentStepType;
  toolName?: string | null;
  summaryAr: string;
  payload: unknown;
  latencyMs?: number | null;
}

export interface PendingAgentLog {
  id: string;
  sessionId: string | null;
  triageCaseId: string | null;
  stepType: AgentStepType;
  toolName: string | null;
  summaryAr: string;
  payloadJson: string;
  latencyMs: number | null;
  createdAt: Date;
}

export function buildPendingAgentLog(input: LogAgentStepInput): PendingAgentLog {
  const serialized =
    typeof input.payload === "string"
      ? input.payload
      : JSON.stringify(input.payload ?? {});

  return {
    id: crypto.randomUUID(),
    sessionId: input.sessionId ?? null,
    triageCaseId: input.triageCaseId ?? null,
    stepType: input.stepType,
    toolName: input.toolName ?? null,
    summaryAr: input.summaryAr,
    payloadJson: serialized,
    latencyMs:
      typeof input.latencyMs === "number" ? Math.round(input.latencyMs) : null,
    createdAt: new Date(),
  };
}

/**
 * Hot-path helper: when pendingLogs is provided, appends synchronously in memory (0ms, 0 DB I/O)
 * for non-blocking batched persistence via flushAgentLogsBatch() after HTTP response.
 * Otherwise falls back to immediate single-row DB insert for non-chat callers.
 */
export async function recordAgentStep(
  input: LogAgentStepInput,
  pendingLogs?: PendingAgentLog[]
) {
  if (pendingLogs) {
    const entry = buildPendingAgentLog(input);
    pendingLogs.push(entry);
    return entry;
  }
  return logAgentStep(input);
}

/**
 * Persists all accumulated turn logs in ONE batched SQL INSERT (createMany).
 */
export async function flushAgentLogsBatch(logs: PendingAgentLog[]): Promise<void> {
  if (logs.length === 0) return;
  try {
    await prisma.agentLog.createMany({
      data: logs.map((l) => ({
        id: l.id,
        sessionId: l.sessionId,
        triageCaseId: l.triageCaseId,
        stepType: l.stepType,
        toolName: l.toolName,
        summaryAr: l.summaryAr,
        payloadJson: l.payloadJson,
        latencyMs: l.latencyMs,
        createdAt: l.createdAt,
      })),
      skipDuplicates: true,
    });
  } catch (error) {
    console.error("[DentaMatch AgentLog] Failed to flush batched steps:", error);
  }
}

export async function logAgentStep(input: LogAgentStepInput) {
  try {
    const serialized =
      typeof input.payload === "string"
        ? input.payload
        : JSON.stringify(input.payload ?? {});

    return await prisma.agentLog.create({
      data: {
        sessionId: input.sessionId ?? null,
        triageCaseId: input.triageCaseId ?? null,
        stepType: input.stepType,
        toolName: input.toolName ?? null,
        summaryAr: input.summaryAr,
        payloadJson: serialized,
        latencyMs:
          typeof input.latencyMs === "number" ? Math.round(input.latencyMs) : null,
      },
    });
  } catch (error) {
    console.error("[DentaMatch AgentLog] Failed to persist step:", error);
    return null;
  }
}

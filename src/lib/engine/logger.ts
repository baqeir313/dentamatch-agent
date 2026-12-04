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

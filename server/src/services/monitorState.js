import { prisma } from "../db.js";
import { evaluateCheck } from "./statusEvaluator.js";

/**
 * Update a monitor's status after a check, and open or resolve an incident when
 * the status changes. Returns { transition, status } or null if nothing changed hands.
 */
export async function applyCheckOutcome(monitorId, result, threshold) {
  return prisma.$transaction(async (tx) => {
    // Re-read inside the transaction: the worker's earlier copy may be stale
    const monitor = await tx.monitor.findUnique({ where: { id: monitorId } });
    if (!monitor) return null; // deleted while the check was running

    const next = evaluateCheck(monitor, result.success, threshold);

    // Claim the update: only apply it if nobody changed these fields since we read them
    const claimed = await tx.monitor.updateMany({
      where: {
        id: monitor.id,
        currentStatus: monitor.currentStatus,
        consecutiveFails: monitor.consecutiveFails,
      },
      data: { currentStatus: next.status, consecutiveFails: next.consecutiveFails },
    });
    if (claimed.count === 0) return null;

    if (next.transition === "WENT_DOWN") {
      await tx.incident.create({
        data: {
          monitorId: monitor.id,
          cause: `${result.errorType}: ${result.error}`,
        },
      });
    } else if (next.transition === "RECOVERED") {
      await tx.incident.updateMany({
        where: { monitorId: monitor.id, resolvedAt: null },
        data: { resolvedAt: new Date() },
      });
    }

    return { transition: next.transition, status: next.status };
  });
}
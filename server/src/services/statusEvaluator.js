/**
 * Decide a monitor's next state from one check result. Pure: no database, no side effects.
 * @param {{ currentStatus: string, consecutiveFails: number }} monitor
 * @param {boolean} success
 * @param {number} threshold failures in a row needed to go DOWN
 * @returns {{ status: string, consecutiveFails: number, transition: "WENT_DOWN"|"RECOVERED"|null }}
 */
export function evaluateCheck(monitor, success, threshold) {
  if (success) {
    return {
      status: "UP",
      consecutiveFails: 0,
      transition: monitor.currentStatus === "DOWN" ? "RECOVERED" : null,
    };
  }

  const fails = monitor.consecutiveFails + 1;
  if (fails >= threshold) {
    return {
      status: "DOWN",
      consecutiveFails: fails,
      transition: monitor.currentStatus === "DOWN" ? null : "WENT_DOWN",
    };
  }

  // Failing, but not enough in a row yet: keep the old status
  return { status: monitor.currentStatus, consecutiveFails: fails, transition: null };
}
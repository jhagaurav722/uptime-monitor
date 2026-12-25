import { Worker } from "bullmq";
import { prisma } from "../db.js";
import { config } from "../config.js";
import { checkMonitor } from "../services/checker.js";
import { createRedisConnection, CHECK_QUEUE } from "../queue/index.js";
import { applyCheckOutcome } from "../services/monitorState.js";

const connection = createRedisConnection();

async function processCheck(job) {
  // Read the monitor fresh: it may have been paused, edited or deleted since enqueueing
  const monitor = await prisma.monitor.findUnique({
    where: { id: job.data.monitorId },
  });
  if (!monitor || monitor.isPaused) return { skipped: true };

  const r = await checkMonitor({
    url: monitor.url,
    method: monitor.method,
    timeoutMs: monitor.timeoutMs,
    expectedStatus: monitor.expectedStatus,
    allowPrivateNetworks: config.allowPrivateTargets,
  });

  await prisma.checkResult.create({
    data: {
      monitorId: monitor.id,
      statusCode: r.statusCode,
      responseMs: r.responseMs,
      success: r.success,
      // CheckResult has no errorType column yet, so keep the type inside the text
      error: r.success ? null : `${r.errorType}: ${r.error}`,
    },
  });

  console.log(
    `${new Date().toISOString()} ${r.success ? "UP  " : "FAIL"} ${monitor.name} ` +
    `(${r.statusCode ?? r.errorType}, ${r.responseMs}ms)`
  );
  const outcome = await applyCheckOutcome(monitor.id, r, config.failureThreshold);
  if (outcome?.transition === "WENT_DOWN") {
    console.log(`${new Date().toISOString()} >>> ${monitor.name} is DOWN`);
  } else if (outcome?.transition === "RECOVERED") {
    console.log(`${new Date().toISOString()} >>> ${monitor.name} RECOVERED`);
  }
  return { success: r.success };
}

const worker = new Worker(CHECK_QUEUE, processCheck, {
  connection,
  concurrency: config.workerConcurrency,
});

worker.on("failed", (job, err) =>
  console.error(`Job ${job?.id} failed:`, err.message)
);
worker.on("error", (err) => console.error("Worker error:", err.message));

console.log(`Worker started (concurrency ${config.workerConcurrency})`);

async function shutdown() {
  console.log("Worker shutting down...");
  await worker.close(); // waits for running jobs to finish
  await connection.quit();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
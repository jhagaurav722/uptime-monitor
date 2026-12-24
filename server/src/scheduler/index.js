import { Queue } from "bullmq";
import { prisma } from "../db.js";
import { config } from "../config.js";
import { createRedisConnection, CHECK_QUEUE } from "../queue/index.js";

const BATCH_SIZE = 100;

const connection = createRedisConnection();
const queue = new Queue(CHECK_QUEUE, {
  connection,
  defaultJobOptions: {
    attempts: 1,
    // Keep finished jobs for a while so a repeated job ID is still recognised as a duplicate
    removeOnComplete: { age: 3600, count: 1000 },
    removeOnFail: { age: 86400 },
  },
});

let stopping = false;

// One pass: find due monitors, enqueue a check for each, schedule the next one
async function tick() {
  const now = new Date();
  const due = await prisma.monitor.findMany({
    where: { isPaused: false, nextCheckAt: { lte: now } },
    orderBy: { nextCheckAt: "asc" },
    take: BATCH_SIZE,
    select: { id: true, intervalSec: true, nextCheckAt: true },
  });

  let enqueued = 0;
  for (const m of due) {
    try {
      // Same monitor + same due time = same job ID, so a re-enqueue is ignored
      await queue.add("check", { monitorId: m.id }, {
        jobId: `${m.id}-${m.nextCheckAt.getTime()}`,
      });
      // Only move nextCheckAt if nobody changed it since we read it
      await prisma.monitor.updateMany({
        where: { id: m.id, nextCheckAt: m.nextCheckAt },
        data: { nextCheckAt: new Date(now.getTime() + m.intervalSec * 1000) },
      });
      enqueued++;
    } catch (err) {
      console.error(`Could not schedule monitor ${m.id}:`, err.message);
    }
  }
  return enqueued;
}

async function run() {
  console.log(`Scheduler started (tick every ${config.schedulerTickMs}ms)`);
  while (!stopping) {
    try {
      const n = await tick();
      if (n > 0) console.log(`${new Date().toISOString()} enqueued ${n} check(s)`);
    } catch (err) {
      console.error("Scheduler tick failed:", err.message);
    }
    await new Promise((resolve) => setTimeout(resolve, config.schedulerTickMs));
  }
}

async function shutdown() {
  if (stopping) return;
  stopping = true;
  console.log("Scheduler shutting down...");
  await queue.close();
  await connection.quit();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

run();
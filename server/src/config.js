import "dotenv/config";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export const config = {
  failureThreshold: Number(process.env.FAILURE_THRESHOLD) || 3,
  port: Number(process.env.PORT) || 4000,
  nodeEnv: process.env.NODE_ENV || "development",
  jwtAccessSecret: required("JWT_ACCESS_SECRET"),
  accessTtl: "15m",
  refreshTtlDays: 7,
  allowPrivateTargets: process.env.ALLOW_PRIVATE_TARGETS === "true",
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
  schedulerTickMs: Number(process.env.SCHEDULER_TICK_MS) || 10000,
  workerConcurrency: Number(process.env.WORKER_CONCURRENCY) || 5,
};

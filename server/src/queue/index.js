import IORedis from "ioredis";
import { config } from "../config.js";

export const CHECK_QUEUE = "checks";

// BullMQ workers need maxRetriesPerRequest: null so blocking Redis calls aren't cut off
export function createRedisConnection() {
  const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
  connection.on("error", (err) => console.error("Redis error:", err.message));
  return connection;
}
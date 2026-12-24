import { config } from "../config.js";
import { isBlockedTarget } from "../services/ssrfGuard.js";
import { z } from "zod";

// Only http(s) URLs, and no "user:pass@" credentials embedded in them
const url = z
  .string()
  .trim()
  .max(2048)
  .url("Must be a valid URL")
  .refine((value) => {
    try {
      const u = new URL(value);
      const okProtocol = u.protocol === "http:" || u.protocol === "https:";
      return okProtocol && !u.username && !u.password;
    } catch {
      return false;
    }
  }, "URL must start with http:// or https:// and must not contain credentials")
  .refine(
    (value) => config.allowPrivateTargets || !isBlockedTarget(value),
    "URL must not point to localhost or a private address"
  );



// Field rules live here once, with NO defaults, so create and update share them
const fields = {
  name: z.string().trim().min(1, "Name is required").max(100),
  url,
  method: z.enum(["GET", "HEAD", "POST"]),
  intervalSec: z.number().int().min(60).max(86400),
  timeoutMs: z.number().int().min(1000).max(30000),
  expectedStatus: z.number().int().min(100).max(599),
};

// Create: name and url required, everything else gets a default
export const createMonitorSchema = z.object({
  name: fields.name,
  url: fields.url,
  method: fields.method.default("GET"),
  intervalSec: fields.intervalSec.default(300),
  timeoutMs: fields.timeoutMs.default(10000),
  expectedStatus: fields.expectedStatus.default(200),
});

// Update: every field optional, plus isPaused. Must change at least one thing.
export const updateMonitorSchema = z
  .object({ ...fields, isPaused: z.boolean() })
  .partial()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "Provide at least one field to update",
  });
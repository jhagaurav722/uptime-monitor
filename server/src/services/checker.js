import http from "node:http";
import https from "node:https";
import net from "node:net";
import { createSafeLookup, isBlockedIp, hostnameOf } from "./ssrfGuard.js";

const USER_AGENT = "UptimeMonitor/1.0";

function result(fields) {
  return {
    success: false,
    statusCode: null,
    responseMs: null,
    error: null,
    errorType: null,
    ...fields,
  };
}

// Turn an error into a short type plus a readable message
function classifyError(err, timeoutMs, timedOut) {
  if (timedOut) {
    return { errorType: "TIMEOUT", error: `Timed out after ${timeoutMs}ms` };
  }
  const code = err?.code ?? "";
  if (code === "SSRF_BLOCKED") {
    return { errorType: "BLOCKED_TARGET", error: err.message };
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return { errorType: "DNS", error: `DNS lookup failed (${code})` };
  }
  if (code === "ECONNREFUSED") {
    return { errorType: "CONNECTION_REFUSED", error: "Connection refused" };
  }
  if (code.startsWith("ERR_TLS") || code.startsWith("ERR_SSL") || code.includes("CERT")) {
    return { errorType: "TLS", error: `TLS error (${code})` };
  }
  return { errorType: "NETWORK", error: err?.message ?? "Unknown error" };
}

/**
 * Run one check. Never throws, always resolves to a result object.
 * allowPrivateNetworks must stay false in production (SSRF protection).
 */
export function checkMonitor({
  url,
  method = "GET",
  timeoutMs = 10000,
  expectedStatus = 200,
  allowPrivateNetworks = false,
}) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return Promise.resolve(result({ error: "Invalid URL", errorType: "INVALID_URL" }));
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return Promise.resolve(result({ error: "Invalid URL", errorType: "INVALID_URL" }));
  }

  // Node does not call "lookup" when the host is already an IP, so check it here
  const host = hostnameOf(parsed);
  if (!allowPrivateNetworks && net.isIP(host) && isBlockedIp(host)) {
    return Promise.resolve(
      result({ error: `Blocked address ${host}`, errorType: "BLOCKED_TARGET" })
    );
  }

  return new Promise((resolve) => {
    const start = performance.now();
    const elapsed = () => Math.round(performance.now() - start);
    let settled = false;
    let timedOut = false;
    let req;

    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };

    // One overall deadline: DNS, connect, TLS and waiting for the headers
    const timer = setTimeout(() => {
      timedOut = true;
      req?.destroy();
    }, timeoutMs);

    const lib = parsed.protocol === "https:" ? https : http;
    req = lib.request(
      parsed,
      {
        method,
        headers: { "User-Agent": USER_AGENT },
        lookup: createSafeLookup({ allowPrivate: allowPrivateNetworks }),
      },
      (res) => {
        const success = res.statusCode === expectedStatus;
        finish(
          result({
            success,
            statusCode: res.statusCode,
            responseMs: elapsed(),
            error: success ? null : `Expected status ${expectedStatus}, got ${res.statusCode}`,
            errorType: success ? null : "UNEXPECTED_STATUS",
          })
        );
        // Only the status matters: drop the connection instead of downloading the body
        res.on("error", () => {});
        req.destroy();
      }
    );

    req.on("error", (err) =>
      finish(result({ responseMs: elapsed(), ...classifyError(err, timeoutMs, timedOut) }))
    );
    // Safety net in case a destroy produced no 'error' event
    req.on("close", () =>
      finish(
        result({
          responseMs: elapsed(),
          ...(timedOut
            ? { errorType: "TIMEOUT", error: `Timed out after ${timeoutMs}ms` }
            : { errorType: "NETWORK", error: "Connection closed" }),
        })
      )
    );
    req.end();
  });
}
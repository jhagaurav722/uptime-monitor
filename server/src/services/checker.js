const USER_AGENT = "UptimeMonitor/1.0";

// Turn a thrown fetch error into a short type plus a readable message
function classifyError(err, timeoutMs) {
  if (err?.name === "AbortError") {
    return { errorType: "TIMEOUT", error: `Timed out after ${timeoutMs}ms` };
  }

  // Node's fetch wraps the real cause: TypeError("fetch failed", { cause })
  const code = err?.cause?.code ?? err?.code ?? "";
  const detail = err?.cause?.message ?? err?.message ?? "Unknown error";

  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return { errorType: "DNS", error: `DNS lookup failed (${code})` };
  }
  if (code === "ECONNREFUSED") {
    return { errorType: "CONNECTION_REFUSED", error: "Connection refused" };
  }
  if (code.startsWith("ERR_TLS") || code.includes("CERT")) {
    return { errorType: "TLS", error: `TLS error (${code})` };
  }
  return { errorType: "NETWORK", error: detail };
}

/**
 * Run one check. Never throws.
 * @returns {{ success: boolean, statusCode: number|null, responseMs: number|null,
 *             error: string|null, errorType: string|null }}
 */
export async function checkMonitor({
  url,
  method = "GET",
  timeoutMs = 10000,
  expectedStatus = 200,
}) {
  try {
    new URL(url);
  } catch {
    return {
      success: false,
      statusCode: null,
      responseMs: null,
      error: "Invalid URL",
      errorType: "INVALID_URL",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = performance.now();

  try {
    const res = await fetch(url, {
      method,
      redirect: "manual", // do not follow redirects (see design decisions)
      signal: controller.signal,
      headers: { "User-Agent": USER_AGENT },
    });
    const responseMs = Math.round(performance.now() - start);

    // We only need the status. Cancel the body so the connection is freed
    // and a huge response can't slow the check down.
    res.body?.cancel().catch(() => {});

    const success = res.status === expectedStatus;
    return {
      success,
      statusCode: res.status,
      responseMs,
      error: success
        ? null
        : `Expected status ${expectedStatus}, got ${res.status}`,
      errorType: success ? null : "UNEXPECTED_STATUS",
    };
  } catch (err) {
    const { errorType, error } = classifyError(err, timeoutMs);
    return {
      success: false,
      statusCode: null,
      responseMs: Math.round(performance.now() - start),
      error,
      errorType,
    };
  } finally {
    clearTimeout(timer); // always, or finished checks leave timers running
  }
}
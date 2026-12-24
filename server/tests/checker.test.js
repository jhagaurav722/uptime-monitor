import http from "node:http";
import { checkMonitor } from "../src/services/checker.js";

// The local test server lives on 127.0.0.1, which the guard blocks by default
const check = (opts) => checkMonitor({ allowPrivateNetworks: true, ...opts });

let server;
let baseUrl;
let lastMethod = null;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    lastMethod = req.method;
    if (req.url === "/ok") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("hello");
    } else if (req.url === "/teapot") {
      res.writeHead(418);
      res.end();
    } else if (req.url === "/boom") {
      res.writeHead(500);
      res.end();
    } else if (req.url === "/redirect") {
      res.writeHead(301, { Location: "/ok" });
      res.end();
    } else if (req.url === "/slow") {
      setTimeout(() => {
        res.writeHead(200);
        res.end("late");
      }, 1500);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  server.closeAllConnections(); // the slow route may still hold a socket
  await new Promise((resolve) => server.close(resolve));
});

describe("checkMonitor", () => {
  test("200 response is a success", async () => {
    const r = await check({ url: `${baseUrl}/ok` });
    expect(r.success).toBe(true);
    expect(r.statusCode).toBe(200);
    expect(typeof r.responseMs).toBe("number");
    expect(r.error).toBeNull();
    expect(r.errorType).toBeNull();
  });

  test("unexpected status is a failure with the status code kept", async () => {
    const r = await check({ url: `${baseUrl}/boom` });
    expect(r.success).toBe(false);
    expect(r.statusCode).toBe(500);
    expect(r.errorType).toBe("UNEXPECTED_STATUS");
  });

  test("a non-200 expectedStatus can be a success", async () => {
    const r = await check({ url: `${baseUrl}/teapot`, expectedStatus: 418 });
    expect(r.success).toBe(true);
  });

  test("slow server times out", async () => {
    const r = await check({ url: `${baseUrl}/slow`, timeoutMs: 200 });
    expect(r.success).toBe(false);
    expect(r.errorType).toBe("TIMEOUT");
    expect(r.statusCode).toBeNull();
    expect(r.responseMs).toBeGreaterThanOrEqual(150);
    expect(r.responseMs).toBeLessThan(1000); // it gave up early, not after 1500ms
  });

  test("redirects are not followed", async () => {
    const r = await check({ url: `${baseUrl}/redirect` });
    expect(r.success).toBe(false);
    expect(r.statusCode).toBe(301);
    const ok = await check({ url: `${baseUrl}/redirect`, expectedStatus: 301 });
    expect(ok.success).toBe(true);
  });

  test("HEAD method is sent as HEAD", async () => {
    const r = await check({ url: `${baseUrl}/ok`, method: "HEAD" });
    expect(r.success).toBe(true);
    expect(lastMethod).toBe("HEAD");
  });

  test("connection refused on a closed port", async () => {
    // Open a server to get a free port, then close it so nothing is listening
    const temp = http.createServer();
    await new Promise((resolve) => temp.listen(0, "127.0.0.1", resolve));
    const port = temp.address().port;
    await new Promise((resolve) => temp.close(resolve));

    const r = await check({ url: `http://127.0.0.1:${port}/` });
    expect(r.success).toBe(false);
    expect(r.errorType).toBe("CONNECTION_REFUSED");
  });

  test("unknown host is a DNS failure", async () => {
    // .invalid is a reserved top-level domain that never resolves
    const r = await check({ url: "http://nonexistent.invalid/" });
    expect(r.success).toBe(false);
    expect(r.errorType).toBe("DNS");
  }, 15000);

  test("invalid URL does not throw", async () => {
    const r = await check({ url: "not a url" });
    expect(r.success).toBe(false);
    expect(r.errorType).toBe("INVALID_URL");
  });
});

describe("SSRF guard in checkMonitor", () => {
  test.each([
    ["loopback literal", "http://127.0.0.1:9/"],
    ["cloud metadata address", "http://169.254.169.254/latest/meta-data/"],
    ["private range", "http://10.0.0.5/"],
    ["IPv6 loopback", "http://[::1]:9/"],
    ["IPv4-mapped IPv6 loopback", "http://[::ffff:127.0.0.1]:9/"],
    ["decimal-encoded loopback", "http://2130706433:9/"],
  ])("blocks %s", async (_label, url) => {
    const r = await checkMonitor({ url }); // default: private networks NOT allowed
    expect(r.success).toBe(false);
    expect(r.errorType).toBe("BLOCKED_TARGET");
    expect(r.statusCode).toBeNull();
  });

  test("blocks a hostname that resolves to loopback", async () => {
    const r = await checkMonitor({ url: "http://localhost:9/" });
    expect(r.success).toBe(false);
    expect(r.errorType).toBe("BLOCKED_TARGET");
  });

  test("allowPrivateNetworks lets the same address through", async () => {
    const r = await checkMonitor({ url: baseUrl + "/ok", allowPrivateNetworks: true });
    expect(r.success).toBe(true);
  });
});
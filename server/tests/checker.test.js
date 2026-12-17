import http from "node:http";
import { checkMonitor } from "../src/services/checker.js";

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
    const r = await checkMonitor({ url: `${baseUrl}/ok` });
    expect(r.success).toBe(true);
    expect(r.statusCode).toBe(200);
    expect(typeof r.responseMs).toBe("number");
    expect(r.error).toBeNull();
    expect(r.errorType).toBeNull();
  });

  test("unexpected status is a failure with the status code kept", async () => {
    const r = await checkMonitor({ url: `${baseUrl}/boom` });
    expect(r.success).toBe(false);
    expect(r.statusCode).toBe(500);
    expect(r.errorType).toBe("UNEXPECTED_STATUS");
  });

  test("a non-200 expectedStatus can be a success", async () => {
    const r = await checkMonitor({ url: `${baseUrl}/teapot`, expectedStatus: 418 });
    expect(r.success).toBe(true);
  });

  test("slow server times out", async () => {
    const r = await checkMonitor({ url: `${baseUrl}/slow`, timeoutMs: 200 });
    expect(r.success).toBe(false);
    expect(r.errorType).toBe("TIMEOUT");
    expect(r.statusCode).toBeNull();
    expect(r.responseMs).toBeGreaterThanOrEqual(150);
    expect(r.responseMs).toBeLessThan(1000); // it gave up early, not after 1500ms
  });

  test("redirects are not followed", async () => {
    const r = await checkMonitor({ url: `${baseUrl}/redirect` });
    expect(r.success).toBe(false);
    expect(r.statusCode).toBe(301);
    const ok = await checkMonitor({ url: `${baseUrl}/redirect`, expectedStatus: 301 });
    expect(ok.success).toBe(true);
  });

  test("HEAD method is sent as HEAD", async () => {
    const r = await checkMonitor({ url: `${baseUrl}/ok`, method: "HEAD" });
    expect(r.success).toBe(true);
    expect(lastMethod).toBe("HEAD");
  });

  test("connection refused on a closed port", async () => {
    // Open a server to get a free port, then close it so nothing is listening
    const temp = http.createServer();
    await new Promise((resolve) => temp.listen(0, "127.0.0.1", resolve));
    const port = temp.address().port;
    await new Promise((resolve) => temp.close(resolve));

    const r = await checkMonitor({ url: `http://127.0.0.1:${port}/` });
    expect(r.success).toBe(false);
    expect(r.errorType).toBe("CONNECTION_REFUSED");
  });

  test("unknown host is a DNS failure", async () => {
    // .invalid is a reserved top-level domain that never resolves
    const r = await checkMonitor({ url: "http://nonexistent.invalid/" });
    expect(r.success).toBe(false);
    expect(r.errorType).toBe("DNS");
  }, 15000);

  test("invalid URL does not throw", async () => {
    const r = await checkMonitor({ url: "not a url" });
    expect(r.success).toBe(false);
    expect(r.errorType).toBe("INVALID_URL");
  });
});
import { isBlockedIp, isBlockedTarget } from "../src/services/ssrfGuard.js";

describe("isBlockedIp", () => {
  test.each([
    "127.0.0.1", "127.255.255.254", "10.1.2.3", "172.16.0.1", "172.31.255.255",
    "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1",
  ])("blocks %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(true);
  });

  test.each([
    "8.8.8.8", "1.1.1.1", "93.184.216.34", "172.15.255.255", "172.32.0.1",
    "2606:4700:4700::1111", "::ffff:8.8.8.8",
  ])("allows public address %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(false);
  });

  test("anything that is not an IP is blocked (fail closed)", () => {
    expect(isBlockedIp("not-an-ip")).toBe(true);
    expect(isBlockedIp("")).toBe(true);
  });
});

describe("isBlockedTarget", () => {
  test.each([
    "http://localhost:3000",
    "http://app.localhost/",
    "http://127.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://2130706433/", // 127.0.0.1 written as one decimal number
    "http://0x7f.1/",     // hex form
  ])("blocks %s", (url) => {
    expect(isBlockedTarget(url)).toBe(true);
  });

  test("allows normal public URLs", () => {
    expect(isBlockedTarget("https://example.com")).toBe(false);
    expect(isBlockedTarget("https://8.8.8.8/")).toBe(false);
  });
});
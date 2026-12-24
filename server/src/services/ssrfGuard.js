import dns from "node:dns";
import net from "node:net";

// Ranges a monitor must never be allowed to reach
const blocked = new net.BlockList();

const IPV4_RANGES = [
  ["0.0.0.0", 8],        // "this network"
  ["10.0.0.0", 8],       // private
  ["100.64.0.0", 10],    // carrier-grade NAT
  ["127.0.0.0", 8],      // loopback
  ["169.254.0.0", 16],   // link-local, includes cloud metadata 169.254.169.254
  ["172.16.0.0", 12],    // private
  ["192.0.0.0", 24],     // protocol assignments
  ["192.0.2.0", 24],     // documentation
  ["192.168.0.0", 16],   // private
  ["198.18.0.0", 15],    // benchmarking
  ["198.51.100.0", 24],  // documentation
  ["203.0.113.0", 24],   // documentation
  ["224.0.0.0", 4],      // multicast
  ["240.0.0.0", 4],      // reserved
];
for (const [address, prefix] of IPV4_RANGES) {
  blocked.addSubnet(address, prefix, "ipv4");
}

blocked.addSubnet("::", 96, "ipv6");        // unspecified, loopback, IPv4-compatible
blocked.addSubnet("fc00::", 7, "ipv6");     // unique local
blocked.addSubnet("fe80::", 10, "ipv6");    // link-local
blocked.addSubnet("ff00::", 8, "ipv6");     // multicast
blocked.addSubnet("64:ff9b::", 96, "ipv6"); // NAT64, can embed an IPv4 address

/** true if this IP must not be contacted. Anything that is not an IP is blocked. */
export function isBlockedIp(ip) {
  const clean = String(ip).split("%")[0]; // drop an IPv6 zone id like fe80::1%eth0
  const family = net.isIP(clean);
  if (family === 0) return true; // fail closed
  return blocked.check(clean, family === 4 ? "ipv4" : "ipv6");
}

/** Hostname of a URL object, without the [ ] that URLs put around IPv6 */
export function hostnameOf(parsedUrl) {
  return parsedUrl.hostname.replace(/^\[|\]$/g, "");
}

/**
 * Quick synchronous check for the API layer: catches "localhost" and literal IPs.
 * It cannot see where a normal hostname points, so it is NOT the real protection.
 */
export function isBlockedTarget(urlString) {
  let host;
  try {
    host = hostnameOf(new URL(urlString)).toLowerCase();
  } catch {
    return false; // URL validation reports bad URLs elsewhere
  }
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  return net.isIP(host) !== 0 && isBlockedIp(host);
}

/**
 * A drop-in "lookup" for http.request. It resolves the name itself,
 * rejects blocked addresses, and hands the socket the address it checked.
 */
export function createSafeLookup({ allowPrivate = false } = {}) {
  return (hostname, options, callback) => {
    if (typeof options === "function") {
      callback = options;
      options = {};
    }
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err);

      if (!allowPrivate) {
        const bad = addresses.find((a) => isBlockedIp(a.address));
        if (bad) {
          const e = new Error(`Blocked address ${bad.address}`);
          e.code = "SSRF_BLOCKED";
          return callback(e);
        }
      }

      // Node may ask for one address or for all of them
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
}
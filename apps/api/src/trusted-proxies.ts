/**
 * Proxies between a visitor and this API on Render, skipped when reading the visitor's address from
 * X-Forwarded-For. Without this better-auth can't tell visitors apart and rate-limits them as one.
 * shortcut: a fixed copy of https://www.cloudflare.com/ips, update it if Cloudflare adds a range.
 */
export const TRUSTED_PROXIES = [
  // Private networks: Render's own load balancers.
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "127.0.0.0/8",
  // Cloudflare, in front of every Render service. Left out on purpose: 104.24.0.0/14 (WARP) and
  // 2a06:98c0::/29 (Workers), where Cloudflare's own customers send from and could fake an address.
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "172.64.0.0/13",
  "131.0.72.0/22",
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2c0f:f248::/32",
];

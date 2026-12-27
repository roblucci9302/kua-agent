import type { Profile } from "./profile"
import type { ProxyRuntime } from "./proxy"

// kua_change: start - macOS's own TLS programs (curl, git, python3, ruby) read /etc/ssl/cert.pem, then ask this service about
// a certificate that this file does not vouch for; without it, https fails on a good site. Useless without a network: only there.
const CERTIFICATES = '(allow mach-lookup (global-name "com.apple.TrustEvaluationAgent"))'
// kua_change: end

export function networkPolicy(profile: Profile, proxy?: ProxyRuntime) {
  if (profile.network.mode === "allow") {
    return `; sandbox network mode: allow\n(allow network-outbound)\n(allow network-inbound)\n${CERTIFICATES}` // kua_change
  }
  if (profile.network.mode === "proxy" && proxy?.port) {
    return [
      "; sandbox network mode: proxy",
      '(deny network-outbound (with message "Sandbox denied direct outbound network access"))',
      '(deny network-inbound (with message "Sandbox denied inbound network access"))',
      `(allow network-outbound (remote ip "localhost:${proxy.port}"))`,
      CERTIFICATES, // kua_change
    ].join("\n")
  }
  return [
    `; sandbox network mode: ${profile.network.mode}`,
    '(deny network-outbound (with message "Sandbox denied outbound network access"))',
    "(allow network-inbound)",
  ].join("\n")
}

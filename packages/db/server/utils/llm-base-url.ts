import { isIP } from 'node:net'
import { embeddedIpv4Of, isBlockedIp } from '#layers/BaseShared/server/utils/ssrf'
import { validatePublicSiteUrl } from './url-allowlist'

/** Operator-run endpoints (LAN/loopback fine, metadata hosts blocked). `python` = the Python tool backend. */
const LOCAL_PROVIDERS = new Set(['ollama', 'llama', 'python'])

/**
 * Metadata endpoints are never a model server. Includes AWS's IPv6 IMDS
 * address (fd00:ec2::254) alongside the link-local IPv4 one.
 */
const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'fd00:ec2::254',
  'metadata',
  'metadata.google.internal',
  'kubernetes.default',
])

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '')
}

function parseBaseUrl(value: string): URL | null {
  try {
    return new URL(value)
  }
  catch {
    return null
  }
}

function validateShape(parsed: URL): string | null {
  if (!['http:', 'https:'].includes(parsed.protocol)) return 'Base URL must use http(s)'
  if (parsed.username || parsed.password) return 'Base URL must not contain credentials'
  return null
}

/** Link-local 169.254/16 — the cloud-metadata neighbourhood. */
function isLinkLocalIpv4(ip: string): boolean {
  return ip.startsWith('169.254.')
}

/**
 * Local runners legitimately live on LAN/loopback, so private ranges stay
 * allowed — but the metadata neighbourhood must be unreachable in EVERY
 * notation. A name-set lookup alone missed `http://[::ffff:a9fe:a9fe]/`,
 * which the kernel routes straight to 169.254.169.254. Decode the routed
 * IPv4 (mapped/translated, NAT64, 6to4 forms included) and block link-local.
 */
function validateLocalHost(host: string): string | null {
  if (BLOCKED_METADATA_HOSTS.has(host)) return 'Base URL host is not allowed'
  const embedded = embeddedIpv4Of(host)
  if (embedded && isLinkLocalIpv4(embedded)) return 'Base URL host is not allowed'
  return null
}

function validatePublicHost(host: string): string | null {
  if (BLOCKED_METADATA_HOSTS.has(host)) return 'Base URL host is not allowed'
  if (host.endsWith('.internal') || host.endsWith('.local')) return 'Base URL host is not allowed'
  if (isIP(host) && isBlockedIp(host)) return 'Base URL host is not allowed'
  return null
}

/** Returns an error message, or null when the URL is acceptable for the provider. */
export async function validateLlmBaseUrl(
  provider: string,
  raw: string | null | undefined,
): Promise<string | null> {
  const value = raw?.trim()
  if (!value) return null

  const parsed = parseBaseUrl(value)
  if (!parsed) return 'Base URL must be a valid absolute URL'

  const shapeError = validateShape(parsed)
  if (shapeError) return shapeError

  const host = normalizeHost(parsed.hostname)
  if (LOCAL_PROVIDERS.has(provider)) return validateLocalHost(host)

  const hostError = validatePublicHost(host)
  if (hostError) return hostError
  return validatePublicSiteUrl(value)
}

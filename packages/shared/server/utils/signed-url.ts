import { randomBytes } from 'node:crypto'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { dirname, join } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

/**
 * Signed download URLs for rendered design outputs. The serve route is
 * session-authenticated; automation consumers (webhooks, API clients)
 * get bounded-lifetime links instead of credentials.
 *
 *   ?expires=<epochSeconds>&signature=<hex>
 *   signature = HMAC-SHA256(secret, `${path}:${expires}`)
 *
 * Secret resolution order:
 *   1. NUXT_SIGNED_URL_SECRET (required for multi-host deployments — every
 *      instance must derive the same key or links signed on one host fail
 *      verification on another).
 *   2. A random secret persisted once into the file storage mount
 *      (<mount>/.signed-url-secret, mode 0600). Shared by all workers on the
 *      host and survives restarts; generated on first use.
 */

const SECRET_FILE_NAME = '.signed-url-secret'

let cachedSecret: string | null = null

function secretFilePath(): string {
  const mount = process.env.NUXT_FILE_STORAGE_MOUNT || './upload/files'
  return join(mount, SECRET_FILE_NAME)
}

function readPersistedSecret(): string | null {
  try {
    const value = readFileSync(secretFilePath(), 'utf8').trim()
    return value || null
  } catch {
    return null
  }
}

/** Write-once with 'wx' so concurrent workers cannot clobber a peer's secret. */
function writeSecretOnce(value: string): string | null {
  try {
    mkdirSync(dirname(secretFilePath()), { recursive: true })
    try {
      writeFileSync(secretFilePath(), value, { mode: 0o600, flag: 'wx' })
      return value
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return readPersistedSecret()
      return null
    }
  } catch {
    return null
  }
}

function secret(): string {
  const explicit = process.env.NUXT_SIGNED_URL_SECRET
  if (explicit) return explicit
  if (cachedSecret) return cachedSecret
  const generated = randomBytes(32).toString('base64url')
  const resolved = readPersistedSecret() ?? writeSecretOnce(generated)
  if (!resolved) {
    throw new Error('[signed-url] Set NUXT_SIGNED_URL_SECRET or make the file storage mount writable — refusing to sign with a derivable key')
  }
  cachedSecret = resolved
  return resolved
}

export interface SignedUrlOptions {
  ttlSeconds?: number
  now?: number
}

export function signAssetPath(path: string, options: SignedUrlOptions = {}): { url: string; expires: number; signature: string } {
  const ttl = Math.min(Math.max(60, options.ttlSeconds ?? 7 * 24 * 3600), 30 * 24 * 3600)
  const expires = Math.floor((options.now ?? Date.now()) / 1000) + ttl
  const signature = hmacFor(path, expires)
  const joiner = path.includes('?') ? '&' : '?'
  return { url: `${path}${joiner}expires=${expires}&signature=${signature}`, expires, signature }
}

export function verifySignedAsset(path: string, expires: string | undefined, signature: string | undefined, now = Date.now()): boolean {
  if (!expires || !signature) return false
  const expiresValue = Number(expires)
  if (!Number.isFinite(expiresValue) || expiresValue * 1000 < now) return false
  try {
    const expected = hmacFor(path, expiresValue)
    return safeEquals(expected, signature)
  } catch {
    return false
  }
}

function hmacFor(path: string, expires: number): string {
  return createHmac('sha256', secret()).update(`${path}:${expires}`).digest('hex')
}

function safeEquals(expected: string, provided: string): boolean {
  const a = Buffer.from(expected)
  const b = Buffer.from(provided)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

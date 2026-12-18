export const SUPPORTED_RELAY_PLATFORMS = ['facebook', 'youtube', 'tiktok'] as const
export type RelayPlatform = typeof SUPPORTED_RELAY_PLATFORMS[number]

export function normalizeLivePlatformFilter(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()
  if (!normalized || normalized === 'all') return undefined
  return normalized
}

export function isSupportedRelayPlatform(platform: string): platform is RelayPlatform {
  return (SUPPORTED_RELAY_PLATFORMS as readonly string[]).includes(platform)
}

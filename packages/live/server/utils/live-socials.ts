/**
 * Pure public social-link derivation for fan pages.
 *
 * Takes only platform/account id/name rows (never tokens) and produces
 * safe public profile links. Streaming platforms sort first.
 */
import {
  instagramProfileUrl,
  kickChannelUrl,
  tiktokProfileUrl,
  twitchChannelUrl
} from './live-broadcast-urls.ts'

export interface SocialAccountLike {
  platform: string
  accountId?: string | null
  accountName?: string | null
}

export interface PublicSocialLink {
  platform: string
  label: string
  accountName: string
  url: string
}

export const PUBLIC_SOCIAL_PLATFORM_ORDER = [
  'twitch',
  'youtube',
  'facebook',
  'kick',
  'tiktok',
  'instagram',
  'twitter'
] as const

export type PublicSocialPlatform = typeof PUBLIC_SOCIAL_PLATFORM_ORDER[number]

const PLATFORM_LABELS: Record<PublicSocialPlatform, string> = {
  twitch: 'Twitch',
  youtube: 'YouTube',
  facebook: 'Facebook',
  kick: 'Kick',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  twitter: 'X'
}

function cleanAccountValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function cleanHandle(value: unknown): string {
  return cleanAccountValue(value).replace(/^@+/, '')
}

function twitterProfileUrl(name: unknown): string | null {
  const clean = cleanHandle(name)
  if (!/^[A-Za-z0-9_]{1,15}$/.test(clean)) return null
  return `https://x.com/${clean}`
}

export function publicSocialUrl(
  platform: string,
  account: { accountId?: unknown, accountName?: unknown }
): string | null {
  const key = platform.toLowerCase()
  const name = cleanAccountValue(account.accountName)
  switch (key) {
    case 'facebook': {
      const id = cleanAccountValue(account.accountId)
      return /^\d+$/.test(id) ? `https://www.facebook.com/${id}` : null
    }
    case 'youtube': {
      const id = cleanAccountValue(account.accountId)
      return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? `https://www.youtube.com/channel/${id}` : null
    }
    case 'twitch':
      return twitchChannelUrl(name)
    case 'kick':
      return kickChannelUrl(name)
    case 'tiktok':
      return tiktokProfileUrl(name)
    case 'instagram':
      return instagramProfileUrl(name)
    case 'twitter':
      return twitterProfileUrl(name)
    default:
      return null
  }
}

function platformRank(platform: string): number {
  return (PUBLIC_SOCIAL_PLATFORM_ORDER as readonly string[]).indexOf(platform)
}

export function buildPublicSocials(accounts: SocialAccountLike[]): PublicSocialLink[] {
  const seen = new Set<string>()
  const links: Array<PublicSocialLink & { rank: number }> = []

  for (const account of accounts) {
    const platform = typeof account.platform === 'string' ? account.platform.trim().toLowerCase() : ''
    const rank = platformRank(platform)
    if (rank === -1) continue
    const url = publicSocialUrl(platform, account)
    if (!url) continue
    const fallbackName = platform === 'facebook' || platform === 'youtube'
      ? (cleanAccountValue(account.accountId) || cleanHandle(account.accountName))
      : cleanHandle(account.accountName)
    const accountName = cleanAccountValue(account.accountName) || fallbackName
    if (!accountName) continue
    const key = `${platform}:${url}`
    if (seen.has(key)) continue
    seen.add(key)
    links.push({
      platform,
      label: PLATFORM_LABELS[platform as PublicSocialPlatform],
      accountName,
      url,
      rank
    })
  }

  links.sort((a, b) =>
    a.rank - b.rank
    || a.accountName.localeCompare(b.accountName)
    || a.url.localeCompare(b.url)
  )

  return links.map(({ rank: _rank, ...link }) => link)
}

/** Sort/dedupe platform keys: streaming platforms first, then alphabetical. */
export function sortPlatformKeys(keys: Iterable<string>): string[] {
  const unique = [...new Set(
    [...keys].filter(key => typeof key === 'string' && key.trim() && key !== 'custom').map(key => key.trim().toLowerCase())
  )]
  return unique.sort((a, b) => {
    const rankA = platformRank(a)
    const rankB = platformRank(b)
    if (rankA !== -1 || rankB !== -1) {
      if (rankA === -1) return 1
      if (rankB === -1) return -1
      return rankA - rankB
    }
    return a.localeCompare(b)
  })
}

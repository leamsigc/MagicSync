import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPublicSocials,
  publicSocialUrl,
  sortPlatformKeys
} from '../server/utils/live-socials.ts'

describe('public social links', () => {
  it('derives public URLs per platform and skips unsupported/invalid ones', () => {
    assert.equal(publicSocialUrl('facebook', { accountId: '123456789' }), 'https://www.facebook.com/123456789')
    assert.equal(publicSocialUrl('facebook', { accountId: 'my-page' }), null)
    assert.equal(publicSocialUrl('youtube', { accountId: 'UC123abc' }), 'https://www.youtube.com/channel/UC123abc')
    assert.equal(publicSocialUrl('youtube', { accountId: 'bad/id' }), null)
    assert.equal(publicSocialUrl('twitch', { accountName: '@Streamer_1' }), 'https://www.twitch.tv/streamer_1')
    assert.equal(publicSocialUrl('kick', { accountName: 'KickUser' }), 'https://kick.com/kickuser')
    assert.equal(publicSocialUrl('tiktok', { accountName: '@tiktok.user' }), 'https://www.tiktok.com/@tiktok.user')
    assert.equal(publicSocialUrl('instagram', { accountName: '@insta_user' }), 'https://www.instagram.com/insta_user/')
    assert.equal(publicSocialUrl('twitter', { accountName: '@jack' }), 'https://x.com/jack')
    assert.equal(publicSocialUrl('twitter', { accountName: 'bad name' }), null)
    assert.equal(publicSocialUrl('google', { accountId: '1', accountName: 'Google' }), null)
  })

  it('dedupes, sorts streaming platforms first and never returns accountId', () => {
    const links = buildPublicSocials([
      { platform: 'twitter', accountId: 't1', accountName: 'streamer' },
      { platform: 'twitch', accountId: 'tw1', accountName: 'Streamer' },
      { platform: 'twitch', accountId: 'tw1', accountName: 'Streamer' },
      { platform: 'youtube', accountId: 'UC123', accountName: 'Streamer TV' },
      { platform: 'facebook', accountId: 'not-numeric', accountName: 'Ignored' },
      { platform: 'instagram', accountId: 'ig1', accountName: 'streamer.ig' },
      { platform: 'kick', accountId: 'k1', accountName: 'StreamerKick' },
      { platform: 'tiktok', accountId: 'tt1', accountName: 'streamer.tt' },
      { platform: 'discord', accountId: 'd1', accountName: 'Discord' }
    ])
    assert.deepEqual(links.map(link => link.platform), [
      'twitch', 'youtube', 'kick', 'tiktok', 'instagram', 'twitter'
    ])
    assert.deepEqual(links[0], {
      platform: 'twitch',
      label: 'Twitch',
      accountName: 'Streamer',
      url: 'https://www.twitch.tv/streamer'
    })
    assert.deepEqual(links[1], {
      platform: 'youtube',
      label: 'YouTube',
      accountName: 'Streamer TV',
      url: 'https://www.youtube.com/channel/UC123'
    })
    assert.deepEqual(links[5], {
      platform: 'twitter',
      label: 'X',
      accountName: 'streamer',
      url: 'https://x.com/streamer'
    })
    for (const link of links) {
      assert.equal('accountId' in link, false)
      assert.equal('accessToken' in link, false)
    }
  })

  it('sorts platform keys with streaming first and excludes custom', () => {
    assert.deepEqual(sortPlatformKeys(['twitter', 'youtube', 'custom', 'twitch', 'twitch', 'kick']), [
      'twitch', 'youtube', 'kick', 'twitter'
    ])
    assert.deepEqual(sortPlatformKeys([]), [])
  })
})

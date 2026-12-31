import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  createFacebookLiveVideo,
  endFacebookLiveVideo,
  extractStreamKey
} from '../server/services/facebook-live.service.ts'

describe('facebook live stream key extraction', () => {
  it('takes the FB-... token from stream_url', () => {
    const key = extractStreamKey(
      'rtmps://live-api-s.facebook.com:443/rtmp/FB-122139962733267888-0-Ab6pshXzGAZTVJzJFDzFFJ1BAbC'
    )
    assert.equal(key, 'FB-122139962733267888-0-Ab6pshXzGAZTVJzJFDzFFJ1BAbC')
  })

  it('keeps the signed query string from secure_stream_url', () => {
    const key = extractStreamKey(
      'rtmps://live-api-s.facebook.com:443/rtmp/122139962733267888?s_bl=1&s_psm=1&s_pw=abc'
    )
    assert.equal(key, '122139962733267888?s_bl=1&s_psm=1&s_pw=abc')
  })

  it('returns an empty key for an empty url', () => {
    assert.equal(extractStreamKey(''), '')
  })

  it('reads the FB- stream key back from the live video after create', async () => {
    const originalFetch = globalThis.fetch
    const calls: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push(`${init?.method ?? 'GET'} ${url.split('?')[0]}`)
      if (url.includes('/live_videos') && init?.method === 'POST') {
        return jsonResponse({
          id: '122139964455267888',
          stream_url: 'rtmps://live-api-s.facebook.com:443/rtmp/122139964455267888?s_bl=1&s_pw=token',
          secure_stream_url: 'rtmps://live-api-s.facebook.com:443/rtmp/122139964455267888?s_bl=1&s_pw=token'
        })
      }
      if (url.includes('/122139964455267888?')) {
        return jsonResponse({
          stream_url: 'rtmps://live-api-s.facebook.com:443/rtmp/FB-122139964455267888-0-AbC123',
          secure_stream_url: 'rtmps://live-api-s.facebook.com:443/rtmp/122139964455267888?s_bl=1&s_pw=token'
        })
      }
      return jsonResponse({ error: { message: 'unexpected' } }, 404)
    }) as typeof fetch
    try {
      const result = await createFacebookLiveVideo({
        accessToken: 'page-token',
        pageId: 'page-1',
        title: 'Test'
      })
      assert.equal(result.liveVideoId, '122139964455267888')
      assert.equal(result.streamKey, 'FB-122139964455267888-0-AbC123')
      assert.equal(result.secureRtmpUrl, 'rtmps://live-api-s.facebook.com:443/rtmp/FB-122139964455267888-0-AbC123')
      assert.equal(calls.length, 2)
      assert.match(calls[1]!, /^GET .*\/122139964455267888$/)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('ends the live video with end_live_video=true', async () => {
    const originalFetch = globalThis.fetch
    let seenUrl = ''
    let seenBody = ''
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input)
      seenBody = String(init?.body ?? '')
      return jsonResponse({ success: true })
    }) as typeof fetch
    try {
      await endFacebookLiveVideo({
        accessToken: 'page-token',
        liveVideoId: '122139964455267888'
      })
      assert.match(seenUrl, /\/122139964455267888$/)
      assert.match(seenBody, /end_live_video=true/)
      assert.match(seenBody, /access_token=page-token/)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('keeps the signed suffix when the read-back fails', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/live_videos') && init?.method === 'POST') {
        return jsonResponse({
          id: '122139964455267888',
          stream_url: 'rtmps://live-api-s.facebook.com:443/rtmp/122139964455267888?s_bl=1&s_pw=token'
        })
      }
      return jsonResponse({ error: { message: 'nope' } }, 500)
    }) as typeof fetch
    try {
      const result = await createFacebookLiveVideo({
        accessToken: 'page-token',
        pageId: 'page-1',
        title: 'Test'
      })
      assert.equal(result.streamKey, '122139964455267888?s_bl=1&s_pw=token')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

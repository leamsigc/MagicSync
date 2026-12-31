import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { endYouTubeLiveBroadcast } from '../server/services/youtube-live.service.ts'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('youtube end broadcast', () => {
  it('transitions a live broadcast to complete', async () => {
    const originalFetch = globalThis.fetch
    const calls: Array<{ url: string, method: string }> = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method ?? 'GET' })
      return jsonResponse({ id: 'broadcast-1', status: { lifeCycleStatus: 'complete' } })
    }) as typeof fetch
    try {
      await endYouTubeLiveBroadcast({
        accessToken: 'yt-token',
        broadcastId: 'broadcast-1'
      })
      assert.equal(calls.length, 1)
      assert.equal(calls[0]!.method, 'POST')
      assert.match(calls[0]!.url, /liveBroadcasts\/transition/)
      assert.match(calls[0]!.url, /broadcastStatus=complete/)
      assert.match(calls[0]!.url, /id=broadcast-1/)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('deletes a broadcast that never started', async () => {
    const originalFetch = globalThis.fetch
    const calls: Array<{ url: string, method: string }> = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ url, method })
      if (url.includes('/liveBroadcasts/transition')) {
        return jsonResponse({ error: { message: 'invalid transition' } }, 400)
      }
      if (method === 'GET' && url.includes('/liveBroadcasts?')) {
        return jsonResponse({ items: [{ status: { lifeCycleStatus: 'ready' } }] })
      }
      return new Response(null, { status: 204 })
    }) as typeof fetch
    try {
      await endYouTubeLiveBroadcast({
        accessToken: 'yt-token',
        broadcastId: 'broadcast-2'
      })
      assert.equal(calls.length, 3)
      assert.match(calls[1]!.url, /liveBroadcasts\?part=status&id=broadcast-2/)
      assert.equal(calls[2]!.method, 'DELETE')
      assert.match(calls[2]!.url, /liveBroadcasts\?id=broadcast-2/)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('never deletes a broadcast that already went live', async () => {
    const originalFetch = globalThis.fetch
    const calls: Array<{ url: string, method: string }> = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ url, method })
      if (url.includes('/liveBroadcasts/transition')) {
        return jsonResponse({ error: { message: 'invalid transition' } }, 400)
      }
      return jsonResponse({ items: [{ status: { lifeCycleStatus: 'live' } }] })
    }) as typeof fetch
    try {
      await assert.rejects(
        () => endYouTubeLiveBroadcast({ accessToken: 'yt-token', broadcastId: 'broadcast-3' }),
        /YouTube end broadcast failed/
      )
      assert.equal(calls.length, 2)
      assert.equal(calls.some(call => call.method === 'DELETE'), false)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('treats an already complete broadcast as ended', async () => {
    const originalFetch = globalThis.fetch
    const calls: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push(`${init?.method ?? 'GET'} ${url}`)
      if (url.includes('/liveBroadcasts/transition')) {
        return jsonResponse({ error: { message: 'invalid transition' } }, 400)
      }
      return jsonResponse({ items: [{ status: { lifeCycleStatus: 'complete' } }] })
    }) as typeof fetch
    try {
      await endYouTubeLiveBroadcast({ accessToken: 'yt-token', broadcastId: 'broadcast-4' })
      assert.equal(calls.length, 2)
      assert.equal(calls.some(call => call.startsWith('DELETE')), false)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  isUploadedFanMediaPath,
  normalizeFanMediaInput,
  parseYouTubeId,
  youtubeThumbnailUrl
} from '../server/utils/live-media.ts'

describe('YouTube URL parsing', () => {
  it('extracts ids from watch, youtu.be and shorts URLs', () => {
    assert.equal(parseYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ')
    assert.equal(parseYouTubeId('https://youtube.com/watch?v=abc123&t=30'), 'abc123')
    assert.equal(parseYouTubeId('https://youtu.be/abc123'), 'abc123')
    assert.equal(parseYouTubeId('https://www.youtube.com/shorts/shortId1'), 'shortId1')
    assert.equal(parseYouTubeId('youtube.com/watch?v=bareHost1'), 'bareHost1')
    assert.equal(parseYouTubeId('https://m.youtube.com/watch?v=abc123'), 'abc123')
  })

  it('rejects non-YouTube and unsafe URLs', () => {
    assert.equal(parseYouTubeId('https://example.com/watch?v=abc123'), null)
    assert.equal(parseYouTubeId('javascript:alert(1)'), null)
    assert.equal(parseYouTubeId('data:text/html,hi'), null)
    assert.equal(parseYouTubeId('//youtube.com/watch?v=abc123'), null)
    assert.equal(parseYouTubeId('https://www.youtube.com/watch?v='), null)
    assert.equal(parseYouTubeId('https://www.youtube.com/watch?v=bad!id'), null)
    assert.equal(parseYouTubeId(''), null)
    assert.equal(parseYouTubeId(null), null)
  })
})

describe('fan media input normalization', () => {
  it('infers media types from URL/message', () => {
    const yt = normalizeFanMediaInput({ mediaUrl: 'https://www.youtube.com/watch?v=abc123' })
    assert.equal(yt.mediaType, 'youtube')
    assert.equal(yt.mediaUrl, 'https://www.youtube.com/watch?v=abc123')
    assert.equal(yt.thumbnailUrl, youtubeThumbnailUrl('abc123'))

    const image = normalizeFanMediaInput({ mediaUrl: 'https://cdn.example.com/photo.jpg' })
    assert.equal(image.mediaType, 'image')
    assert.equal(image.mediaUrl, 'https://cdn.example.com/photo.jpg')

    const message = normalizeFanMediaInput({ message: '  hello chat  ' })
    assert.equal(message.mediaType, 'message')
    assert.equal(message.message, 'hello chat')
  })

  it('normalizes YouTube media and derives or keeps a thumbnail', () => {
    const short = normalizeFanMediaInput({ mediaType: 'youtube', mediaUrl: 'https://youtu.be/abc123' })
    assert.equal(short.mediaUrl, 'https://www.youtube.com/watch?v=abc123')
    assert.equal(short.thumbnailUrl, 'https://i.ytimg.com/vi/abc123/hqdefault.jpg')

    const custom = normalizeFanMediaInput({
      mediaType: 'youtube',
      mediaUrl: 'https://www.youtube.com/shorts/abc123',
      thumbnailUrl: 'https://cdn.example.com/thumb.jpg',
      mediaTitle: '  My clip  ',
      startSeconds: 5,
      durationSeconds: 15,
      seconds: 20
    })
    assert.deepEqual(custom, {
      mediaType: 'youtube',
      mediaUrl: 'https://www.youtube.com/watch?v=abc123',
      thumbnailUrl: 'https://cdn.example.com/thumb.jpg',
      mediaTitle: 'My clip',
      startSeconds: 5,
      durationSeconds: 15,
      seconds: 20
    })

    assert.throws(() => normalizeFanMediaInput({ mediaType: 'youtube', mediaUrl: 'https://example.com/x' }), /YouTube/)
    assert.throws(() => normalizeFanMediaInput({ mediaType: 'youtube', mediaUrl: 'javascript:alert(1)' }), /YouTube/)
  })

  it('accepts safe image URLs and uploaded paths, rejecting unsafe/relative ones', () => {
    const https = normalizeFanMediaInput({ mediaType: 'image', mediaUrl: 'https://cdn.example.com/a.png' })
    assert.equal(https.mediaUrl, 'https://cdn.example.com/a.png')

    const uploaded = normalizeFanMediaInput({
      mediaType: 'image',
      mediaUrl: '/api/v1/live/fan/streamer/media/abc-123.png',
      thumbnailUrl: '/api/v1/live/fan/streamer/media/thumb.jpg'
    }, { handle: 'streamer' })
    assert.equal(uploaded.mediaUrl, '/api/v1/live/fan/streamer/media/abc-123.png')
    assert.equal(uploaded.thumbnailUrl, '/api/v1/live/fan/streamer/media/thumb.jpg')

    const absolute = normalizeFanMediaInput({
      mediaType: 'image',
      mediaUrl: '/api/v1/live/fan/streamer/media/abc-123.png'
    }, { handle: 'streamer', baseUrl: 'https://magicsync.dev' })
    assert.equal(absolute.mediaUrl, 'https://magicsync.dev/api/v1/live/fan/streamer/media/abc-123.png')

    for (const bad of [
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      '//evil.example/a.png',
      '/other/path.png',
      '/api/v1/live/fan/other/media/abc.png',
      'relative/path.png'
    ]) {
      assert.throws(
        () => normalizeFanMediaInput({ mediaType: 'image', mediaUrl: bad }, { handle: 'streamer' }),
        /mediaUrl/,
        bad
      )
    }
    assert.throws(() => normalizeFanMediaInput({ mediaType: 'image' }), /mediaUrl/)
  })

  it('validates messages and drops unsafe thumbnails', () => {
    const ok = normalizeFanMediaInput({ mediaType: 'message', message: ' hi ' })
    assert.equal(ok.message, 'hi')
    assert.equal(ok.mediaUrl, undefined)
    assert.equal(ok.thumbnailUrl, undefined)

    const withImage = normalizeFanMediaInput({
      mediaType: 'message',
      message: 'look',
      mediaUrl: 'https://cdn.example.com/a.png',
      thumbnailUrl: 'javascript:alert(1)'
    })
    assert.equal(withImage.mediaUrl, 'https://cdn.example.com/a.png')
    assert.equal(withImage.thumbnailUrl, undefined)

    assert.throws(() => normalizeFanMediaInput({ mediaType: 'message', message: '   ' }), /Message/)
    assert.throws(() => normalizeFanMediaInput({ mediaType: 'message', message: 'x'.repeat(501) }), /500/)
    assert.throws(() => normalizeFanMediaInput({ mediaType: 'message', message: 'hi', mediaUrl: '/bad.jpg' }), /mediaUrl/)
    assert.throws(() => normalizeFanMediaInput({ mediaType: 'gif', mediaUrl: 'https://example.com/a.gif' }), /mediaType/)
  })

  it('enforces the seconds bound and validates numeric fields', () => {
    assert.equal(
      normalizeFanMediaInput({ mediaType: 'image', mediaUrl: 'https://cdn.example.com/a.png', seconds: 30 }, { maxSeconds: 30 }).seconds,
      30
    )
    assert.throws(
      () => normalizeFanMediaInput({ mediaType: 'image', mediaUrl: 'https://cdn.example.com/a.png', seconds: 31 }, { maxSeconds: 30 }),
      /at most 30s/
    )
    assert.throws(
      () => normalizeFanMediaInput({ mediaType: 'image', mediaUrl: 'https://cdn.example.com/a.png', startSeconds: -1 }),
      /startSeconds/
    )
  })

  it('recognises uploaded media paths', () => {
    assert.equal(isUploadedFanMediaPath('/api/v1/live/fan/streamer/media/abc-123.png', 'streamer'), true)
    assert.equal(isUploadedFanMediaPath('/api/v1/live/fan/streamer/media/abc-123.png', 'other'), false)
    assert.equal(isUploadedFanMediaPath('/api/v1/live/fan/streamer/media/../evil.png'), false)
    assert.equal(isUploadedFanMediaPath('/api/v1/live/fan/streamer/media/abc.png/extra', 'streamer'), false)
  })
})

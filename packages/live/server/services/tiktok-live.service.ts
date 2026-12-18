export interface TikTokLiveVideoResult {
  liveVideoId: string
  streamKey: string
  rtmpUrl: string
  secureRtmpUrl: string
}

const TIKTOK_LIVE_LIMITATION = 'TikTok Live creation is not available via the current public TikTok OAuth APIs. TikTok RTMP ingest/chat requires approved TikTok Live partner access; use a custom RTMPS destination instead.'

export async function createTikTokLiveVideo(_input: {
  accessToken: string
  title: string
  description?: string
}): Promise<TikTokLiveVideoResult> {
  throw createError({ statusCode: 501, statusMessage: TIKTOK_LIVE_LIMITATION })
}

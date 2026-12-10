import { liveOverlayService } from '#layers/BaseLive/server/services/live-overlay.service'

/**
 * Public OBS chat overlay (browser source). Token-gated, no session.
 * Transparent background, chat bubbles, newest at the bottom.
 */
export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token')
  const resolved = token ? await liveOverlayService.resolve(token) : null
  if (!token || !resolved) {
    throw createError({ statusCode: 404, statusMessage: 'Overlay link is invalid or expired' })
  }

  setResponseHeader(event, 'Content-Type', 'text/html; charset=utf-8')
  setResponseHeader(event, 'Cache-Control', 'no-store')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MagicSync chat overlay</title>
<style>
  :root { color-scheme: dark; }
  html, body { margin: 0; height: 100%; background: transparent; }
  body {
    font-family: Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    display: flex; align-items: flex-end; justify-content: flex-start;
    padding: 24px; box-sizing: border-box;
  }
  #feed {
    display: flex; flex-direction: column; gap: 10px;
    max-height: 100%; overflow: hidden; width: min(680px, 92vw);
  }
  .msg {
    background: rgba(10, 12, 16, 0.62);
    border: 1px solid rgba(255, 255, 255, 0.10);
    border-radius: 14px; padding: 10px 14px;
    color: #f5f7fa; font-size: clamp(16px, 1.6vw, 24px); line-height: 1.35;
    box-shadow: 0 6px 22px rgba(0, 0, 0, 0.28);
    animation: in 180ms ease-out;
    word-break: break-word;
  }
  .author { color: #ffb36b; font-weight: 700; margin-right: 8px; }
  @keyframes in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
</style>
</head>
<body>
<div id="feed" aria-live="polite"></div>
<script>
  const feed = document.getElementById('feed')
  const source = new EventSource('/overlay/chat/${token}/stream')
  const MAX = 12
  source.onmessage = (event) => {
    try {
      const message = JSON.parse(event.data)
      if (!message || !message.message) return
      const row = document.createElement('div')
      row.className = 'msg'
      const author = document.createElement('span')
      author.className = 'author'
      author.textContent = message.authorName || message.platform
      const text = document.createElement('span')
      text.textContent = message.message
      row.appendChild(author)
      row.appendChild(text)
      feed.appendChild(row)
      while (feed.children.length > MAX) feed.removeChild(feed.firstChild)
    } catch {}
  }
  source.onerror = () => { /* EventSource reconnects automatically */ }
</script>
</body>
</html>`
})

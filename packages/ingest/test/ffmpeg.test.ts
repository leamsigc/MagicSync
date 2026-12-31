import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { startIngest, type RunningIngest } from '../src/ingest.ts'

let running: RunningIngest | null = null
let ffmpeg: ChildProcess | null = null

afterEach(async () => {
  if (ffmpeg && ffmpeg.exitCode === null) {
    ffmpeg.kill('SIGKILL')
    await new Promise((r) => ffmpeg!.once('exit', () => r(undefined)))
  }
  ffmpeg = null
  await running?.close()
  running = null
})

describe('ffmpeg end-to-end', () => {
  it('accepts an ffmpeg RTMP publish and serves FLV', async (t) => {
    let haveFfmpeg = true
    try {
      await new Promise<void>((resolve, reject) => {
        const probe = spawn('ffmpeg', ['-version'], { stdio: 'ignore' })
        probe.once('error', () => reject(new Error('missing')))
        probe.once('exit', (code) => (code === 0 ? resolve() : reject(new Error('bad exit'))))
      })
    } catch {
      haveFfmpeg = false
    }
    if (!haveFfmpeg) {
      t.skip('ffmpeg not on PATH')
      return
    }

    running = await startIngest({ bind: '127.0.0.1', port: 0, httpPort: 0, keys: ['ffmpeg-key'] })
    const url = `rtmp://127.0.0.1:${running.rtmpPort}/live/ffmpeg-key`
    ffmpeg = spawn('ffmpeg', [
      '-re',
      '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10',
      '-f', 'lavfi', '-i', 'sine=frequency=440',
      '-t', '2',
      '-c:v', 'libx264', '-preset', 'ultrafast',
      '-c:a', 'aac',
      '-f', 'flv', url,
    ], { stdio: 'ignore' })

    // Poll health until the publish is registered.
    const deadline = Date.now() + 8000
    let streams = 0
    while (Date.now() < deadline) {
      try {
        const health = await (await fetch(`http://127.0.0.1:${running.httpPort}/health`)).json() as { streams?: number }
        streams = health.streams ?? 0
      } catch {
        // Server still starting up.
      }
      if (streams >= 1) break
      await new Promise((r) => setTimeout(r, 100))
    }
    assert.equal(streams, 1, 'ffmpeg publish was not accepted')

    const controller = new AbortController()
    const response = await fetch(`http://127.0.0.1:${running.httpPort}/live/ffmpeg-key.flv`, { signal: controller.signal })
    assert.equal(response.status, 200)
    const reader = response.body!.getReader()
    const chunks: Buffer[] = []
    while (Buffer.concat(chunks).length < 13) {
      const chunk = await reader.read()
      assert.ok(!chunk.done, 'FLV response ended before header')
      chunks.push(Buffer.from(chunk.value!))
    }
    controller.abort()
    const first = Buffer.concat(chunks)
    assert.ok(first.length >= 13, 'expected FLV bytes')
    assert.deepEqual([...first.subarray(0, 3)], [0x46, 0x4c, 0x56])

    await new Promise<void>((resolve) => {
      if (ffmpeg!.exitCode !== null) return resolve()
      ffmpeg!.once('exit', () => resolve())
      setTimeout(resolve, 5000).unref?.()
    })
  })
})

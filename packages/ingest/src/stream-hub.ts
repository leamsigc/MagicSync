// Registry of active RTMP publishers and their buffered media.
//
// One publisher per stream key. A publisher's sequence headers (the first
// audio/video message, or a codec configuration message) and the latest
// metadata are kept separately so a new HTTP-FLV subscriber can start
// quickly; regular media tags live in a bounded ring (last 512 tags /
// ~2s of timestamps) for replay before live tags take over.

import type { Socket } from 'node:net'
import { MESSAGE_TYPES } from './rtmp.ts'

export interface MediaTag {
  type: number
  timestamp: number
  payload: Buffer
}

export interface Subscriber {
  /** Write one tag. Return false when the subscriber is too backed up. */
  write: (tag: MediaTag) => boolean
  /** Called when the publisher disconnects; end the subscriber cleanly. */
  onEnd?: () => void
}

export interface PublisherState {
  key: string
  socket: Socket
  streamName: string
  streamId: number
  connectedAt: number
  metadata: MediaTag | null
  audioSequenceHeader: MediaTag | null
  videoSequenceHeader: MediaTag | null
  buffered: MediaTag[]
  subscribers: Set<Subscriber>
  bytesReceived: number
  messagesReceived: number
  lastTimestamp: number | null
}

export const MAX_BUFFERED_TAGS = 512
export const BUFFER_WINDOW_MS = 2000

function isSequenceHeader(type: number, payload: Buffer): boolean {
  if (payload.length === 0) return false
  if (type === MESSAGE_TYPES.audio) {
    // AAC (soundFormat 10 in the high nibble) with packet type 0 = config.
    return (payload[0]! >> 4) === 10 && payload.length >= 2 && payload[1] === 0
  }
  if (type === MESSAGE_TYPES.video) {
    // AVC (codec id 7) with packet type 0 = sequence header.
    return (payload[0]! & 0x0f) === 7 && payload.length >= 2 && payload[1] === 0
  }
  return false
}

export class StreamHub {
  private publishers = new Map<string, PublisherState>()

  get count(): number {
    return this.publishers.size
  }

  get(key: string): PublisherState | undefined {
    return this.publishers.get(key)
  }

  allPublishers(): PublisherState[] {
    return [...this.publishers.values()]
  }

  isKeyTaken(key: string): boolean {
    return this.publishers.has(key)
  }

  tryRegister(key: string, socket: Socket, info: { streamName: string; streamId: number }): PublisherState | null {
    if (this.publishers.has(key)) return null
    const state: PublisherState = {
      key,
      socket,
      streamName: info.streamName,
      streamId: info.streamId,
      connectedAt: Date.now(),
      metadata: null,
      audioSequenceHeader: null,
      videoSequenceHeader: null,
      buffered: [],
      subscribers: new Set(),
      bytesReceived: 0,
      messagesReceived: 0,
      lastTimestamp: null,
    }
    this.publishers.set(key, state)
    return state
  }

  unregister(key: string, socket?: Socket): boolean {
    const state = this.publishers.get(key)
    if (!state) return false
    if (socket && state.socket !== socket) return false
    this.publishers.delete(key)
    for (const subscriber of [...state.subscribers]) {
      try {
        subscriber.onEnd?.()
      } catch {
        // Subscriber cleanup must never throw into the hub.
      }
    }
    state.subscribers.clear()
    return true
  }

  handleMedia(key: string | null, tag: MediaTag): void {
    if (!key) return
    const state = this.publishers.get(key)
    if (!state) return
    state.bytesReceived += tag.payload.length
    state.messagesReceived += 1
    state.lastTimestamp = tag.timestamp

    if (tag.type === MESSAGE_TYPES.scriptData) {
      state.metadata = tag
    } else if (tag.type === MESSAGE_TYPES.audio || tag.type === MESSAGE_TYPES.video) {
      const isHeader = isSequenceHeader(tag.type, tag.payload)
      const existing = tag.type === MESSAGE_TYPES.audio ? state.audioSequenceHeader : state.videoSequenceHeader
      if (isHeader || !existing) {
        if (tag.type === MESSAGE_TYPES.audio) state.audioSequenceHeader = tag
        else state.videoSequenceHeader = tag
      } else {
        this.pushBuffered(state, tag)
      }
    } else if (tag.type === MESSAGE_TYPES.aggregate) {
      // Aggregates are de-aggregated in the RTMP layer; a raw aggregate
      // reaching here is buffered as-is.
      this.pushBuffered(state, tag)
    }

    for (const subscriber of [...state.subscribers]) {
      let ok = false
      try {
        ok = subscriber.write(tag)
      } catch {
        ok = false
      }
      if (!ok) state.subscribers.delete(subscriber)
    }
  }

  private pushBuffered(state: PublisherState, tag: MediaTag): void {
    state.buffered.push(tag)
    const cutoff = state.lastTimestamp !== null ? state.lastTimestamp - BUFFER_WINDOW_MS : Number.NEGATIVE_INFINITY
    while (state.buffered.length > MAX_BUFFERED_TAGS || (state.buffered.length > 0 && state.buffered[0]!.timestamp < cutoff)) {
      state.buffered.shift()
    }
  }

  /** Snapshot to send a new subscriber before live tags: metadata, then
   *  sequence headers, then buffered regular tags. */
  getReplay(state: PublisherState): MediaTag[] {
    const replay: MediaTag[] = []
    if (state.metadata) replay.push(state.metadata)
    if (state.audioSequenceHeader) replay.push(state.audioSequenceHeader)
    if (state.videoSequenceHeader) replay.push(state.videoSequenceHeader)
    replay.push(...state.buffered)
    return replay
  }

  subscribe(
    key: string,
    subscriber: Subscriber,
  ): { unsubscribe: () => void; replay: MediaTag[] } | null {
    const state = this.publishers.get(key)
    if (!state) return null
    state.subscribers.add(subscriber)
    // Snapshot after registering: JS is single-threaded and the HTTP layer
    // writes the replay synchronously, so no live tag can interleave.
    const replay = this.getReplay(state)
    return {
      replay,
      unsubscribe: () => {
        state.subscribers.delete(subscriber)
      },
    }
  }
}

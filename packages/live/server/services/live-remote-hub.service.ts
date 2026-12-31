import {
  buildTipEvent,
  clampPreviewWidth,
  shouldSendPreview,
  type TipEventData
} from '../utils/live-remote-protocol'

/**
 * In-memory remote-control relay hub (single-instance first).
 *
 * Holds the outbound app WebSocket peers per (business, device), the
 * monitor SSE subscribers per device, and pending `request`/`response`
 * pairs for `POST …/control`. A multi-instance deployment needs a
 * shared pub/sub in front of this — same caveat as the chat relay.
 */

export interface ConnectedDevice {
  businessId: string
  deviceId: string
  send: (data: string) => void
  lastSeenAt: Date
}

type MonitorSubscriber = (payload: Record<string, unknown>) => void
type FanSubscriber = (payload: Record<string, unknown>) => void

interface PendingControl {
  resolve: (value: Record<string, unknown>) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

function deviceKey(businessId: string, deviceId: string): string {
  return `${businessId}:${deviceId}`
}

const devices = new Map<string, ConnectedDevice>()
const monitorSubscribers = new Map<string, Set<MonitorSubscriber>>()
const fanSubscribers = new Map<string, Set<FanSubscriber>>()
const pendingControls = new Map<string, PendingControl>()
const previewLastSent = new Map<string, number>()

export const liveRemoteHub = {
  registerDevice(businessId: string, deviceId: string, send: (data: string) => void): ConnectedDevice {
    const device: ConnectedDevice = { businessId, deviceId, send, lastSeenAt: new Date() }
    devices.set(deviceKey(businessId, deviceId), device)
    return device
  },

  unregisterDevice(businessId: string, deviceId: string): void {
    devices.delete(deviceKey(businessId, deviceId))
    previewLastSent.delete(deviceKey(businessId, deviceId))
  },

  getDevice(businessId: string, deviceId: string): ConnectedDevice | undefined {
    return devices.get(deviceKey(businessId, deviceId))
  },

  listConnected(businessId: string): ConnectedDevice[] {
    return [...devices.values()].filter(d => d.businessId === businessId)
  },

  touch(businessId: string, deviceId: string): void {
    const device = devices.get(deviceKey(businessId, deviceId))
    if (device) device.lastSeenAt = new Date()
  },

  sendToDevice(businessId: string, deviceId: string, payload: Record<string, unknown>): boolean {
    const device = devices.get(deviceKey(businessId, deviceId))
    if (!device) return false
    try {
      device.send(JSON.stringify(payload))
      return true
    } catch {
      return false
    }
  },

  /** Push a `tip` event to every connected device for the business. Returns devices reached. */
  pushTipEvent(businessId: string, data: TipEventData): number {
    const event = buildTipEvent(data)
    let reached = 0
    for (const device of this.listConnected(businessId)) {
      if (this.sendToDevice(businessId, device.deviceId, event)) reached++
    }
    return reached
  },

  /**
   * Issue an ActionRegistry op to one device and await its `response`
   * with a timeout. The app resolves `op` through its ActionRegistry.
   */
  async requestControl(
    businessId: string,
    deviceId: string,
    op: string,
    data: Record<string, unknown> = {},
    timeoutMs = 10_000
  ): Promise<Record<string, unknown>> {
    const device = devices.get(deviceKey(businessId, deviceId))
    if (!device) {
      throw createError({ statusCode: 404, statusMessage: `Device ${deviceId} is not connected` })
    }
    const id = crypto.randomUUID()
    const promise = new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingControls.delete(id)
        reject(createError({ statusCode: 504, statusMessage: `Device did not respond to ${op} within ${timeoutMs}ms` }))
      }, timeoutMs)
      timer.unref?.()
      pendingControls.set(id, { resolve, reject, timer })
    })
    try {
      device.send(JSON.stringify({ kind: 'request', id, op, data }))
    } catch {
      const pending = pendingControls.get(id)
      if (pending) {
        clearTimeout(pending.timer)
        pendingControls.delete(id)
      }
      throw createError({ statusCode: 502, statusMessage: 'Failed to send control request to device' })
    }
    return promise
  },

  /** Route an inbound device message. Returns a message to send back, if any. */
  handleDeviceMessage(businessId: string, deviceId: string, message: Record<string, unknown>): Record<string, unknown> | null {
    this.touch(businessId, deviceId)
    switch (message.kind) {
      case 'ping':
        return { kind: 'pong' }
      case 'response': {
        const id = typeof message.id === 'string' ? message.id : null
        const pending = id ? pendingControls.get(id) : undefined
        if (pending) {
          clearTimeout(pending.timer)
          pendingControls.delete(id)
          pending.resolve(message)
        }
        return null
      }
      case 'preview': {
        // Throttle (≤ 2 fps) and clamp (≤ 640 px) before forwarding to monitors.
        const key = deviceKey(businessId, deviceId)
        const now = Date.now()
        const width = typeof message.width === 'number' ? clampPreviewWidth(message.width) : undefined
        if (!shouldSendPreview(previewLastSent.get(key) ?? null, now)) return null
        previewLastSent.set(key, now)
        this.publishMonitor(businessId, deviceId, {
          kind: 'preview',
          ...(message.jpeg !== undefined ? { jpeg: message.jpeg } : {}),
          ...(width !== undefined ? { width } : {}),
          ...(typeof message.height === 'number' ? { height: message.height } : {}),
          ...(typeof message.ts === 'number' ? { ts: message.ts } : {})
        })
        return null
      }
      case 'state':
        this.publishMonitor(businessId, deviceId, { kind: 'state', data: message.data ?? {} })
        return null
      default:
        return null
    }
  },

  subscribeMonitor(businessId: string, deviceId: string, subscriber: MonitorSubscriber): () => void {
    const key = deviceKey(businessId, deviceId)
    let set = monitorSubscribers.get(key)
    if (!set) {
      set = new Set()
      monitorSubscribers.set(key, set)
    }
    set.add(subscriber)
    return () => {
      set?.delete(subscriber)
      if (set?.size === 0) monitorSubscribers.delete(key)
    }
  },

  publishMonitor(businessId: string, deviceId: string, payload: Record<string, unknown>): void {
    const set = monitorSubscribers.get(deviceKey(businessId, deviceId))
    if (!set) return
    for (const subscriber of [...set]) subscriber(payload)
  },

  /** Fan-page SSE: notify every subscriber of a public page when a capture lands. */
  subscribeFan(handle: string, subscriber: FanSubscriber): () => void {
    let set = fanSubscribers.get(handle)
    if (!set) {
      set = new Set()
      fanSubscribers.set(handle, set)
    }
    set.add(subscriber)
    return () => {
      set?.delete(subscriber)
      if (set?.size === 0) fanSubscribers.delete(handle)
    }
  },

  publishFanEvent(handle: string, payload: Record<string, unknown>): void {
    const set = fanSubscribers.get(handle)
    if (!set) return
    for (const subscriber of [...set]) subscriber(payload)
  }
}

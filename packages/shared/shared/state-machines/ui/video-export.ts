import { defineStateMachine } from '../../utils/state-machine'

export const VIDEO_EXPORT_STATES = ['idle', 'processing', 'completed', 'failed', 'cancelled'] as const
export type VideoExportState = typeof VIDEO_EXPORT_STATES[number]

export const VIDEO_EXPORT_EVENTS = ['START', 'COMPLETE', 'FAIL', 'CANCEL', 'RESET'] as const
export type VideoExportEvent = typeof VIDEO_EXPORT_EVENTS[number]

export const videoExportMachine = defineStateMachine<VideoExportState, VideoExportEvent>({
  id: 'ui.video-export',
  initial: 'idle',
  states: VIDEO_EXPORT_STATES,
  events: {
    START: [{ from: ['idle', 'processing', 'completed', 'failed', 'cancelled'], to: 'processing' }],
    COMPLETE: [{ from: ['processing'], to: 'completed' }],
    FAIL: [{ from: ['processing'], to: 'failed' }],
    CANCEL: [{ from: ['processing'], to: 'cancelled' }],
    RESET: [{ from: ['processing', 'completed', 'failed', 'cancelled'], to: 'idle' }],
  },
  labels: {
    idle: 'videoExport.flow.idle',
    processing: 'videoExport.flow.processing',
    completed: 'videoExport.flow.completed',
    failed: 'videoExport.flow.failed',
    cancelled: 'videoExport.flow.cancelled',
  },
  meta: { surface: '/app/tools/video-cropper', unusedStates: ['cancelled'] },
})

import { defineStateMachine } from '../../utils/state-machine'

export const MEDIA_UPLOAD_STATES = ['idle', 'dragging', 'uploading', 'done', 'error'] as const
export type MediaUploadState = typeof MEDIA_UPLOAD_STATES[number]

export const MEDIA_UPLOAD_EVENTS = ['DRAG_ENTER', 'DRAG_LEAVE', 'UPLOAD', 'UPLOADED', 'FAIL', 'RESET'] as const
export type MediaUploadEvent = typeof MEDIA_UPLOAD_EVENTS[number]

export const mediaUploadMachine = defineStateMachine<MediaUploadState, MediaUploadEvent>({
  id: 'ui.media-upload',
  initial: 'idle',
  states: MEDIA_UPLOAD_STATES,
  events: {
    DRAG_ENTER: [{ from: ['idle', 'done'], to: 'dragging' }],
    DRAG_LEAVE: [{ from: ['dragging'], to: 'idle' }],
    UPLOAD: [{ from: ['idle', 'dragging', 'done', 'error'], to: 'uploading' }],
    UPLOADED: [{ from: ['uploading'], to: 'done' }],
    FAIL: [{ from: ['uploading'], to: 'error' }],
    RESET: [{ from: ['done', 'error'], to: 'idle' }],
  },
  labels: {
    idle: 'media.upload.idle',
    dragging: 'media.upload.dragging',
    uploading: 'media.upload.uploading',
    done: 'media.upload.done',
    error: 'media.upload.error',
  },
  meta: { surface: 'asset upload' },
})

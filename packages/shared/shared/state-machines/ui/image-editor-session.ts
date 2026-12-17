import { defineStateMachine } from '../../utils/state-machine'

export const IMAGE_EDITOR_SESSION_STATES = ['booting', 'ready', 'ai_running', 'error'] as const
export type ImageEditorSessionState = typeof IMAGE_EDITOR_SESSION_STATES[number]

export const IMAGE_EDITOR_SESSION_EVENTS = ['BOOT', 'READY', 'AI_START', 'AI_DONE', 'FAIL', 'RESET'] as const
export type ImageEditorSessionEvent = typeof IMAGE_EDITOR_SESSION_EVENTS[number]

export const imageEditorSessionMachine = defineStateMachine<ImageEditorSessionState, ImageEditorSessionEvent>({
  id: 'ui.image-editor-session',
  initial: 'booting',
  states: IMAGE_EDITOR_SESSION_STATES,
  events: {
    BOOT: [{ from: ['error'], to: 'booting' }],
    READY: [{ from: ['booting'], to: 'ready' }],
    AI_START: [{ from: ['ready'], to: 'ai_running' }],
    AI_DONE: [{ from: ['ai_running'], to: 'ready' }],
    FAIL: [{ from: ['booting', 'ready', 'ai_running'], to: 'error' }],
    RESET: [{ from: ['error'], to: 'booting' }],
  },
  labels: {
    booting: 'imageEditor.flow.booting',
    ready: 'imageEditor.flow.ready',
    ai_running: 'imageEditor.flow.aiRunning',
    error: 'imageEditor.flow.error',
  },
  meta: { surface: '/tools/image-editor', modes: ['tool', 'panel', 'selection'] },
})

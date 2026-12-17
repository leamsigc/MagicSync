import { defineStateMachine } from '../../utils/state-machine'

export const DEVNULL_SETUP_STATES = ['idle', 'checking', 'generating', 'revoking', 'ready', 'error'] as const
export type DevnullSetupState = typeof DEVNULL_SETUP_STATES[number]

export const DEVNULL_SETUP_EVENTS = ['CHECK', 'CHECKED', 'GENERATE', 'GENERATED', 'REVOKE', 'REVOKED', 'FAIL', 'RESET'] as const
export type DevnullSetupEvent = typeof DEVNULL_SETUP_EVENTS[number]

export const devnullSetupMachine = defineStateMachine<DevnullSetupState, DevnullSetupEvent>({
  id: 'ui.devnull-setup',
  initial: 'idle',
  states: DEVNULL_SETUP_STATES,
  events: {
    CHECK: [{ from: ['idle', 'ready', 'error'], to: 'checking' }],
    CHECKED: [{ from: ['checking'], to: 'idle' }],
    GENERATE: [{ from: ['idle'], to: 'generating' }],
    GENERATED: [{ from: ['generating'], to: 'ready' }],
    REVOKE: [{ from: ['ready', 'idle'], to: 'revoking' }],
    REVOKED: [{ from: ['revoking'], to: 'idle' }],
    FAIL: [{ from: ['checking', 'generating', 'revoking'], to: 'error' }],
    RESET: [{ from: ['error', 'ready'], to: 'idle' }],
  },
  labels: {
    idle: 'devnull.flow.idle',
    checking: 'devnull.flow.checking',
    generating: 'devnull.flow.generating',
    revoking: 'devnull.flow.revoking',
    ready: 'devnull.flow.ready',
    error: 'devnull.flow.error',
  },
  meta: { surface: '/app/integrations' },
})

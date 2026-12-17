import { defineStateMachine } from '../../utils/state-machine'

export const CONNECTION_FLOW_STATES = [
  'idle',
  'connecting',
  'awaiting_callback',
  'choosing_page',
  'connected',
  'error',
] as const
export type ConnectionFlowState = typeof CONNECTION_FLOW_STATES[number]

export const CONNECTION_FLOW_EVENTS = [
  'CONNECT',
  'CALLBACK_RECEIVED',
  'PAGES_REQUIRED',
  'PAGE_CHOSEN',
  'CONNECTED',
  'FAIL',
  'RESET',
] as const
export type ConnectionFlowEvent = typeof CONNECTION_FLOW_EVENTS[number]

export const connectionFlowMachine = defineStateMachine<ConnectionFlowState, ConnectionFlowEvent>({
  id: 'ui.connection-flow',
  initial: 'idle',
  states: CONNECTION_FLOW_STATES,
  events: {
    CONNECT: [{ from: ['idle', 'error'], to: 'connecting' }],
    CALLBACK_RECEIVED: [{ from: ['connecting', 'awaiting_callback'], to: 'connected' }],
    PAGES_REQUIRED: [{ from: ['awaiting_callback', 'connected'], to: 'choosing_page' }],
    PAGE_CHOSEN: [{ from: ['choosing_page'], to: 'connected' }],
    CONNECTED: [{ from: ['connecting', 'choosing_page'], to: 'connected' }],
    FAIL: [{ from: ['connecting', 'awaiting_callback', 'choosing_page'], to: 'error' }],
    RESET: [{ from: ['connected', 'error'], to: 'idle' }],
  },
  labels: {
    idle: 'connection.flow.idle',
    connecting: 'connection.flow.connecting',
    awaiting_callback: 'connection.flow.awaitingCallback',
    choosing_page: 'connection.flow.choosingPage',
    connected: 'connection.flow.connected',
    error: 'connection.flow.error',
  },
  meta: { surface: '/app/integrations' },
})

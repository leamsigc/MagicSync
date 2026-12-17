import { defineStateMachine } from '../../utils/state-machine'

export const PUBLISH_DESTINATION_STATES = [
  'idle',
  'inspecting',
  'previewing',
  'preparing',
  'publishing',
  'verifying',
  'done',
  'error',
] as const
export type PublishDestinationState = typeof PUBLISH_DESTINATION_STATES[number]

export const PUBLISH_DESTINATION_EVENTS = [
  'INSPECT',
  'INSPECTED',
  'PREVIEW',
  'PREVIEWED',
  'PREPARE',
  'PREPARED',
  'PUBLISH',
  'PUBLISHED',
  'VERIFY',
  'VERIFIED',
  'FAIL',
  'RESET',
] as const
export type PublishDestinationEvent = typeof PUBLISH_DESTINATION_EVENTS[number]

export const publishDestinationMachine = defineStateMachine<PublishDestinationState, PublishDestinationEvent>({
  id: 'ui.publish-destination',
  initial: 'idle',
  states: PUBLISH_DESTINATION_STATES,
  events: {
    INSPECT: [{ from: ['idle'], to: 'inspecting' }],
    INSPECTED: [{ from: ['inspecting'], to: 'idle' }],
    PREVIEW: [{ from: ['idle'], to: 'previewing' }],
    PREVIEWED: [{ from: ['previewing'], to: 'idle' }],
    PREPARE: [{ from: ['idle'], to: 'preparing' }],
    PREPARED: [{ from: ['preparing'], to: 'idle' }],
    PUBLISH: [{ from: ['idle'], to: 'publishing' }],
    PUBLISHED: [{ from: ['publishing'], to: 'verifying' }],
    VERIFY: [{ from: ['idle'], to: 'verifying' }],
    VERIFIED: [{ from: ['verifying'], to: 'done' }],
    FAIL: [{ from: ['inspecting', 'previewing', 'preparing', 'publishing', 'verifying'], to: 'error' }],
    RESET: [
      { from: ['inspecting', 'previewing', 'preparing', 'publishing', 'verifying'], to: 'idle' },
      { from: ['done', 'error'], to: 'idle' },
    ],
  },
  labels: {
    idle: 'publish.flow.idle',
    inspecting: 'publish.flow.inspecting',
    previewing: 'publish.flow.previewing',
    preparing: 'publish.flow.preparing',
    publishing: 'publish.flow.publishing',
    verifying: 'publish.flow.verifying',
    done: 'publish.flow.done',
    error: 'publish.flow.error',
  },
  meta: { surface: '/app/business/[id]/publish' },
})

import type { AssertNever } from '#layers/BaseShared/shared/types/state-machine'
import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'
import type { LiveDestinationStatus } from '../live/live'

export const LIVE_DESTINATION_STATES = ['pending', 'ready', 'live', 'error', 'ended'] as const
export type LiveDestinationState = typeof LIVE_DESTINATION_STATES[number]

type _NoMissingState = AssertNever<Exclude<LiveDestinationStatus, LiveDestinationState>>

export const LIVE_DESTINATION_EVENTS = ['PREPARE', 'GO_LIVE', 'FAIL', 'END'] as const
export type LiveDestinationEvent = typeof LIVE_DESTINATION_EVENTS[number]

export const liveDestinationMachine = defineStateMachine<LiveDestinationState, LiveDestinationEvent>({
  id: 'live-destination',
  initial: 'pending',
  states: LIVE_DESTINATION_STATES,
  terminal: ['ended'],
  events: {
    PREPARE: [{ from: ['pending'], to: 'ready', actors: ['human', 'system'] }],
    GO_LIVE: [{ from: ['ready'], to: 'live', actors: ['system'] }],
    FAIL: [{ from: ['pending', 'ready', 'live'], to: 'error', actors: ['system'] }],
    END: [{ from: ['pending', 'ready', 'live', 'error'], to: 'ended', actors: ['human', 'system'] }],
  },
  labels: {
    pending: 'liveDestination.state.pending',
    ready: 'liveDestination.state.ready',
    live: 'liveDestination.state.live',
    error: 'liveDestination.state.error',
    ended: 'liveDestination.state.ended',
  },
  meta: { domain: 'live', owner: 'liveSessionService', unusedStates: ['live', 'error'] },
})

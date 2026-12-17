import type { AssertNever } from '#layers/BaseShared/shared/types/state-machine'
import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'
import type { LiveSessionStatus } from '../live/live'

export const LIVE_SESSION_STATES = ['created', 'live', 'ended'] as const
export type LiveSessionState = typeof LIVE_SESSION_STATES[number]

type _NoMissingState = AssertNever<Exclude<LiveSessionStatus, LiveSessionState>>

export const LIVE_SESSION_EVENTS = ['START', 'REARM', 'END'] as const
export type LiveSessionEvent = typeof LIVE_SESSION_EVENTS[number]

export const liveSessionMachine = defineStateMachine<LiveSessionState, LiveSessionEvent>({
  id: 'live-session',
  initial: 'created',
  states: LIVE_SESSION_STATES,
  terminal: ['ended'],
  events: {
    START: [{ from: ['created'], to: 'live', actors: ['human', 'system'] }],
    /** Already live: re-arm the chat relay without changing the status. */
    REARM: [{ from: ['live'], to: 'live', actors: ['human', 'system'] }],
    END: [{ from: ['created', 'live', 'ended'], to: 'ended', actors: ['human', 'system'] }],
  },
  labels: {
    created: 'liveSession.state.created',
    live: 'liveSession.state.live',
    ended: 'liveSession.state.ended',
  },
  meta: { domain: 'live', owner: 'liveSessionService' },
})

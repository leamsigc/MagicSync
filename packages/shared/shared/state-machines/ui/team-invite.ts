import { defineStateMachine } from '../../utils/state-machine'

export const TEAM_INVITE_STATES = ['idle', 'inviting', 'invited', 'error'] as const
export type TeamInviteState = typeof TEAM_INVITE_STATES[number]

export const TEAM_INVITE_EVENTS = ['INVITE', 'INVITED', 'FAIL', 'RESET'] as const
export type TeamInviteEvent = typeof TEAM_INVITE_EVENTS[number]

export const teamInviteMachine = defineStateMachine<TeamInviteState, TeamInviteEvent>({
  id: 'ui.team-invite',
  initial: 'idle',
  states: TEAM_INVITE_STATES,
  events: {
    INVITE: [{ from: ['idle', 'invited', 'error'], to: 'inviting' }],
    INVITED: [{ from: ['inviting'], to: 'invited' }],
    FAIL: [{ from: ['inviting'], to: 'error' }],
    RESET: [{ from: ['invited', 'error'], to: 'idle' }],
  },
  labels: {
    idle: 'team.invite.idle',
    inviting: 'team.invite.inviting',
    invited: 'team.invite.invited',
    error: 'team.invite.error',
  },
  meta: { surface: 'business team panel' },
})

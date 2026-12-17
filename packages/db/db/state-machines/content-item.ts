import type { AssertNever } from '#layers/BaseShared/shared/types/state-machine'
import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'
import type { ContentItemState } from '../content/board'

export const CONTENT_ITEM_STATES = [
  'idea',
  'drafting',
  'review_required',
  'scheduled',
  'published',
  'failed',
  'archived',
] as const
export type ContentItemStateName = typeof CONTENT_ITEM_STATES[number]

type _NoMissingState = AssertNever<Exclude<ContentItemState, ContentItemStateName>>

export const CONTENT_ITEM_EVENTS = ['MOVE'] as const
export type ContentItemEvent = typeof CONTENT_ITEM_EVENTS[number]

export const contentItemMachine = defineStateMachine<ContentItemStateName, ContentItemEvent>({
  id: 'content-item',
  initial: 'idea',
  states: CONTENT_ITEM_STATES,
  terminal: ['archived'],
  events: {
    MOVE: [
      { from: ['idea'], to: 'drafting' },
      { from: ['idea'], to: 'failed' },
      { from: ['idea'], to: 'archived', actors: ['human'] },
      { from: ['drafting'], to: 'idea' },
      { from: ['drafting'], to: 'review_required' },
      { from: ['drafting'], to: 'failed' },
      { from: ['review_required'], to: 'drafting' },
      { from: ['review_required'], to: 'scheduled', actors: ['human'] },
      { from: ['review_required'], to: 'failed' },
      { from: ['scheduled'], to: 'published', actors: ['human', 'system'] },
      { from: ['scheduled'], to: 'failed' },
      { from: ['published'], to: 'review_required', actors: ['human'] },
      { from: ['published'], to: 'archived', actors: ['human'] },
      { from: ['failed'], to: 'idea' },
      { from: ['failed'], to: 'archived', actors: ['human'] },
    ],
  },
  labels: {
    idea: 'contentItem.state.idea',
    drafting: 'contentItem.state.drafting',
    review_required: 'contentItem.state.reviewRequired',
    scheduled: 'contentItem.state.scheduled',
    published: 'contentItem.state.published',
    failed: 'contentItem.state.failed',
    archived: 'contentItem.state.archived',
  },
  meta: {
    domain: 'content',
    owner: 'contentBoardService',
    columns: {
      idea: 'planned',
      failed: 'planned',
      review_required: 'approved',
      drafting: 'writing',
      scheduled: 'published',
      published: 'published',
      archived: null,
    },
    columnOrder: ['planned', 'approved', 'writing', 'published'],
    // Legal moves the board offers: legality is wider than exposure.
    boardMoves: {
      idea: ['drafting'],
      failed: ['idea'],
      drafting: ['idea', 'review_required'],
      review_required: ['drafting'],
      scheduled: ['published'],
      published: ['review_required'],
    },
  },
})

export const AGENT_FORBIDDEN_TARGETS: readonly ContentItemStateName[] = CONTENT_ITEM_STATES.filter(
  state => agentCanReach(state) === false,
)

function agentCanReach(state: ContentItemStateName): boolean {
  const incoming = contentItemMachine.events.MOVE.filter(transition => transition.to === state)
  if (incoming.length === 0) return false
  return incoming.some(transition => (transition.actors ?? ['human', 'agent', 'system']).includes('agent'))
}

import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'

export const POST_STATES = ['draft', 'pending', 'published', 'failed'] as const
export type PostState = typeof POST_STATES[number]

export const POST_EVENTS = [
  'SAVE_DRAFT',
  'SCHEDULE',
  'RESCHEDULE',
  'PUBLISH_NOW',
  'PUBLISH_SUCCEEDED',
  'PUBLISH_FAILED',
  'RETRY',
  'REOPEN',
] as const
export type PostEvent = typeof POST_EVENTS[number]

export const postMachine = defineStateMachine<PostState, PostEvent>({
  id: 'post',
  initial: 'draft',
  states: POST_STATES,
  events: {
    SAVE_DRAFT: [{ from: ['draft', 'pending', 'failed', 'published'], to: 'draft', actors: ['human'] }],
    SCHEDULE: [{ from: ['draft', 'failed'], to: 'pending', actors: ['human', 'agent'] }],
    RESCHEDULE: [{ from: ['pending'], to: 'pending', actors: ['human', 'agent'] }],
    PUBLISH_NOW: [{ from: ['draft', 'pending', 'failed'], to: 'published', actors: ['human'] }],
    PUBLISH_SUCCEEDED: [{ from: ['pending', 'published', 'failed'], to: 'published', actors: ['system'] }],
    PUBLISH_FAILED: [{ from: ['pending', 'published', 'failed'], to: 'failed', actors: ['system'] }],
    RETRY: [{ from: ['failed'], to: 'pending', actors: ['human', 'system'] }],
    REOPEN: [{ from: ['published'], to: 'pending', actors: ['human', 'system'] }],
  },
  labels: {
    draft: 'post.state.draft',
    pending: 'post.state.pending',
    published: 'post.state.published',
    failed: 'post.state.failed',
  },
  meta: { domain: 'scheduling', owner: 'postService' },
})

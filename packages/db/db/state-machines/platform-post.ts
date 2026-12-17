import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'

export const PLATFORM_POST_STATES = ['pending', 'published', 'failed'] as const
export type PlatformPostState = typeof PLATFORM_POST_STATES[number]

export const PLATFORM_POST_EVENTS = ['PUBLISH_SUCCEEDED', 'PUBLISH_FAILED', 'RETRY'] as const
export type PlatformPostEvent = typeof PLATFORM_POST_EVENTS[number]

export const platformPostMachine = defineStateMachine<PlatformPostState, PlatformPostEvent>({
  id: 'platform-post',
  initial: 'pending',
  states: PLATFORM_POST_STATES,
  events: {
    PUBLISH_SUCCEEDED: [{ from: ['pending', 'published', 'failed'], to: 'published', actors: ['system'] }],
    PUBLISH_FAILED: [{ from: ['pending', 'published', 'failed'], to: 'failed', actors: ['system'] }],
    RETRY: [{ from: ['failed'], to: 'pending', actors: ['human', 'system'] }],
  },
  labels: {
    pending: 'platformPost.state.pending',
    published: 'platformPost.state.published',
    failed: 'platformPost.state.failed',
  },
  meta: { domain: 'scheduling', owner: 'AutoPost.service' },
})

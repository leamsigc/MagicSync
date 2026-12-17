import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'

export const PUBLISH_JOB_STATES = ['queued', 'running', 'succeeded', 'failed', 'conflict', 'cancelled'] as const
export type PublishJobState = typeof PUBLISH_JOB_STATES[number]

export const PUBLISH_JOB_EVENTS = ['EXECUTE', 'SUCCEED', 'FAIL', 'CONFLICT', 'RETRY', 'CANCEL'] as const
export type PublishJobEvent = typeof PUBLISH_JOB_EVENTS[number]

export const publishJobMachine = defineStateMachine<PublishJobState, PublishJobEvent>({
  id: 'publish-job',
  initial: 'queued',
  states: PUBLISH_JOB_STATES,
  terminal: ['succeeded', 'cancelled'],
  events: {
    EXECUTE: [{ from: ['queued', 'failed', 'conflict'], to: 'running', actors: ['human', 'system'], guard: 'artifactApproved' }],
    SUCCEED: [{ from: ['running'], to: 'succeeded', actors: ['system'] }],
    FAIL: [{ from: ['running'], to: 'failed', actors: ['system'] }],
    CONFLICT: [{ from: ['running'], to: 'conflict', actors: ['system'] }],
    RETRY: [
      { from: ['failed'], to: 'failed', actors: ['human'] },
      { from: ['conflict'], to: 'conflict', actors: ['human'] },
    ],
    CANCEL: [{ from: ['queued', 'failed', 'conflict'], to: 'cancelled', actors: ['human'] }],
  },
  labels: {
    queued: 'publishJob.state.queued',
    running: 'publishJob.state.running',
    succeeded: 'publishJob.state.succeeded',
    failed: 'publishJob.state.failed',
    conflict: 'publishJob.state.conflict',
    cancelled: 'publishJob.state.cancelled',
  },
  meta: { domain: 'publishing', owner: 'publishingService', unusedStates: ['cancelled'] },
})

import type { AssertNever } from '#layers/BaseShared/shared/types/state-machine'
import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'
import type { PipelineStatus } from '../pipelines/pipelines'

export const PIPELINE_RUN_STATES = [
  'queued',
  'running',
  'waiting_input',
  'waiting_review',
  'changes_requested',
  'completed',
  'failed',
  'cancelled',
] as const
export type PipelineRunState = typeof PIPELINE_RUN_STATES[number]

type _NoMissingState = AssertNever<Exclude<PipelineStatus, PipelineRunState>>

export const PIPELINE_RUN_EVENTS = [
  'START',
  'WAIT_FOR_INPUT',
  'RESUME_INPUT',
  'WAIT_FOR_REVIEW',
  'APPROVE',
  'REQUEST_CHANGES',
  'RESUME_CHANGES',
  'COMPLETE',
  'FAIL',
  'CANCEL',
] as const
export type PipelineRunEvent = typeof PIPELINE_RUN_EVENTS[number]

export const pipelineRunMachine = defineStateMachine<PipelineRunState, PipelineRunEvent>({
  id: 'pipeline-run',
  initial: 'queued',
  states: PIPELINE_RUN_STATES,
  terminal: ['completed', 'failed', 'cancelled'],
  events: {
    START: [{ from: ['queued'], to: 'running', actors: ['human', 'system'] }],
    WAIT_FOR_INPUT: [{ from: ['running'], to: 'waiting_input', actors: ['system'] }],
    RESUME_INPUT: [{ from: ['waiting_input'], to: 'running', actors: ['human', 'system'] }],
    WAIT_FOR_REVIEW: [{ from: ['running'], to: 'waiting_review', actors: ['system'] }],
    APPROVE: [{ from: ['waiting_review'], to: 'running', actors: ['human'] }],
    REQUEST_CHANGES: [{ from: ['waiting_review'], to: 'changes_requested', actors: ['human'] }],
    RESUME_CHANGES: [{ from: ['changes_requested'], to: 'running', actors: ['human', 'system'] }],
    COMPLETE: [{ from: ['running'], to: 'completed', actors: ['system'] }],
    FAIL: [{ from: ['running', 'waiting_input', 'waiting_review', 'changes_requested'], to: 'failed', actors: ['system'] }],
    CANCEL: [{ from: ['queued', 'running', 'waiting_input', 'waiting_review', 'changes_requested'], to: 'cancelled', actors: ['human'] }],
  },
  labels: {
    queued: 'pipelineRun.state.queued',
    running: 'pipelineRun.state.running',
    waiting_input: 'pipelineRun.state.waitingInput',
    waiting_review: 'pipelineRun.state.waitingReview',
    changes_requested: 'pipelineRun.state.changesRequested',
    completed: 'pipelineRun.state.completed',
    failed: 'pipelineRun.state.failed',
    cancelled: 'pipelineRun.state.cancelled',
  },
  meta: { domain: 'agent', owner: 'pipelineService', approvalGate: true },
})

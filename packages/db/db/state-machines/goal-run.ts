import type { AssertNever } from '#layers/BaseShared/shared/types/state-machine'
import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'
import type { GoalRunStatus } from '../pipelines/goal-runs'

export const GOAL_RUN_STATES = [
  'planning',
  'running',
  'waiting_for_approval',
  'completed',
  'failed',
  'cancelled',
] as const
export type GoalRunState = typeof GOAL_RUN_STATES[number]

type _NoMissingState = AssertNever<Exclude<GoalRunStatus, GoalRunState>>

export const GOAL_RUN_EVENTS = ['PLAN', 'PAUSE_FOR_APPROVAL', 'RESUME', 'APPROVE', 'COMPLETE', 'FAIL', 'CANCEL', 'HEARTBEAT'] as const
export type GoalRunEvent = typeof GOAL_RUN_EVENTS[number]

export const goalRunMachine = defineStateMachine<GoalRunState, GoalRunEvent>({
  id: 'goal-run',
  initial: 'planning',
  states: GOAL_RUN_STATES,
  terminal: ['completed', 'failed', 'cancelled'],
  events: {
    PLAN: [{ from: ['planning'], to: 'running', actors: ['system'] }],
    PAUSE_FOR_APPROVAL: [{ from: ['running'], to: 'waiting_for_approval', actors: ['system'] }],
    RESUME: [{ from: ['waiting_for_approval'], to: 'running', actors: ['system'] }],
    APPROVE: [{ from: ['waiting_for_approval'], to: 'completed', actors: ['human'] }],
    COMPLETE: [{ from: ['running'], to: 'completed', actors: ['system'] }],
    FAIL: [{ from: ['planning', 'running', 'waiting_for_approval'], to: 'failed', actors: ['system'] }],
    CANCEL: [{ from: ['planning', 'running', 'waiting_for_approval'], to: 'cancelled', actors: ['human', 'system'] }],
    HEARTBEAT: [{ from: ['running'], to: 'running', actors: ['system'] }],
  },
  labels: {
    planning: 'goalRun.state.planning',
    running: 'goalRun.state.running',
    waiting_for_approval: 'goalRun.state.waitingForApproval',
    completed: 'goalRun.state.completed',
    failed: 'goalRun.state.failed',
    cancelled: 'goalRun.state.cancelled',
  },
  meta: { domain: 'agent', owner: 'goalRunService', approvalGate: true },
})

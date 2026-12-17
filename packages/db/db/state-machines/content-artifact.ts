import type { AssertNever } from '#layers/BaseShared/shared/types/state-machine'
import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'
import type { ArtifactStatus } from '../content/artifacts'

export const ARTIFACT_STATES = [
  'draft',
  'review_required',
  'approved',
  'changes_requested',
  'rejected',
  'generating',
  'scheduled',
  'failed',
  'published',
  'archived',
] as const
export type ArtifactState = typeof ARTIFACT_STATES[number]

type _NoMissingState = AssertNever<Exclude<ArtifactStatus, ArtifactState>>

export const ARTIFACT_EVENTS = [
  'SUBMIT',
  'APPROVE',
  'REQUEST_CHANGES',
  'REJECT',
  'MATERIALIZE',
  'MATERIALIZED',
  'LINK_POST',
  'SCHEDULE',
] as const
export type ArtifactEvent = typeof ARTIFACT_EVENTS[number]

export const contentArtifactMachine = defineStateMachine<ArtifactState, ArtifactEvent>({
  id: 'content-artifact',
  initial: 'draft',
  states: ARTIFACT_STATES,
  terminal: ['rejected', 'archived'],
  events: {
    SUBMIT: [{ from: ['draft', 'changes_requested'], to: 'review_required', actors: ['agent', 'human'] }],
    APPROVE: [{ from: ['review_required', 'changes_requested'], to: 'approved', actors: ['human'] }],
    REQUEST_CHANGES: [{ from: ['review_required', 'changes_requested'], to: 'changes_requested', actors: ['human'] }],
    REJECT: [{ from: ['review_required', 'changes_requested'], to: 'rejected', actors: ['human'] }],
    MATERIALIZE: [{ from: ['approved'], to: 'generating', actors: ['system'] }],
    MATERIALIZED: [{ from: ['generating'], to: 'approved', actors: ['system'] }],
    LINK_POST: [{ from: ['approved', 'generating'], to: 'draft', actors: ['system'] }],
    SCHEDULE: [{ from: ['draft'], to: 'scheduled', actors: ['human', 'system'], guard: 'hasLinkedPost' }],
  },
  labels: {
    draft: 'artifact.state.draft',
    review_required: 'artifact.state.reviewRequired',
    approved: 'artifact.state.approved',
    changes_requested: 'artifact.state.changesRequested',
    rejected: 'artifact.state.rejected',
    generating: 'artifact.state.generating',
    scheduled: 'artifact.state.scheduled',
    failed: 'artifact.state.failed',
    published: 'artifact.state.published',
    archived: 'artifact.state.archived',
  },
  meta: {
    domain: 'content',
    owner: 'contentArtifactService',
    unusedStates: ['failed', 'published', 'archived'],
    approvalGate: true,
  },
})

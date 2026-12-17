import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'

export const DOCUMENT_STATES = ['pending', 'processing', 'completed', 'failed'] as const
export type DocumentState = typeof DOCUMENT_STATES[number]

export const DOCUMENT_EVENTS = ['START', 'COMPLETE', 'FAIL'] as const
export type DocumentEvent = typeof DOCUMENT_EVENTS[number]

export const documentMachine = defineStateMachine<DocumentState, DocumentEvent>({
  id: 'document',
  initial: 'pending',
  states: DOCUMENT_STATES,
  terminal: ['completed', 'failed'],
  events: {
    START: [{ from: ['pending'], to: 'processing', actors: ['system', 'human'] }],
    COMPLETE: [{ from: ['processing'], to: 'completed', actors: ['system'] }],
    FAIL: [{ from: ['pending', 'processing'], to: 'failed', actors: ['system'] }],
  },
  labels: {
    pending: 'document.state.pending',
    processing: 'document.state.processing',
    completed: 'document.state.completed',
    failed: 'document.state.failed',
  },
  meta: { domain: 'rag', owner: 'documentIngestService' },
})

import { defineStateMachine } from '../../utils/state-machine'

export const BUSINESS_PLAYBOOK_STATES = [
  'idle',
  'generating',
  'saving',
  'syncing',
  'refining',
  'intakeSaving',
  'exporting',
  'importing',
  'migrating',
  'error',
] as const
export type BusinessPlaybookState = typeof BUSINESS_PLAYBOOK_STATES[number]

export const BUSINESS_PLAYBOOK_EVENTS = [
  'GENERATE',
  'GENERATED',
  'SAVE',
  'SAVED',
  'SYNC',
  'SYNCED',
  'REFINE',
  'REFINED',
  'INTAKE_SAVE',
  'INTAKE_SAVED',
  'EXPORT',
  'EXPORTED',
  'IMPORT',
  'IMPORTED',
  'MIGRATE',
  'MIGRATED',
  'FAIL',
  'RESET',
] as const
export type BusinessPlaybookEvent = typeof BUSINESS_PLAYBOOK_EVENTS[number]

const RUNNING = ['generating', 'saving', 'syncing', 'refining', 'intakeSaving', 'exporting', 'importing', 'migrating'] as const

export const businessPlaybookMachine = defineStateMachine<BusinessPlaybookState, BusinessPlaybookEvent>({
  id: 'ui.business-playbook',
  initial: 'idle',
  states: BUSINESS_PLAYBOOK_STATES,
  events: {
    GENERATE: [{ from: ['idle'], to: 'generating' }],
    GENERATED: [{ from: ['generating'], to: 'idle' }],
    SAVE: [{ from: ['idle'], to: 'saving' }],
    SAVED: [{ from: ['saving'], to: 'idle' }],
    SYNC: [{ from: ['idle'], to: 'syncing' }],
    SYNCED: [{ from: ['syncing'], to: 'idle' }],
    REFINE: [{ from: ['idle'], to: 'refining' }],
    REFINED: [{ from: ['refining'], to: 'idle' }],
    INTAKE_SAVE: [{ from: ['idle'], to: 'intakeSaving' }],
    INTAKE_SAVED: [{ from: ['intakeSaving'], to: 'idle' }],
    EXPORT: [{ from: ['idle'], to: 'exporting' }],
    EXPORTED: [{ from: ['exporting'], to: 'idle' }],
    IMPORT: [{ from: ['idle'], to: 'importing' }],
    IMPORTED: [{ from: ['importing'], to: 'idle' }],
    MIGRATE: [{ from: ['idle'], to: 'migrating' }],
    MIGRATED: [{ from: ['migrating'], to: 'idle' }],
    FAIL: [{ from: RUNNING, to: 'error' }],
    RESET: [{ from: ['error'], to: 'idle' }],
  },
  labels: {
    idle: 'playbook.flow.idle',
    generating: 'playbook.flow.generating',
    saving: 'playbook.flow.saving',
    syncing: 'playbook.flow.syncing',
    refining: 'playbook.flow.refining',
    intakeSaving: 'playbook.flow.intakeSaving',
    exporting: 'playbook.flow.exporting',
    importing: 'playbook.flow.importing',
    migrating: 'playbook.flow.migrating',
    error: 'playbook.flow.error',
  },
  meta: { surface: 'business playbook panel' },
})

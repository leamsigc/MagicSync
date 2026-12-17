import { defineStateMachine } from '../../utils/state-machine'

export const CSV_IMPORT_STATES = [
  'upload',
  'uploading',
  'mapping',
  'previewing',
  'submitting',
  'done',
  'error',
] as const
export type CsvImportState = typeof CSV_IMPORT_STATES[number]

export const CSV_IMPORT_EVENTS = [
  'UPLOAD',
  'UPLOADED',
  'ROWS_READY',
  'MAP',
  'PREVIEW',
  'SUBMIT',
  'SUBMITTED',
  'BACK',
  'FAIL',
  'RESET',
] as const
export type CsvImportEvent = typeof CSV_IMPORT_EVENTS[number]

export const csvImportMachine = defineStateMachine<CsvImportState, CsvImportEvent>({
  id: 'ui.csv-import',
  initial: 'upload',
  states: CSV_IMPORT_STATES,
  events: {
    UPLOAD: [{ from: ['upload', 'error'], to: 'uploading' }],
    UPLOADED: [{ from: ['uploading'], to: 'mapping' }],
    ROWS_READY: [{ from: ['upload', 'error'], to: 'mapping' }],
    MAP: [{ from: ['mapping'], to: 'previewing' }],
    PREVIEW: [{ from: ['previewing'], to: 'mapping' }],
    SUBMIT: [{ from: ['mapping', 'previewing', 'error'], to: 'submitting' }],
    SUBMITTED: [{ from: ['submitting'], to: 'done' }],
    BACK: [{ from: ['mapping', 'error'], to: 'upload' }],
    FAIL: [{ from: ['uploading', 'submitting'], to: 'error' }],
    RESET: [{ from: ['done', 'error'], to: 'upload' }],
  },
  labels: {
    upload: 'csvImport.flow.upload',
    uploading: 'csvImport.flow.uploading',
    mapping: 'csvImport.flow.mapping',
    previewing: 'csvImport.flow.previewing',
    submitting: 'csvImport.flow.submitting',
    done: 'csvImport.flow.done',
    error: 'csvImport.flow.error',
  },
  meta: { surface: '/app/bulk-scheduler/csv-import' },
})

import { defineStateMachine } from '../../utils/state-machine'

export const VIDEO_POST_WIZARD_STATES = [
  'content',
  'generating_script',
  'script',
  'checking_health',
  'metadata',
  'generating_video',
  'publish',
  'publishing',
  'published',
  'error',
] as const
export type VideoPostWizardState = typeof VIDEO_POST_WIZARD_STATES[number]

export const VIDEO_POST_WIZARD_EVENTS = [
  'NEXT',
  'BACK',
  'GENERATE_SCRIPT',
  'SCRIPT_READY',
  'CHECK_HEALTH',
  'HEALTH_CHECKED',
  'GENERATE_VIDEO',
  'VIDEO_READY',
  'PUBLISH',
  'PUBLISHED',
  'FAIL',
  'RESET',
] as const
export type VideoPostWizardEvent = typeof VIDEO_POST_WIZARD_EVENTS[number]

export const videoPostWizardMachine = defineStateMachine<VideoPostWizardState, VideoPostWizardEvent>({
  id: 'ui.video-post-wizard',
  initial: 'content',
  states: VIDEO_POST_WIZARD_STATES,
  events: {
    NEXT: [
      { from: ['content'], to: 'script' },
      { from: ['script'], to: 'metadata' },
      { from: ['metadata'], to: 'publish' },
    ],
    BACK: [
      { from: ['script'], to: 'content' },
      { from: ['metadata'], to: 'script' },
      { from: ['publish'], to: 'metadata' },
    ],
    GENERATE_SCRIPT: [{ from: ['content'], to: 'generating_script' }],
    SCRIPT_READY: [{ from: ['generating_script'], to: 'script' }],
    CHECK_HEALTH: [{ from: ['script'], to: 'checking_health' }],
    HEALTH_CHECKED: [{ from: ['checking_health'], to: 'script' }],
    GENERATE_VIDEO: [{ from: ['metadata'], to: 'generating_video' }],
    VIDEO_READY: [{ from: ['generating_video'], to: 'publish' }],
    PUBLISH: [{ from: ['publish'], to: 'publishing' }],
    PUBLISHED: [{ from: ['publishing'], to: 'published' }],
    FAIL: [{ from: ['generating_script', 'checking_health', 'generating_video', 'publishing'], to: 'error' }],
    RESET: [{ from: ['error'], to: 'content' }],
  },
  labels: {
    content: 'videoWizard.flow.content',
    generating_script: 'videoWizard.flow.generatingScript',
    script: 'videoWizard.flow.script',
    checking_health: 'videoWizard.flow.checkingHealth',
    metadata: 'videoWizard.flow.metadata',
    generating_video: 'videoWizard.flow.generatingVideo',
    publish: 'videoWizard.flow.publish',
    publishing: 'videoWizard.flow.publishing',
    published: 'videoWizard.flow.published',
    error: 'videoWizard.flow.error',
  },
  meta: {
    surface: '/app/post/video',
    steps: {
      content: 0,
      generating_script: 0,
      script: 1,
      checking_health: 1,
      metadata: 2,
      generating_video: 2,
      publish: 3,
      publishing: 3,
      published: 3,
    },
  },
})

import { defineStateMachine } from '../../utils/state-machine'

export const AUTO_REPLY_FORM_STATES = ['editing', 'choosing_posts', 'saving', 'saved', 'error'] as const
export type AutoReplyFormState = typeof AUTO_REPLY_FORM_STATES[number]

export const AUTO_REPLY_FORM_EVENTS = ['CHOOSE_POSTS', 'BACK_TO_EDIT', 'SAVE', 'SAVED', 'FAIL', 'RESET'] as const
export type AutoReplyFormEvent = typeof AUTO_REPLY_FORM_EVENTS[number]

export const autoReplyFormMachine = defineStateMachine<AutoReplyFormState, AutoReplyFormEvent>({
  id: 'ui.auto-reply-form',
  initial: 'editing',
  states: AUTO_REPLY_FORM_STATES,
  events: {
    CHOOSE_POSTS: [{ from: ['editing'], to: 'choosing_posts' }],
    BACK_TO_EDIT: [{ from: ['choosing_posts'], to: 'editing' }],
    SAVE: [{ from: ['editing', 'choosing_posts', 'error'], to: 'saving' }],
    SAVED: [{ from: ['saving'], to: 'saved' }],
    FAIL: [{ from: ['saving'], to: 'error' }],
    RESET: [{ from: ['saved', 'error'], to: 'editing' }],
  },
  labels: {
    editing: 'autoReply.form.editing',
    choosing_posts: 'autoReply.form.choosingPosts',
    saving: 'autoReply.form.saving',
    saved: 'autoReply.form.saved',
    error: 'autoReply.form.error',
  },
  meta: { surface: '/app/auto-reply/[id]' },
})

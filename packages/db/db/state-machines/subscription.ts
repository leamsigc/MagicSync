import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'

/**
 * The local projection of a Stripe subscription.
 *
 * Stripe owns the truth; this machine describes the states our row can hold and
 * which webhook event moves between them, so `entitlement.ts` can be read as a
 * function of state instead of a chain of string comparisons. `none` means "no
 * row", which is what a free account has.
 *
 * `resolveAccess` only grants on `active` and `trialing`; every other state falls
 * through to the trial window and then to `expired`.
 */
export const SUBSCRIPTION_STATES = [
  'none',
  'incomplete',
  'incomplete_expired',
  'trialing',
  'active',
  'past_due',
  'unpaid',
  'paused',
  'canceled',
] as const
export type SubscriptionState = typeof SUBSCRIPTION_STATES[number]

export const SUBSCRIPTION_EVENTS = [
  'SUBSCRIBE',
  'START_TRIAL',
  'TRIAL_TO_PAID',
  'PAYMENT_FAILED',
  'PAYMENT_RECOVERED',
  'EXPIRE_INCOMPLETE',
  'MARK_UNPAID',
  'PAUSE',
  'RESUME',
  'CANCEL',
  'REACTIVATE',
] as const
export type SubscriptionEvent = typeof SUBSCRIPTION_EVENTS[number]

const PAID_OR_TRIAL = ['trialing', 'active', 'past_due', 'unpaid', 'paused'] as const

export const subscriptionMachine = defineStateMachine<SubscriptionState, SubscriptionEvent>({
  id: 'subscription',
  initial: 'none',
  states: SUBSCRIPTION_STATES,
  terminal: ['incomplete_expired'],
  events: {
    SUBSCRIBE: [{ from: ['none', 'incomplete', 'past_due', 'canceled', 'unpaid'], to: 'active', actors: ['system'] }],
    START_TRIAL: [{ from: ['none', 'incomplete'], to: 'trialing', actors: ['system'] }],
    TRIAL_TO_PAID: [{ from: ['trialing'], to: 'active', actors: ['system'] }],
    PAYMENT_FAILED: [{ from: ['trialing', 'active'], to: 'past_due', actors: ['system'] }],
    PAYMENT_RECOVERED: [{ from: ['past_due', 'unpaid'], to: 'active', actors: ['system'] }],
    EXPIRE_INCOMPLETE: [{ from: ['incomplete'], to: 'incomplete_expired', actors: ['system'] }],
    MARK_UNPAID: [{ from: ['past_due'], to: 'unpaid', actors: ['system'] }],
    PAUSE: [{ from: ['active', 'past_due'], to: 'paused', actors: ['system', 'human'] }],
    RESUME: [{ from: ['paused'], to: 'active', actors: ['system', 'human'] }],
    CANCEL: [{ from: PAID_OR_TRIAL, to: 'canceled', actors: ['human', 'system'] }],
    REACTIVATE: [{ from: ['canceled'], to: 'active', actors: ['human', 'system'] }],
  },
  labels: {
    none: 'subscription.state.none',
    incomplete: 'subscription.state.incomplete',
    incomplete_expired: 'subscription.state.incompleteExpired',
    trialing: 'subscription.state.trialing',
    active: 'subscription.state.active',
    past_due: 'subscription.state.pastDue',
    unpaid: 'subscription.state.unpaid',
    paused: 'subscription.state.paused',
    canceled: 'subscription.state.canceled',
  },
  meta: { domain: 'billing', owner: 'stripe-webhooks', grantsAccess: ['active', 'trialing'] },
})

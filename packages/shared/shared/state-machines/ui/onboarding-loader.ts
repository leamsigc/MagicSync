import { defineStateMachine } from '../../utils/state-machine'

export const ONBOARDING_LOADER_STATES = ['idle', 'running', 'complete', 'error'] as const
export type OnboardingLoaderState = typeof ONBOARDING_LOADER_STATES[number]

export const ONBOARDING_LOADER_EVENTS = ['START', 'ADVANCE', 'COMPLETE', 'FAIL', 'RESET'] as const
export type OnboardingLoaderEvent = typeof ONBOARDING_LOADER_EVENTS[number]

export const onboardingLoaderMachine = defineStateMachine<OnboardingLoaderState, OnboardingLoaderEvent>({
  id: 'ui.onboarding-loader',
  initial: 'idle',
  states: ONBOARDING_LOADER_STATES,
  events: {
    START: [{ from: ['idle', 'running', 'complete', 'error'], to: 'running' }],
    ADVANCE: [{ from: ['running'], to: 'running' }],
    COMPLETE: [{ from: ['running'], to: 'complete' }],
    FAIL: [{ from: ['running'], to: 'error' }],
    RESET: [{ from: ['complete', 'error'], to: 'idle' }],
  },
  labels: {
    idle: 'onboarding.flow.idle',
    running: 'onboarding.flow.running',
    complete: 'onboarding.flow.complete',
    error: 'onboarding.flow.error',
  },
  meta: {
    surface: 'business creation loader',
    variants: ['timer', 'backend'],
  },
})

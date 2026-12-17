import { defineStateMachine } from '#layers/BaseShared/shared/utils/state-machine'

export const REGISTRY_ENTRY_STATES = ['draft', 'active', 'disabled', 'archived'] as const
export type RegistryEntryState = typeof REGISTRY_ENTRY_STATES[number]

export const REGISTRY_ENTRY_EVENTS = ['ACTIVATE', 'DISABLE', 'ARCHIVE'] as const
export type RegistryEntryEvent = typeof REGISTRY_ENTRY_EVENTS[number]

export const registryEntryMachine = defineStateMachine<RegistryEntryState, RegistryEntryEvent>({
  id: 'registry-entry',
  initial: 'draft',
  states: REGISTRY_ENTRY_STATES,
  terminal: ['archived'],
  events: {
    ACTIVATE: [{ from: ['draft', 'disabled'], to: 'active', actors: ['human'] }],
    DISABLE: [{ from: ['active'], to: 'disabled', actors: ['human'] }],
    ARCHIVE: [{ from: ['active', 'disabled'], to: 'archived', actors: ['human'] }],
  },
  labels: {
    draft: 'registry.state.draft',
    active: 'registry.state.active',
    disabled: 'registry.state.disabled',
    archived: 'registry.state.archived',
  },
  meta: { domain: 'agent', owner: 'agentRegistryService' },
})

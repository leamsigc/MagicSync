import { computed, ref, type ComputedRef, type Ref } from 'vue'
import type { ActorKind, StateMachine, TransitionResult } from '../../shared/types/state-machine'
import { machineAllowedEvents, machineCan, machineTransition } from '../../shared/utils/state-machine'

export interface UseStateMachineOptions<S extends string> {
  /** Overrides `machine.initial` for a component that starts elsewhere. */
  initial?: S
  /**
   * When given, the machine reads state from here instead of owning a ref. Use it
   * for a persisted row: the server is the state, the machine only interprets it.
   * A read-only machine cannot `sync` or commit on `send`.
   */
  state?: () => S
  /** Default actor for `can`/`allowed`/`send`. */
  actor?: ActorKind
}

export interface StateMachineHandle<S extends string, E extends string> {
  readonly machine: StateMachine<S, E>
  /** Current state: a computed view when `options.state` was given, else the local ref. */
  readonly state: ComputedRef<S>
  /** Local ref when the machine owns its state; `null` for a read-only projection. */
  readonly local: Ref<S> | null
  readonly can: (event: E) => boolean
  readonly allowed: ComputedRef<E[]>
  readonly send: (event: E, actor?: ActorKind) => TransitionResult<S, E>
  /** Move an owned machine to a state the server just returned. No-op when read-only. */
  readonly sync: (next: S) => void
  /** Bounded trail for debugging a flow: newest last. */
  readonly history: ComputedRef<Array<{ event: E, from: S, to: S }>>
}

const HISTORY_LIMIT = 20

/**
 * Vue binding for a declared machine.
 *
 * The composable owns no IO: `send` decides whether an event is legal and moves
 * the local state, but the caller still performs the request and calls `sync`
 * with what the server returned. That keeps optimistic UI and error rollback
 * where they already live, and keeps this adapter free of side effects.
 *
 * ```ts
 * const flow = useStateMachine(connectionFlowMachine, { initial: 'idle' })
 * flow.can('CONNECT')        // false while `connecting`
 * flow.send('CONNECT')       // { ok: true, to: 'connecting' }
 * ```
 */
export function useStateMachine<S extends string, E extends string>(
  machine: StateMachine<S, E>,
  options: UseStateMachineOptions<S> = {},
): StateMachineHandle<S, E> {
  const actor = options.actor ?? 'human'
  const read = options.state
  const owned = ref(options.initial ?? machine.initial) as Ref<S>
  const trail = ref<Array<{ event: E, from: S, to: S }>>([])

  const state = computed(() => (read ? read() : owned.value))
  const can = (event: E): boolean => machineCan(machine, state.value, event, actor)
  const allowed = computed(() => machineAllowedEvents(machine, state.value, actor))

  const send = (event: E, by: ActorKind = actor): TransitionResult<S, E> => {
    const result = machineTransition(machine, state.value, event, { actor: by })
    if (result.ok && !read) commit(result.from, result.to, event)
    return result
  }

  function commit(from: S, to: S, event: E): void {
    owned.value = to
    trail.value = [...trail.value, { event, from, to }].slice(-HISTORY_LIMIT)
  }

  function sync(next: S): void {
    if (!read) owned.value = next
  }

  return {
    machine,
    state,
    local: read ? null : owned,
    can,
    allowed,
    send,
    sync,
    history: computed(() => trail.value),
  }
}

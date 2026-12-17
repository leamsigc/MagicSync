/**
 * The shape of an explicit state machine.
 *
 * A machine is **data**, not a runtime: states, events and transitions are
 * declared once and then read by the service that guards the write, the UI that
 * decides what to render, the agent tool that needs to know what it may do, and
 * the docs that draw the chart. There is no actor model, no scheduler and no
 * hidden side effect here — `machineTransition` is a pure lookup.
 *
 * Framework-free on purpose: `packages/db` (Nitro), `packages/shared` (both
 * environments) and every `app/` layer import the same file.
 */

/**
 * Who is asking. The distinction is not cosmetic: an agent may draft a content
 * card but never publish one, so the actor is part of the transition predicate
 * rather than a check bolted on afterwards.
 */
export type ActorKind = 'human' | 'agent' | 'system'

/** The `from` side of a transition: one state, several, or `*` for any state. */
export type TransitionFrom<S extends string> = S | readonly S[] | '*'

export interface Transition<S extends string> {
  /** States this transition may start from. `*` means every state. */
  readonly from: TransitionFrom<S>
  /** The state it lands in. */
  readonly to: S
  /**
   * Actors allowed to take it. Omitted means "fall back to the event policy",
   * and an event policy that is also omitted means "any actor".
   */
  readonly actors?: readonly ActorKind[]
  /**
   * Name of a predicate the caller evaluates before committing (for example
   * `artifactApproved`). The core never runs guards: it only reports which one
   * applies, so a guard can live where its data lives.
   */
  readonly guard?: string
}

export interface StateMachine<S extends string = string, E extends string = string> {
  /** Stable id, used in logs, tool payloads and doc anchors. */
  readonly id: string
  /** The state a fresh row/component starts in. */
  readonly initial: S
  /** Every legal state. Order is the order docs render. */
  readonly states: readonly S[]
  /** States with no outgoing transition. Used by the deadlock note in docs. */
  readonly terminal: readonly S[]
  readonly events: Readonly<Record<E, readonly Transition<S>[]>>
  /** Default actor policy per event, when a transition omits its own. */
  readonly actors: Readonly<Partial<Record<E, readonly ActorKind[]>>>
  /**
   * i18n keys, never English copy. A UI renders `t(machine.labels[state])`, so
   * a new state cannot ship as a hardcoded string.
   */
  readonly labels: Readonly<Partial<Record<S, string>>>
  /**
   * Projections the callers need but the machine does not enforce, such as the
   * content board column a state renders in.
   */
  readonly meta: Readonly<Record<string, unknown>>
}

export type TransitionFailureCode =
  | 'INVALID_TRANSITION'
  | 'ACTOR_NOT_ALLOWED'
  | 'HUMAN_ACTION_REQUIRED'

/**
 * Compile-time exhaustiveness check with no runtime cost. Pair a machine's
 * declared state list with the schema's union so a new enum member cannot ship
 * without a transition:
 *
 * ```ts
 * type _NoMissingState = AssertNever<Exclude<ContentItemState, typeof CONTENT_ITEM_STATES[number]>>
 * ```
 */
export type AssertNever<T extends never> = T

export type TransitionResult<S extends string, E extends string> =
  | { readonly ok: true, readonly from: S, readonly to: S, readonly event: E, readonly guard?: string }
  | {
      readonly ok: false
      readonly from: S
      readonly event: E
      readonly code: TransitionFailureCode
      /** Events this actor could have used instead — the "what may I do" answer. */
      readonly allowed: readonly E[]
    }

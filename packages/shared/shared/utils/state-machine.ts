import type {
  ActorKind,
  StateMachine,
  Transition,
  TransitionFrom,
  TransitionResult,
} from '../types/state-machine'

/**
 * Declare a machine. The helper only fills defaults (`terminal`, `actors`,
 * `labels`, `meta`) and freezes the object, so a definition is a plain literal a
 * reader can diff — no builder, no chaining, no registration step.
 *
 * ```ts
 * export const postMachine = defineStateMachine<PostState, PostEvent>({
 *   id: 'post',
 *   initial: 'draft',
 *   states: POST_STATES,
 *   events: { SCHEDULE: [{ from: ['draft', 'failed'], to: 'pending' }] },
 * })
 * ```
 */
export function defineStateMachine<S extends string, E extends string>(
  def: Omit<StateMachine<S, E>, 'terminal' | 'actors' | 'labels' | 'meta'>
    & Partial<Pick<StateMachine<S, E>, 'terminal' | 'actors' | 'labels' | 'meta'>>,
): StateMachine<S, E> {
  return Object.freeze({
    terminal: [] as readonly S[],
    actors: {} as Readonly<Partial<Record<E, readonly ActorKind[]>>>,
    labels: {} as Readonly<Partial<Record<S, string>>>,
    meta: {} as Readonly<Record<string, unknown>>,
    ...def,
  })
}

/** Does a transition start from `from`? `*` matches every state. */
function transitionStartsAt<S extends string>(transition: Transition<S>, from: S): boolean {
  const starts: TransitionFrom<S> = transition.from
  if (starts === '*') return true
  return Array.isArray(starts) ? starts.includes(from) : starts === from
}

/** Actor policy: transition-level wins, then event-level, then "anyone". */
function transitionAllowsActor<S extends string, E extends string>(
  machine: StateMachine<S, E>,
  event: E,
  transition: Transition<S>,
  actor: ActorKind,
): boolean {
  const policy = transition.actors ?? machine.actors[event]
  return !policy || policy.includes(actor)
}

/** Split the declared transitions for one event into "matches this state" and "this actor may use". */
function resolveCandidates<S extends string, E extends string>(
  machine: StateMachine<S, E>,
  from: S,
  event: E,
  actor: ActorKind,
  to?: S,
): { matching: Transition<S>[], permitted: Transition<S>[] } {
  const candidates = machine.events[event] ?? []
  const matching = candidates.filter(candidate =>
    transitionStartsAt(candidate, from) && (!to || candidate.to === to))
  const permitted = matching.filter(candidate => transitionAllowsActor(machine, event, candidate, actor))
  return { matching, permitted }
}

/** Every event this actor may use from `from`. Drives disabled buttons and tool schemas. */
export function machineAllowedEvents<S extends string, E extends string>(
  machine: StateMachine<S, E>,
  from: S,
  actor: ActorKind = 'human',
): E[] {
  const allowed: E[] = []
  for (const event of Object.keys(machine.events) as E[]) {
    const { permitted } = resolveCandidates(machine, from, event, actor)
    if (permitted.length > 0) allowed.push(event)
  }
  return allowed
}

/**
 * The only evaluation entry point. Pure: same inputs, same result, no mutation.
 *
 * `options.to` pins the requested target. Without it the first legal transition
 * wins, which is what a UI wants ("what happens if I click this?"); with it, a
 * service can validate the exact write it is about to perform.
 *
 * Failure carries `allowed`, so a caller can answer "what may I do from here?"
 * instead of only "no" — that is the whole point for agents.
 */
export function machineTransition<S extends string, E extends string>(
  machine: StateMachine<S, E>,
  from: S,
  event: E,
  options: { actor?: ActorKind, to?: S } = {},
): TransitionResult<S, E> {
  const actor = options.actor ?? 'human'
  const { matching, permitted } = resolveCandidates(machine, from, event, actor, options.to)
  if (matching.length === 0) {
    return { ok: false, from, event, code: 'INVALID_TRANSITION', allowed: machineAllowedEvents(machine, from, actor) }
  }
  if (permitted.length === 0) {
    return {
      ok: false,
      from,
      event,
      code: actor === 'agent' ? 'HUMAN_ACTION_REQUIRED' : 'ACTOR_NOT_ALLOWED',
      allowed: machineAllowedEvents(machine, from, actor),
    }
  }
  const chosen = permitted[0]!
  return { ok: true, from, to: chosen.to, event, guard: chosen.guard }
}

/** Whether `event` is legal from `from` for this actor. */
export function machineCan<S extends string, E extends string>(
  machine: StateMachine<S, E>,
  from: S,
  event: E,
  actor: ActorKind = 'human',
): boolean {
  return machineTransition(machine, from, event, { actor }).ok
}

/**
 * Whether *any* event can take `from` to `to`, ignoring actor policy.
 *
 * A generic status setter (a publish result, a batch retry) knows the target but
 * not the intent behind it, so it cannot name an event. This still rejects the
 * transitions that corrupt data — `published -> failed`, `draft -> published` —
 * while leaving every legal path open. Use `machineCanReachAs` where the actor
 * matters.
 */
export function machineCanReach<S extends string, E extends string>(
  machine: StateMachine<S, E>,
  from: S,
  to: S,
): boolean {
  for (const transitions of Object.values(machine.events) as Transition<S>[][]) {
    if (transitions.some(transition => transitionStartsAt(transition, from) && transition.to === to)) return true
  }
  return false
}

/** Actor-aware `machineCanReach`: may this actor move `from` to `to`? */
export function machineCanReachAs<S extends string, E extends string>(
  machine: StateMachine<S, E>,
  from: S,
  to: S,
  actor: ActorKind,
): boolean {
  for (const event of Object.keys(machine.events) as E[]) {
    if (machineTransition(machine, from, event, { actor, to }).ok) return true
  }
  return false
}

/** Expand one step of the reachability walk into `seen`/`queue`. */
function expandReachable<S extends string, E extends string>(
  machine: StateMachine<S, E>,
  current: S,
  seen: Set<S>,
  queue: S[],
): void {
  for (const transitions of Object.values(machine.events) as Transition<S>[][]) {
    for (const transition of transitions) {
      if (!transitionStartsAt(transition, current)) continue
      if (seen.has(transition.to)) continue
      seen.add(transition.to)
      queue.push(transition.to)
    }
  }
}

/** States reachable from `initial`. A state missing here is dead in the definition. */
export function machineReachableStates<S extends string, E extends string>(
  machine: StateMachine<S, E>,
): S[] {
  const seen = new Set<S>([machine.initial])
  const queue: S[] = [machine.initial]
  while (queue.length > 0) {
    expandReachable(machine, queue.shift()!, seen, queue)
  }
  return [...seen]
}

/** A JSON-safe descriptor for tool schemas, logs and doc generators. */
export function machineToJson<S extends string, E extends string>(machine: StateMachine<S, E>) {
  return {
    id: machine.id,
    initial: machine.initial,
    states: machine.states,
    terminal: machine.terminal,
    labels: machine.labels,
    meta: machine.meta,
    transitions: (Object.keys(machine.events) as E[]).map(event => ({
      event,
      targets: machine.events[event].map(transition => ({
        from: transition.from,
        to: transition.to,
        actors: transition.actors ?? machine.actors[event] ?? ['human', 'agent', 'system'],
        guard: transition.guard ?? null,
      })),
    })),
  }
}

/** Keep Mermaid ids readable and unique per state (`review_required` stays as-is). */
function mermaidId(state: string): string {
  return state.replace(/[^A-Za-z0-9_]/g, '_')
}

/** Arrow label: the event, plus the guard name when the definition declares one. */
function mermaidLabel<S extends string, E extends string>(event: E, transition: Transition<S>): string {
  return transition.guard ? `${event} [${transition.guard}]` : event
}

/** Every state a transition starts from, with `*` expanded. */
function transitionFroms<S extends string, E extends string>(machine: StateMachine<S, E>, transition: Transition<S>): S[] {
  if (transition.from === '*') return [...machine.states]
  return Array.isArray(transition.from) ? [...transition.from] : [transition.from as S]
}

/** The `state "label" as id` block. Labels are the state names, not i18n keys. */
function mermaidStateLines<S extends string, E extends string>(machine: StateMachine<S, E>): string[] {
  return machine.states.map(state => `  state "${state.replace(/_/g, ' ')}" as ${mermaidId(state)}`)
}

/** The arrow block. */
function mermaidArrowLines<S extends string, E extends string>(machine: StateMachine<S, E>): string[] {
  const lines: string[] = []
  for (const event of Object.keys(machine.events) as E[]) {
    for (const transition of machine.events[event]) {
      for (const from of transitionFroms(machine, transition)) {
        lines.push(`  ${mermaidId(from)} --> ${mermaidId(transition.to)}: ${mermaidLabel(event, transition)}`)
      }
    }
  }
  return lines
}

/**
 * Render the machine as a Mermaid state diagram. Docs import this so a chart
 * cannot disagree with the guard that runs in production.
 */
export function machineToMermaid<S extends string, E extends string>(
  machine: StateMachine<S, E>,
  options: { title?: string } = {},
): string {
  const header = options.title ? ['stateDiagram-v2', `  title ${options.title}`] : ['stateDiagram-v2']
  const terminal = machine.terminal.map(state => `  ${mermaidId(state)} --> [*]`)
  return [
    ...header,
    `  [*] --> ${mermaidId(machine.initial)}`,
    ...mermaidStateLines(machine),
    ...mermaidArrowLines(machine),
    ...terminal,
  ].join('\n')
}

import { defineStateMachine } from '../../utils/state-machine'

export const AGENT_CHAT_RUN_STATES = [
  'idle',
  'streaming',
  'awaiting_approval',
  'done',
  'failed',
  'cancelled',
] as const
export type AgentChatRunState = typeof AGENT_CHAT_RUN_STATES[number]

export const AGENT_CHAT_RUN_EVENTS = [
  'START',
  'DELTA',
  'TOOL',
  'APPROVAL_REQUIRED',
  'APPROVE',
  'COMPLETE',
  'FAIL',
  'CANCEL',
] as const
export type AgentChatRunEvent = typeof AGENT_CHAT_RUN_EVENTS[number]

export const agentChatRunMachine = defineStateMachine<AgentChatRunState, AgentChatRunEvent>({
  id: 'ui.agent-chat-run',
  initial: 'idle',
  states: AGENT_CHAT_RUN_STATES,
  terminal: ['done', 'failed', 'cancelled'],
  events: {
    START: [{ from: ['idle'], to: 'streaming', actors: ['system'] }],
    DELTA: [{ from: ['streaming'], to: 'streaming', actors: ['system'] }],
    TOOL: [{ from: ['streaming'], to: 'streaming', actors: ['system'] }],
    APPROVAL_REQUIRED: [{ from: ['streaming'], to: 'awaiting_approval', actors: ['system'] }],
    APPROVE: [{ from: ['awaiting_approval'], to: 'streaming', actors: ['human'] }],
    COMPLETE: [{ from: ['streaming', 'awaiting_approval'], to: 'done', actors: ['system'] }],
    FAIL: [{ from: ['streaming', 'awaiting_approval'], to: 'failed', actors: ['system'] }],
    CANCEL: [{ from: ['streaming', 'awaiting_approval'], to: 'cancelled', actors: ['human', 'system'] }],
  },
  labels: {
    idle: 'chat.run.idle',
    streaming: 'chat.run.streaming',
    awaiting_approval: 'chat.run.awaitingApproval',
    done: 'chat.run.done',
    failed: 'chat.run.failed',
    cancelled: 'chat.run.cancelled',
  },
  meta: { surface: '/app/chat', transport: 'SSE' },
})

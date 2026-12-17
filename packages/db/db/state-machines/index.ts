/**
 * Every persisted lifecycle in one barrel.
 *
 * Deliberately **not** exported from `db/schema.ts`: drizzle-kit loads that file
 * without Nuxt aliases, and these modules import the shared machine core. Services
 * and app code import `#layers/BaseDB/db/state-machines`.
 */
export { postMachine, POST_EVENTS, POST_STATES } from './post'
export type { PostEvent, PostState } from './post'

export { platformPostMachine, PLATFORM_POST_EVENTS, PLATFORM_POST_STATES } from './platform-post'
export type { PlatformPostEvent, PlatformPostState } from './platform-post'

export { publishJobMachine, PUBLISH_JOB_EVENTS, PUBLISH_JOB_STATES } from './publish-job'
export type { PublishJobEvent, PublishJobState } from './publish-job'

export {
  contentItemMachine,
  CONTENT_ITEM_EVENTS,
  CONTENT_ITEM_STATES,
  AGENT_FORBIDDEN_TARGETS,
} from './content-item'
export type { ContentItemEvent, ContentItemStateName } from './content-item'

export { contentArtifactMachine, ARTIFACT_EVENTS, ARTIFACT_STATES } from './content-artifact'
export type { ArtifactEvent, ArtifactState } from './content-artifact'

export { goalRunMachine, GOAL_RUN_EVENTS, GOAL_RUN_STATES } from './goal-run'
export type { GoalRunEvent, GoalRunState } from './goal-run'

export { pipelineRunMachine, PIPELINE_RUN_EVENTS, PIPELINE_RUN_STATES } from './pipeline-run'
export type { PipelineRunEvent, PipelineRunState } from './pipeline-run'

export { documentMachine, DOCUMENT_EVENTS, DOCUMENT_STATES } from './document'
export type { DocumentEvent, DocumentState } from './document'

export { subscriptionMachine, SUBSCRIPTION_EVENTS, SUBSCRIPTION_STATES } from './subscription'
export type { SubscriptionEvent, SubscriptionState } from './subscription'

export { registryEntryMachine, REGISTRY_ENTRY_EVENTS, REGISTRY_ENTRY_STATES } from './registry-entry'
export type { RegistryEntryEvent, RegistryEntryState } from './registry-entry'

export { liveSessionMachine, LIVE_SESSION_EVENTS, LIVE_SESSION_STATES } from './live-session'
export type { LiveSessionEvent, LiveSessionState } from './live-session'

export { liveDestinationMachine, LIVE_DESTINATION_EVENTS, LIVE_DESTINATION_STATES } from './live-destination'
export type { LiveDestinationEvent, LiveDestinationState } from './live-destination'

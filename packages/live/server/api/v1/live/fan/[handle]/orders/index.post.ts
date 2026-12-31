import { liveOrdersService } from '#layers/BaseLive/server/services/live-orders.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Create a tip/effect/media order (`created`). Requires a viewer session. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  if (auth.via !== 'session') throw createError({ statusCode: 403, statusMessage: 'Orders require a signed-in viewer' })
  const handle = getRouterParam(event, 'handle')
  if (!handle) throw createError({ statusCode: 400, statusMessage: 'Handle is required' })
  const body = await readBody(event) as {
    kind?: string
    amountCents?: number
    effectId?: string
    message?: string
    mediaUrl?: string
    mediaType?: string
    mediaTitle?: string
    thumbnailUrl?: string
    startSeconds?: number
    durationSeconds?: number
    seconds?: number
    payee?: string
    packId?: string
    useCredit?: boolean
  } | undefined
  return liveOrdersService.create(auth, handle, {
    kind: body?.kind ?? 'tip',
    amountCents: body?.amountCents,
    effectId: body?.effectId,
    message: body?.message,
    mediaUrl: body?.mediaUrl,
    mediaType: body?.mediaType,
    mediaTitle: body?.mediaTitle,
    thumbnailUrl: body?.thumbnailUrl,
    startSeconds: body?.startSeconds,
    durationSeconds: body?.durationSeconds,
    seconds: body?.seconds,
    payee: body?.payee,
    packId: body?.packId,
    useCredit: body?.useCredit
  }, event)
})

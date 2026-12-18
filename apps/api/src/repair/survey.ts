import { BadRequestException, ForbiddenException } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import { isDeepStrictEqual } from 'node:util'
import type { Survey, Revision, DamageSuggestion } from '@damage/shared'
export async function revisions(tx: Prisma.TransactionClient) {
  return (await tx.repairRevision.findMany({ orderBy: { version: 'desc' } })) as unknown as Revision[]
}
export function checkSurvey(s: Survey, images: string[], reviewer = false, prior?: Survey) {
  if (s.photos.some((p) => !images.includes(p.image)))
    throw new BadRequestException('صورة غير مرتبطة بالبلاغ')
  if (
    !reviewer &&
    (s.transport !== prior?.transport ||
      s.debris !== prior?.debris ||
      s.other !== prior?.other ||
      s.referral !== prior?.referral ||
      (prior && s.currency !== prior.currency && [s.transport, s.debris, s.other].some(Boolean)))
  )
    throw new ForbiddenException('البنود الإضافية والإحالة للمشرف')
  for (const r of s.rooms)
    for (const d of r.damages) {
      const old = prior?.rooms.find((x) => x.id === r.id)?.damages.find((x) => x.id === d.id)
      delete d.original
      if (old?.original && isDeepStrictEqual(d.detection, old.detection)) d.original = old.original
      if (reviewer && !isDeepStrictEqual(d, old)) d.source = 'REVIEWER_ADJUSTED'
      if (!reviewer && d.source === 'REVIEWER_ADJUSTED' && !isDeepStrictEqual(d, old))
        d.source = d.detection ? 'AI_CONFIRMED' : 'MANUAL'
    }
}
export function verifyDetections(s: Survey, images: DamageSuggestion['images']) {
  for (const r of s.rooms)
    for (const d of r.damages)
      if (d.detection) {
        const ref = d.detection
        if (d.original) continue
        const hit = images.find((i) => i.imageId === ref.image)?.detections[ref.index]
        if (!hit) throw new BadRequestException('حدّث التحليل أو أدخل الضرر يدوياً')
        d.original = {
          source: 'AI_DETECTED',
          label: hit.label,
          level: hit.level,
          confidence: hit.confidence,
          box: hit.box,
        }
        if (d.source === 'MANUAL') d.source = 'AI_CONFIRMED'
      }
}

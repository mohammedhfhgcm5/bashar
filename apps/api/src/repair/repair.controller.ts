import { checkSurvey, verifyDetections, revisions } from './survey'
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
} from '@nestjs/common'
import { Prisma } from '@prisma/client'
import {
  Role,
  entrySchema,
  surveySchema,
  allocationSchema,
  type Survey,
  type Revision,
  type Quote,
  type Allocation,
  type DamageSuggestion,
} from '@damage/shared'
import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import { CurrentUser, type AuthUser } from '../common/current-user.decorator'
import { Roles } from '../common/roles.decorator'
import { parseOrThrow } from '../common/parse'
import { PrismaService } from '../prisma/prisma.service'
import { canReadReport } from '../reports/report-policy'
import { CostService, coverage, current } from './cost.service'
const admin = Role.SUPERVISOR
const version = z.number().int().min(0)
@Controller('repairs')
export class RepairController {
  constructor(
    private db: PrismaService,
    private costs: CostService,
  ) {}
  @Get('catalog')
  async catalog(@CurrentUser() user: AuthUser) {
    const history = await revisions(this.db)
    return user.role === admin ? history : current(history).filter((r) => r.entry.kind === 'rule')
  }
  /** Currencies with at least one priced, active material or labor rate; lets reporters pick a usable one. */
  @Get('currencies')
  async currencies() {
    const rates = current(await revisions(this.db)).map((r) => r.entry)
    return [...new Set(rates.flatMap((e) => (e.kind !== 'rule' && e.price !== undefined ? [e.currency] : [])))]
  }
  @Roles(admin)
  @Post('catalog')
  save(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { entry, base } = parseOrThrow(z.object({ entry: entrySchema, base: version }), body)
    return this.db.$transaction(
      async (tx) => {
        const history = await revisions(tx)
        const last = history.find((r) => r.entry.code === entry.code)
        if ((last?.version ?? 0) !== base) throw new ConflictException('تغيّر الإصدار أو الرمز مستخدم')
        if (entry.kind === 'labor' && !['م²', 'م', 'م³', 'قطعة'].includes(entry.unit))
          throw new BadRequestException('وحدة أجرة غير صالحة')
        if (last && (last.entry.kind !== entry.kind || last.entry.unit !== entry.unit))
          throw new BadRequestException('استخدم رمزاً جديداً لتغيير الوحدة أو الفئة')
        if (entry.kind === 'rule')
          for (const line of entry.lines) {
            const e = history.find((r) => r.entry.code === line.code)?.entry
            if (
              !e ||
              e.kind === 'rule' ||
              (e.kind === 'labor' && (e.unit !== entry.unit || line.rate !== 1 || line.waste !== 0))
            )
              throw new BadRequestException('تحقق من رمز البند ووحدة الأجرة')
          }
        return tx.repairRevision.create({
          data: { entry, code: entry.code, version: base + 1, actorId: user.id },
        })
      },
      { isolationLevel: 'Serializable' },
    )
  }
  @Roles(Role.CITIZEN, Role.RESIDENT, admin)
  @Post('preview')
  async preview(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const survey = parseOrThrow(surveySchema, body)
    // Preview accepts client evidence only to make a provisional quote more conservative.
    // Creation independently checks the original files before persisting a detection.
    if (user.role !== admin)
      checkSurvey(
        structuredClone(survey),
        survey.photos.map((p) => p.image),
      )
    return this.costs.calculate(survey, await revisions(this.db))
  }
  @Roles(admin)
  @Get('engineering/queue')
  async queue() {
    const rows = await this.db.costEstimate.findMany({
      where: { report: { status: { in: ['APPROVED', 'SUBMITTED', 'UNDER_REVIEW'] } } },
      distinct: ['reportId'],
      orderBy: [{ reportId: 'asc' }, { version: 'desc' }],
      select: { reportId: true, version: true, result: true, report: { select: { referenceCode: true } } },
    })
    return rows.flatMap((r) => {
      const issues = (r.result as unknown as Quote).engineering
      return issues.length
        ? [{ id: r.reportId, code: r.report.referenceCode, version: r.version, issues }]
        : []
    })
  }
  @Get(':id')
  async read(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const report = await this.db.report.findUnique({
      where: { id },
      include: { estimates: { orderBy: { version: 'desc' } }, aidRecords: { include: { allocation: true } } },
    })
    if (!report || !canReadReport(user, report)) throw new ForbiddenException()
    const org = user.role === Role.ORGANIZATION
    const estimates = report.estimates.filter((e) => !org || e.approvedAt)
    const latest = estimates[0]
    if (latest && !latest.approvedAt && !latest.stale)
      latest.stale = !isDeepStrictEqual(
        latest.result,
        JSON.parse(JSON.stringify(this.costs.calculate(latest.survey as Survey, await revisions(this.db)))),
      )
    const approved = estimates.find((e) => e.approvedAt)
    const rows = report.aidRecords.filter((a) => !org || a.organizationId === user.organizationId)
    const ids = [...new Set(estimates.flatMap((e) => [e.actorId, e.approvedBy].filter((x): x is string => !!x)))]
    const names = new Map(
      (await this.db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map(
        (u) => [u.id, u.fullName],
      ),
    )
    return {
      estimates: estimates.map((e) => ({
        ...e,
        actorName: names.get(e.actorId),
        approverName: e.approvedBy ? names.get(e.approvedBy) : undefined,
      })),
      coverage:
        approved &&
        coverage(
          approved.result as unknown as Quote,
          rows.map((a) => ({ status: a.status, allocation: a.allocation?.details as Allocation | null })),
        ),
      allocations:
        org || user.role === admin ? Object.fromEntries(rows.map((a) => [a.id, a.allocation?.details])) : {},
    }
  }
  @Post(':id')
  change(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const { survey, reason, base } = parseOrThrow(
      z.object({
        survey: surveySchema,
        reason: z.string().trim().min(1, 'اذكر سبب التعديل').max(500),
        base: version,
      }),
      body,
    )
    return this.db.$transaction(
      async (tx) => {
        const r = await tx.report.findUnique({
          where: { id },
          include: { images: true, assessment: true, estimates: { orderBy: { version: 'desc' }, take: 1 } },
        })
        if (!r || !canReadReport(user, r) || user.role === Role.ORGANIZATION) throw new ForbiddenException()
        const reviewer = user.role === admin && ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(r.status)
        if (!reviewer && (user.id !== r.submittedById || !['DRAFT', 'REJECTED'].includes(r.status)))
          throw new ForbiddenException()
        const prev = r.estimates[0]
        if ((prev?.version ?? 0) !== base) throw new ConflictException('أعد تحميل الإصدار الأحدث')
        checkSurvey(
          survey,
          r.images.map((i) => i.id),
          reviewer,
          prev?.survey as Survey | undefined,
        )
        verifyDetections(
          survey,
          (r.assessment?.findings as { images: DamageSuggestion['images'] } | undefined)?.images ?? [],
        )
        const previous = prev?.result as unknown as Quote | undefined
        // An administrative revision cannot clear an outstanding engineering hold.
        if (r.status !== 'DRAFT' && previous?.engineering.length && !survey.referral)
          survey.referral = 'إحالة هندسية معلّقة من إصدار سابق'
        const result = this.costs.calculate(survey, await revisions(tx))
        if (prev && !prev.approvedAt)
          await tx.costEstimate.update({ where: { id: prev.id }, data: { stale: true } })
        return tx.costEstimate.create({
          data: { reportId: id, actorId: user.id, version: base + 1, reason, survey, result },
        })
      },
      { isolationLevel: 'Serializable' },
    )
  }
  @Roles(admin)
  @Post(':id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const base = parseOrThrow(z.object({ base: version }), body).base
    return this.db.$transaction(
      async (tx) => {
        const r = await tx.report.findUnique({
          where: { id },
          include: { estimates: { orderBy: { version: 'desc' }, take: 1 } },
        })
        const e = r?.estimates[0]
        if (r?.status !== 'APPROVED' || !e || e.version !== base || e.stale || e.approvedAt)
          throw new ConflictException('يلزم بلاغ معتمد وإصدار حديث')
        const fresh = this.costs.calculate(e.survey as Survey, await revisions(tx))
        if (fresh.total === null || !isDeepStrictEqual(e.result, JSON.parse(JSON.stringify(fresh))))
          throw new ConflictException('يلزم استكمال التقييم أو إعادة الحساب')
        return tx.costEstimate.update({
          where: { id: e.id },
          data: { approvedAt: new Date(), approvedBy: user.id },
        })
      },
      { isolationLevel: 'Serializable' },
    )
  }
  @Roles(Role.ORGANIZATION)
  @Post('aid/:aidId')
  async allocate(@CurrentUser() user: AuthUser, @Param('aidId') aidId: string, @Body() body: unknown) {
    const details = parseOrThrow(allocationSchema, body)
    const aid = await this.db.aidDistribution.findUnique({
      where: { id: aidId },
      include: {
        report: {
          include: {
            estimates: { where: { approvedAt: { not: null } }, orderBy: { version: 'desc' }, take: 1 },
          },
        },
      },
    })
    if (!aid || aid.organizationId !== user.organizationId || aid.report.status !== 'APPROVED')
      throw new ForbiddenException()
    const q = aid.report.estimates[0]?.result as unknown as Quote | undefined
    if (
      details.items.some((i) => !q?.lines.some((l) => l.rate.kind === 'material' && l.rate.code === i.code))
    )
      throw new BadRequestException('مادة غير مطلوبة')
    const data = { details, actorId: user.id }
    return this.db.aidAllocation.upsert({ where: { aidId }, create: { aidId, ...data }, update: data })
  }
}

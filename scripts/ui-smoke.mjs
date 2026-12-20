/**
 * Thesis screenshots of the running app (npm run dev, seeded local database):
 *   node --env-file=apps/api/.env scripts/ui-smoke.mjs
 * citizen/org use the seed password (SEED_PASSWORD, default Demo1234!); the supervisor
 * uses BOOTSTRAP_SUPERVISOR_EMAIL / BOOTSTRAP_SUPERVISOR_PASSWORD from the API env.
 */
import { chromium } from 'playwright'
import { mkdir } from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'tmp', 'ui-smoke')
const base = process.env.WEB_ORIGIN || 'http://localhost:5173'
const seed = process.env.SEED_PASSWORD || 'Demo1234!'
const accounts = {
  citizen: { email: 'citizen@damage.local', password: seed },
  supervisor: {
    email: process.env.BOOTSTRAP_SUPERVISOR_EMAIL || 'supervisor@damage.local',
    password: process.env.BOOTSTRAP_SUPERVISOR_PASSWORD,
  },
  org: { email: 'org@damage.local', password: seed },
}
const photos = ['10.jpg', '11.jpg'].map((f) => path.join(root, 'ml/datasets/peccd/images/train', f))

async function shot(page, name, target) {
  await page.waitForTimeout(500)
  if (target) {
    await page
      .getByText(target)
      .first()
      .evaluate((el) => {
        el.scrollIntoView({ block: 'start' })
        window.scrollBy(0, -110)
      })
    await page.waitForTimeout(400)
  } else await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: path.join(outDir, `${name}.png`) })
  console.log('shot', name)
}
async function login(page, account) {
  if (!account.password) throw new Error('missing password for ' + account.email)
  await page.goto(`${base}/login`)
  await page.locator('input[type="email"]').fill(account.email)
  await page.locator('input[type="password"]').fill(account.password)
  await Promise.all([
    page.waitForURL((url) => !url.pathname.includes('/login'), {
      timeout: 20_000,
    }),
    page.getByRole('button', { name: 'دخول' }).click(),
  ])
  await page.locator('aside nav').waitFor()
}
async function goNav(page, label) {
  await page.locator('aside nav').getByRole('link', { name: label, exact: true }).click()
  await page.waitForTimeout(900)
}
async function logout(page) {
  await page.getByRole('button', { name: 'تسجيل الخروج' }).click()
  await page.waitForURL(/\/login/)
}
const next = (page) => page.getByRole('button', { name: /^التالي/ }).click()
const field = (page, label) =>
  page
    .locator('label')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('input, select, textarea')

async function wizard(page) {
  await goNav(page, 'بلاغ جديد')
  const map = page.locator('.leaflet-container').first()
  await map.waitFor()
  const box = await map.boundingBox()
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.45)
  await field(page, 'العنوان').fill('دمشق، المزة، شارع الجلاء، بناء 14')
  await field(page, 'وصف الضرر').fill('شقوق في جدران غرفة الجلوس وتقشر في الدهان بعد القصف الأخير.')
  await shot(page, '03-wizard-property')

  await next(page)
  await page.getByRole('button', { name: /إضافة غرفة أو مرفق/ }).click()
  await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => (d.open = true)))
  await field(page, 'اسم الغرفة').fill('غرفة الجلوس')
  await field(page, 'الطول م').fill('5')
  await field(page, 'العرض م').fill('4')
  await field(page, 'الارتفاع م').fill('3')
  await field(page, 'عدد الأبواب').fill('1')
  await field(page, 'عدد النوافذ').fill('2')
  const widths = field(page, 'عرض الفتحة م'),
    heights = field(page, 'ارتفاع الفتحة م')
  await widths.nth(0).fill('0.9')
  await heights.nth(0).fill('2.1')
  await widths.nth(1).fill('1.2')
  await heights.nth(1).fill('1.4')
  await shot(page, '04-wizard-rooms', 'تفاصيل الغرفة وتعديلها')

  await next(page)
  await field(page, 'حالة الغرفة').selectOption('متضررة')
  await next(page)
  await page.locator('input[type="file"]').first().setInputFiles(photos)
  const analyse = page.getByRole('button', {
    name: 'تقييم الصور بالنموذج',
  })
  await analyse.click()
  await page.getByText('درجة الثقة').waitFor({ timeout: 120_000 })
  await shot(page, '05-wizard-photos-ai', 'تحليل الصور بالذكاء الاصطناعي')

  await next(page)
  await page.getByRole('button', { name: '+ إضافة ضرر يدوي' }).click()
  const last = (label) => field(page, label).last()
  await last('العنصر').selectOption('الجدار الثالث')
  await page.getByPlaceholder('اختر من القائمة أو اكتب').last().fill('تقشر الدهان')
  await last('الشدة المؤكدة').selectOption('LOW')
  await last('طريقة القياس').selectOption('مساحة مباشرة')
  await last('المساحة م²').fill('6')
  await page.getByLabel('أؤكد القياس').last().check()
  await shot(page, '06-wizard-damages', 'الأضرار والقياس')

  await next(page)
  await page
    .getByText(/الإجمالي/)
    .first()
    .waitFor()
  await page.waitForTimeout(1500)
  await shot(page, '07-wizard-cost', 'حصر كميات')
}

async function main() {
  await mkdir(outDir, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    locale: 'ar',
  })
  page.setDefaultTimeout(20_000)
  try {
    console.log('citizen…')
    await login(page, accounts.citizen)
    await goNav(page, 'البلاغات')
    await page.locator('main table a').first().waitFor()
    await shot(page, '01-citizen-reports')
    await page.locator('main tr', { hasText: 'معتمد' }).locator('a').first().click()
    await page.waitForURL(/\/reports\/[0-9a-f-]+/i)
    await page.locator('main').getByText('اقتراح النموذج').first().waitFor()
    await page.waitForTimeout(1500)
    await shot(page, '02-citizen-report-detail', 'اقتراح النموذج')
    await wizard(page)
    await goNav(page, 'الخريطة')
    await page.waitForTimeout(2500)
    await shot(page, '08-citizen-map')
    await logout(page)

    console.log('supervisor…')
    await login(page, accounts.supervisor)
    await goNav(page, 'البلاغات')
    await page.locator('main table a').first().waitFor()
    await shot(page, '09-supervisor-reports')
    await page.locator('main tr', { hasText: 'RPT-2026-00008' }).locator('a').first().click()
    await page.waitForURL(/\/reports\/[0-9a-f-]+/i)
    await page.waitForTimeout(2000)
    await shot(page, '10-supervisor-review', 'المراجعة')
    await shot(page, '11-supervisor-estimate', 'الغرف وتقديرات الإصلاح')
    await goNav(page, 'المواد والأسعار')
    await page.waitForTimeout(1500)
    await shot(page, '12-supervisor-catalog')
    await logout(page)

    console.log('org…')
    await login(page, accounts.org)
    await goNav(page, 'المساعدات')
    await page.waitForTimeout(1500)
    await shot(page, '13-org-aid')
    await goNav(page, 'الإحصاء')
    await page.waitForTimeout(1500)
    await shot(page, '14-org-stats')
    console.log('done →', outDir)
  } catch (error) {
    await page.screenshot({ path: path.join(outDir, 'debug-failure.png') }).catch(() => {})
    throw error
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

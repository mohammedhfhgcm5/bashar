// Run only against an isolated, disposable local API with its own supervisor.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const { BOOTSTRAP_SUPERVISOR_EMAIL: email, BOOTSTRAP_SUPERVISOR_PASSWORD: password } = process.env
assert(email && password && process.env.REPAIR_TEST_DB === 'isolated')
const id = randomUUID()
async function call(path, body, token, status) {
  const form = body instanceof FormData
  const res = await fetch('http://127.0.0.1:3000/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(form ? {} : { 'Content-Type': 'application/json' }),
    },
    body: form ? body : body ? JSON.stringify(body) : undefined,
  })
  if (status) {
    assert.equal(res.status, status, path)
    return
  }
  if (!res.ok) throw Error(path + ' ' + res.status + ' ' + (await res.json()).message)
  return res.json()
}
const admin = (await call('auth/login', { email, password })).accessToken
const citizen = (
  await call('auth/register', {
    role: 'CITIZEN',
    fullName: 'حساب اختبار',
    phone: '0900000000',
    email: id + '@example.test',
    password: randomUUID(),
  })
).accessToken
const rate = {
  name: 'مادة اختبار',
  code: id,
  kind: 'material',
  currency: 'USD',
  unit: 'كغ',
  region: '',
  effective: '2025-01-01',
  origin: 'اختبار فقط',
  price: '3',
  active: true,
}
const rule = {
  name: 'إصلاح اختبار',
  code: 'R' + id,
  kind: 'rule',
  type: id,
  element: 'الأرضية',
  unit: 'م²',
  levels: ['LOW'],
  engineering: false,
  active: true,
  lines: [{ code: id, rate: 0.25, waste: 10 }],
}
await call('repairs/catalog', { base: 0, entry: rate }, citizen, 403)
for (const entry of [rate, rule]) await call('repairs/catalog', { base: 0, entry }, admin)
const room = randomUUID()
const survey = {
  currency: 'USD',
  photos: [{ image: '0', room }],
  rooms: [
    {
      id: room,
      name: 'نوم',
      type: 'غرفة نوم',
      condition: 'متضررة',
      area: 20,
      damages: [
        {
          id: randomUUID(),
          type: id,
          element: rule.element,
          method: 'مساحة مباشرة',
          area: 8,
          confirmed: true,
          source: 'MANUAL',
          engineering: false,
          level: 'LOW',
          images: ['0'],
        },
      ],
    },
  ],
}
const form = new FormData()
for (const [k, v] of Object.entries({
  address: 'عنوان اختبار',
  propertyType: 'VILLA',
  lat: 33,
  lng: 36,
  description: 'اختبار بلاغ محلي فقط',
  damageLevel: 'LOW',
  intent: 'SUBMITTED',
  survey: JSON.stringify(survey),
}))
  form.append(k, v)
form.append(
  'images',
  new Blob(
    [
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    ],
    { type: 'image/png' },
  ),
  'sample.png',
)
const report = await call('reports', form, citizen)
const url = 'repairs/' + report.id
const read = async () => (await call(url, null, citizen)).estimates
const [first] = await read()
assert.equal(first.result.total, '6.60')
assert.equal(first.survey.rooms[0].damages[0].images[0], report.images[0].id)
await call(url, { base: 1, survey: first.survey, reason: 'تعديل' }, citizen, 403)
await call(url + '/approve', { base: 1 }, admin, 409)
await call('reports/' + report.id + '/review', { action: 'APPROVE' }, admin)
await call(url + '/approve', { base: 1 }, admin)
await call('repairs/catalog', { base: 1, entry: { ...rate, price: '5' } }, admin)
await call(url, { base: 1, survey: first.survey, reason: 'تحديث الأسعار' }, admin)
const [second, prior] = await read()
assert.equal(second.result.total, '11.00')
assert(prior.approvedAt)
assert.equal(prior.result.total, '6.60')
assert.equal((await call(url, null, admin)).coverage.remaining, '6.60')
console.log(
  'Verified report, RBAC, links, approval, revisions and coverage. Vision:',
  report.assessment?.status,
)
const orgLogin = { email: randomUUID() + '@example.test', password: randomUUID() }
const org = await call(
  'organizations',
  { name: 'اختبار ' + id, contactEmail: orgLogin.email, contactPhone: '0990000000' },
  admin,
)
await call(
  'users',
  {
    ...orgLogin,
    fullName: 'منظمة اختبار',
    phone: '0990000000',
    role: 'ORGANIZATION',
    organizationId: org.id,
  },
  admin,
)
const staff = (await call('auth/login', orgLogin)).accessToken
assert.equal((await call(url, null, staff)).estimates.length, 1)
const aid = await call('aid', { reportId: report.id, aidType: 'RECONSTRUCTION' }, staff)
const allocation = { currency: 'USD', value: '3.30', items: [{ code: id, quantity: 1 }] }
await call('repairs/aid/' + aid.id, allocation, citizen, 403)
await call('repairs/aid/' + aid.id, allocation, staff)
assert.equal((await call(url, null, admin)).coverage.delivered, '0.00')
const delivered = await fetch('http://127.0.0.1:3000/api/aid/' + aid.id, {
  method: 'PATCH',
  headers: { Authorization: 'Bearer ' + staff, 'Content-Type': 'application/json' },
  body: JSON.stringify({ status: 'DELIVERED' }),
})
assert(delivered.ok)
const summary = (await call(url, null, admin)).coverage
assert.equal(summary.percent, '50.00')
assert.equal(summary.items[0].remaining, '1.2')
const structural = structuredClone(first.survey)
structural.rooms[0].damages[0].engineering = true
await call(url, { base: 2, survey: structural, reason: 'تدقيق هندسي' }, admin)
await call(url + '/approve', { base: 3 }, admin, 409)
assert((await call('repairs/engineering/queue', null, admin)).some((x) => x.id === report.id))
await call('repairs/engineering/queue', null, staff, 403)
console.log('Verified organization scope, delivered aid, material balance and engineering hold')
const legacy = new FormData()
for (const [key, value] of form.entries())
  if (!['images', 'survey', 'intent', 'propertyType'].includes(key)) legacy.append(key, value)
legacy.append('intent', 'DRAFT')
legacy.append('propertyType', 'HOUSE')
const old = await call('reports', legacy, citizen)
assert.deepEqual((await call('repairs/' + old.id, null, citizen)).estimates, [])
await call('repairs/' + old.id, null, staff, 403)
assert.equal(report.assessment.status, 'FAILED', 'The one-pixel image should exercise manual fallback')
console.log('Verified legacy draft and failed inference fallback')

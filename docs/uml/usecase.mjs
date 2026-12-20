// UML use case diagram of the platform, drawn as SVG.
// Actors and use cases follow the API role guards (@Roles in apps/api/src/**/**.controller.ts).
const W = 1900,
  H = 1690
const COL = { L: 560, M: 950, R: 1340 }
const RX = 165,
  RY = 40

// [id, column, y, label]
const cases = [
  ['login', 'M', 310, 'تسجيل الدخول\nوتجديد الجلسة'],
  ['locate', 'M', 415, 'تحديد موقع العقار\nعلى الخريطة'],
  ['price', 'M', 625, 'حساب تقدير\nكلفة الإصلاح'],
  ['detect', 'M', 1150, 'كشف الأضرار آلياً\nمن الصور'],

  ['register', 'R', 310, 'إنشاء حساب جديد'],
  ['wizard', 'R', 415, 'إنشاء بلاغ\nعبر المعالج'],
  ['rooms', 'R', 520, 'مسح الغرف والمرافق'],
  ['damages', 'R', 625, 'تسجيل الأضرار\nوقياسها'],
  ['draft', 'R', 730, 'حفظ مسودة على الجهاز\nأو في الحساب'],
  ['submit', 'R', 835, 'إرسال البلاغ للمراجعة'],
  ['follow', 'R', 940, 'متابعة البلاغات\nوالخريطة'],
  ['resubmit', 'R', 1045, 'تعديل البلاغ المعاد\nوإعادة إرساله'],
  ['photos', 'R', 1150, 'رفع الصور\nوربطها بالغرف'],

  ['review', 'L', 310, 'مراجعة البلاغ\nاعتماد / رفض / تعديل'],
  ['users', 'L', 415, 'إدارة المستخدمين\nوالمنظمات'],
  ['catalog', 'L', 520, 'إدارة المواد والأجور\nوقواعد الإصلاح'],
  ['revise', 'L', 625, 'تعديل التقدير\nبإصدار جديد'],
  ['approve', 'L', 730, 'الاعتماد المالي\nللتقدير'],
  ['referrals', 'L', 835, 'متابعة الإحالات\nالهندسية'],
  ['stats', 'L', 940, 'عرض الإحصاءات'],
  ['aidlist', 'L', 1045, 'متابعة توزيعات\nالمساعدة'],
  ['aid', 'L', 1150, 'تسجيل توزيع مساعدة\nعلى بلاغ معتمد'],
  ['coverage', 'L', 1255, 'تسجيل قيمة المساعدة\nوتغطيتها للكلفة'],
  ['aidstatus', 'L', 1360, 'تحديث حالة\nالتوزيع'],
]

for (const c of cases) c[2] += 40

const actors = {
  user: { x: 950, y: 115, label: 'المستخدم', top: true },
  reporter: { x: 1760, y: 760, label: 'المُبلِّغ' },
  citizen: { x: 1690, y: 1110, label: 'مواطن' },
  resident: { x: 1830, y: 1110, label: 'مقيم' },
  supervisor: { x: 140, y: 660, label: 'المشرف' },
  org: { x: 140, y: 1280, label: 'المنظمة' },
}

const links = {
  user: ['login'],
  reporter: ['register', 'wizard', 'rooms', 'damages', 'draft', 'submit', 'follow', 'resubmit', 'photos'],
  supervisor: ['review', 'users', 'catalog', 'revise', 'approve', 'referrals', 'stats', 'aidlist'],
  org: ['stats', 'aidlist', 'aid', 'coverage', 'aidstatus'],
}
const includes = [
  ['wizard', 'locate'],
  ['damages', 'price'],
  ['revise', 'price'],
  ['photos', 'detect'],
]
const groups = [
  ['R', 290, 1240, 'البلاغ وتقدير الإصلاح'],
  ['M', 290, 1240, 'خدمات مشتركة'],
  ['L', 290, 925, 'المراجعة والإدارة'],
  ['L', 940, 1450, 'المساعدات والإحصاء'],
]

const at = (id) => {
  const c = cases.find((k) => k[0] === id)
  return { x: COL[c[1]], y: c[2] }
}
// Point on the use case ellipse boundary facing (tx, ty).
function edge(id, tx, ty) {
  const { x, y } = at(id),
    dx = tx - x,
    dy = ty - y
  const t = 1 / Math.sqrt((dx / RX) ** 2 + (dy / RY) ** 2)
  return { x: x + dx * t, y: y + dy * t }
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
function text(x, y, label, size = 19, weight = 500) {
  const lines = label.split('\n'),
    gap = size * 1.25,
    y0 = y - ((lines.length - 1) * gap) / 2
  return lines
    .map(
      (l, i) =>
        `<text x="${x}" y="${y0 + i * gap}" font-size="${size}" font-weight="${weight}" text-anchor="middle" dominant-baseline="central" direction="rtl">${esc(l)}</text>`,
    )
    .join('')
}
function stick({ x, y, label, top }) {
  const s = `<g stroke="#1e1b4b" stroke-width="3" fill="none" stroke-linecap="round">
    <circle cx="${x}" cy="${y - 55}" r="15" fill="#fff"/>
    <line x1="${x}" y1="${y - 40}" x2="${x}" y2="${y + 5}"/>
    <line x1="${x - 24}" y1="${y - 22}" x2="${x + 24}" y2="${y - 22}"/>
    <line x1="${x}" y1="${y + 5}" x2="${x - 19}" y2="${y + 42}"/>
    <line x1="${x}" y1="${y + 5}" x2="${x + 19}" y2="${y + 42}"/></g>`
  return s + text(x, top ? y - 92 : y + 68, label, 21, 700)
}

export function useCaseSvg() {
  const out = []
  out.push(`<defs>
    <marker id="open" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="13" markerHeight="13" orient="auto-start-reverse">
      <path d="M1 1 L11 6 L1 11" fill="none" stroke="#475569" stroke-width="1.6"/></marker>
    <marker id="hollow" viewBox="0 0 16 16" refX="15" refY="8" markerWidth="20" markerHeight="20" orient="auto-start-reverse">
      <path d="M1 1 L15 8 L1 15 Z" fill="#fff" stroke="#1e1b4b" stroke-width="1.6"/></marker></defs>`)
  out.push(`<rect width="${W}" height="${H}" fill="#fff"/>`)
  // system boundary
  out.push(`<rect x="290" y="210" width="1320" height="1270" rx="18" fill="#fbfcfe" stroke="#1e1b4b" stroke-width="2.5"/>`)
  out.push(text(1440, 250, 'منصة سجل الأضرار', 25, 800))
  for (const [col, y1, y2, label] of groups) {
    const x = COL[col] - RX - 18
    out.push(`<rect x="${x}" y="${y1}" width="${2 * RX + 36}" height="${y2 - y1}" rx="12" fill="#f1f3fb" stroke="#c7cbe6" stroke-dasharray="6 5"/>`)
    out.push(`<text x="${COL[col]}" y="${y1 + 11}" font-size="15" fill="#4b5563" font-weight="700" text-anchor="middle" dominant-baseline="central" direction="rtl" style="paint-order:stroke" stroke="#fbfcfe" stroke-width="8">${esc(label)}</text>`)
  }
  // associations
  for (const [actor, ids] of Object.entries(links)) {
    const a = actors[actor]
    for (const id of ids) {
      const ay = a.top ? a.y + 45 : a.y - 12
      const c = at(id)
      const p = a.top ? edge(id, a.x, ay) : { x: c.x + (a.x > c.x ? RX : -RX), y: c.y }
      const len = Math.hypot(p.x - a.x, p.y - ay),
        off = a.top ? 0 : 30
      const sx = a.x + ((p.x - a.x) / len) * off,
        sy = ay + ((p.y - ay) / len) * off
      out.push(`<line x1="${sx}" y1="${sy}" x2="${p.x}" y2="${p.y}" stroke="#334155" stroke-width="1.6"/>`)
    }
  }
  // include dependencies
  for (const [from, to] of includes) {
    const b = at(to),
      a = at(from)
    const p = edge(from, b.x, b.y),
      q = edge(to, a.x, a.y)
    out.push(`<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" stroke="#475569" stroke-width="1.6" stroke-dasharray="7 5" marker-end="url(#open)"/>`)
    const mx = (p.x + q.x) / 2,
      my = (p.y + q.y) / 2 - 13
    out.push(`<text x="${mx}" y="${my}" font-size="14" fill="#334155" text-anchor="middle" font-family="Consolas, monospace">«include»</text>`)
  }
  // generalization: citizen/resident -> reporter; reporter/supervisor/org -> user
  const tri = (pts) =>
    `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#1e1b4b" stroke-width="1.8" marker-end="url(#hollow)"/>`
  const plain = (pts) =>
    `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#1e1b4b" stroke-width="1.8"/>`
  out.push(plain([[1690, 1038], [1690, 995], [1830, 995], [1830, 1038]]))
  out.push(tri([[1760, 995], [1760, 852]]))
  out.push(tri([[1760, 688], [1760, 100], [988, 100]]))
  out.push(plain([[140, 1208], [140, 1170], [60, 1170], [60, 100], [140, 100]]))
  out.push(tri([[140, 588], [140, 100], [912, 100]]))
  // use cases
  for (const [id, col, y, label] of cases) {
    out.push(`<ellipse cx="${COL[col]}" cy="${y}" rx="${RX}" ry="${RY}" fill="#eef0fb" stroke="#2f3e9e" stroke-width="2"/>`)
    out.push(text(COL[col], y, label, 18))
  }
  for (const a of Object.values(actors)) out.push(stick(a))
  // secondary actor: vision service
  const d = at('detect')
  out.push(`<line x1="${d.x}" y1="${d.y + RY}" x2="${d.x}" y2="1560" stroke="#334155" stroke-width="1.6"/>`)
  out.push(`<rect x="${d.x - 170}" y="1560" width="340" height="96" rx="10" fill="#fff8e7" stroke="#8a6d1e" stroke-width="2"/>`)
  out.push(`<text x="${d.x}" y="1590" font-size="15" text-anchor="middle" fill="#6b5417" font-family="Consolas, monospace">«system»</text>`)
  out.push(text(d.x, 1627, 'نموذج الرؤية YOLOv8 (ONNX)', 19, 700))
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Segoe UI, Tahoma, sans-serif" fill="#0f172a">${out.join('')}</svg>`
}

// Renders the thesis diagrams to PNG: node docs/uml/render.mjs
// Mermaid is loaded from the jsDelivr CDN inside a headless Chrome page.
import { chromium } from 'playwright'
import { readFile, writeFile } from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'
import { useCaseSvg } from './usecase.mjs'

const dir = path.dirname(fileURLToPath(import.meta.url))
const font = `font-family: 'Segoe UI', Tahoma, sans-serif;`

const flow = [
  ['أبعاد الغرفة', 'المساحة = الطول × العرض\nالجدران = ضعف (ط + ع) × الارتفاع\nالصافي = الجدران − مساحة الفتحات'],
  ['قياس الضرر', 'طول × عرض، مساحة، طول،\nحجم أو عدد قطع\nبشرط تأكيد القياس والشدة'],
  ['فحص السلامة', 'شق عميق، عمود، جسر، شدة حرجة\nأو مساحة تتجاوز سطح العنصر\n← إحالة هندسية دون تسعير'],
  ['مطابقة القاعدة', 'النوع + العنصر + الشدة + الوحدة\n+ الإكساء، وقاعدة الجدار\nتنطبق على الجدران الأربعة'],
  ['بنود المواد', 'الكمية × معامل الاستهلاك\n× (1 + نسبة الهدر)\n× سعر الوحدة'],
  ['بنود الأجور', 'كمية العمل × أجرة الوحدة\nبوحدة القاعدة نفسها'],
  ['التقريب والجمع', 'كل بند يُقرَّب لمنزلتين HALF_UP\nثم يُجمع للضرر فالغرفة'],
  ['الإجمالي', 'المواد + الأجور + النقل\n+ إزالة الأنقاض + أخرى\nبعملة واحدة دون تحويل'],
  ['الإصدار والاعتماد', 'كل حساب يحفظ إصداراً ثابتاً\nيعتمده المشرف مالياً\nبعد اعتماد البلاغ'],
  ['تغطية المساعدات', 'قيمة التوزيعات المسلّمة\nمقابل الإجمالي المعتمد\nوالمتبقي من المواد'],
]
const flowHtml = `<div id="fig" style="${font} direction: rtl; width: 1500px; padding: 28px; background: #fff;
  display: grid; grid-template-columns: repeat(5, 1fr); gap: 46px 40px; counter-reset: s;">
  ${flow
    .map(
      ([t, d], i) => `<div style="grid-row: ${i < 5 ? 1 : 2}; grid-column: ${i < 5 ? i + 1 : 10 - i}; position: relative; border: 2px solid ${i === 2 ? '#be123c' : '#2f3e9e'}; border-radius: 14px;
        background: ${i === 2 ? '#fff1f3' : '#eef0fb'}; padding: 14px 14px 16px; min-height: 150px;">
        <div style="display:flex; align-items:center; gap:10px; margin-bottom:8px;">
          <span style="flex:none; width:30px; height:30px; border-radius:50%; background:${i === 2 ? '#be123c' : '#2f3e9e'}; color:#fff;
            display:grid; place-items:center; font-weight:800; font-size:16px;">${i + 1}</span>
          <b style="font-size:20px; color:#0f172a;">${t}</b></div>
        <div style="white-space: pre-line; font-size: 16px; line-height: 1.55; color: #334155;">${d}</div>
        ${
          i < 4
            ? `<span style="position:absolute; left:-36px; top:50%; transform:translateY(-50%); font-size:30px; color:#475569;">←</span>`
            : i > 4 && i < 9
            ? `<span style="position:absolute; right:-36px; top:50%; transform:translateY(-50%); font-size:30px; color:#475569;">→</span>`
            : i === 4
              ? `<span style="position:absolute; bottom:-42px; left:50%; transform:translateX(-50%); font-size:30px; color:#475569;">↓</span>`
              : ''
        }
      </div>`,
    )
    .join('')}
</div>`
// Steps snake: the first row runs right to left, the second returns left to right under step 5.
const flowPage = flowHtml

const mermaidPage = (src) => `<!doctype html><html><head><meta charset="utf-8">
<script src="https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"></script></head>
<body style="margin:0;background:#fff"><div id="fig" style="display:inline-block;padding:20px;background:#fff">
<pre class="mermaid">${src.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre></div>
<script>
mermaid.initialize({ startOnLoad: false, theme: 'base', er: { useMaxWidth: false, layoutDirection: 'TB', diagramPadding: 10 },
  themeVariables: { fontFamily: 'Segoe UI, Tahoma, sans-serif', fontSize: '15px', primaryColor: '#eef0fb',
    primaryBorderColor: '#2f3e9e', primaryTextColor: '#0f172a', lineColor: '#475569',
    attributeBackgroundColorOdd: '#ffffff', attributeBackgroundColorEven: '#f6f7fb' } })
mermaid.run().then(() => (window.done = true), (e) => (window.done = String(e)))
</script></body></html>`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 2000, height: 1200 } })

async function shoot(html, out, wait) {
  await page.setContent(html, { waitUntil: 'load' })
  if (wait) {
    await page.waitForFunction(() => window.done, null, { timeout: 60_000 })
    const done = await page.evaluate(() => window.done)
    if (done !== true) throw new Error(out + ': ' + done)
  }
  await page.locator('#fig').screenshot({ path: path.join(dir, out) })
  console.log('rendered', out)
}

await shoot(`<!doctype html><meta charset="utf-8"><body style="margin:0"><div id="fig" style="display:inline-block">${useCaseSvg()}</div>`, 'usecase.png')
await shoot(`<!doctype html><meta charset="utf-8"><body style="margin:0">${flowPage}`, 'cost-flow.png')
for (const name of ['erd', 'survey'])
  await shoot(mermaidPage(await readFile(path.join(dir, `${name}.mmd`), 'utf8')), `${name}.png`, true)
await writeFile(path.join(dir, 'usecase.svg'), useCaseSvg())
await browser.close()

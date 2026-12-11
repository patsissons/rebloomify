// Regenerate the link-preview image (public/og.png, 1200×630) and the
// Apple touch icon from the favicon mark. Run: pnpm --filter @rebloomify/web og
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const publicDir = new URL('../public/', import.meta.url)
const mark = readFileSync(new URL('favicon.svg', publicDir), 'utf8')
const markUrl = `data:image/svg+xml;base64,${Buffer.from(mark).toString('base64')}`

const card = `<!doctype html>
<body style="margin:0;width:1200px;height:630px;display:flex;align-items:center;
  gap:64px;padding:0 96px;box-sizing:border-box;color:#f6ead9;
  background:radial-gradient(circle at 20% 30%,#3a2616 0%,#1c1410 60%);
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
  <img src="${markUrl}" width="260" height="260" style="border-radius:56px;
    box-shadow:0 0 0 2px rgba(232,160,76,.35)" />
  <div>
    <div style="font-size:104px;letter-spacing:-3px;line-height:1">
      <span style="font-weight:300;color:#b9a184">Re</span><span style="font-weight:800;
        background:linear-gradient(135deg,#f5c06a,#e07a2f);-webkit-background-clip:text;
        color:transparent">Bloom</span><span style="font-weight:600">ify</span></div>
    <div style="font-size:38px;line-height:1.3;margin-top:28px;color:#d9c3a5;max-width:640px">
      Recipes, iterations and brews for xBloom coffee machines</div>
    <div style="font-size:28px;margin-top:36px;color:#e8a04c">rebloomify.com</div>
  </div>
</body>`

const browser = await chromium.launch()
try {
  const og = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await og.setContent(card)
  await og.screenshot({ path: fileURLToPath(new URL('og.png', publicDir)) })

  const icon = await browser.newPage({ viewport: { width: 180, height: 180 } })
  await icon.setContent(
    `<body style="margin:0;background:#1c1410"><img src="${markUrl}" width="180" height="180" style="display:block" /></body>`,
  )
  await icon.screenshot({
    path: fileURLToPath(new URL('apple-touch-icon.png', publicDir)),
  })
} finally {
  await browser.close()
}

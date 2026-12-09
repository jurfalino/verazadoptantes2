// Dev-only smoke check for /form/preview (spec 2026-12-09 form-question-preview).
// Usage: node scripts/preview-smoke.mjs http://localhost:5191
// Playwright comes from the repo root's node_modules (contract-app has none of its own).
import { chromium } from '../../node_modules/playwright/index.mjs'

const base = (process.argv[2] || '').replace(/\/$/, '')
if (!base) {
    console.error('usage: node scripts/preview-smoke.mjs <base-url>')
    process.exit(2)
}

const HEIGHT = 'buenadoptante:form-preview-height'

const CASES = [
    { name: 'petExperience open → «¿Qué pasó con tu último animal?» as a text box', query: '?q=petExperience&cfg=way:petExperience:open',
        headings: ['¿Qué pasó con tu último animal?'], textarea: true },
    { name: 'carer → shown under «¿Es para vos o es un regalo?»', query: '?q=carer',
        headings: ['¿Es para vos o es un regalo?', '¿Quién lo va a cuidar día a día?'] },
    // An optional screen: «Continuar» is enabled and Enter would advance on /form.
    { name: 'hoursAlone → Enter and «Continuar» both stay put', query: '?q=hoursAlone',
        headings: ['¿Cuántas horas al día estaría solo el animal?'], pressEnter: true },
    { name: 'petsCare with its host off → nothing, height 0 still posted', query: '?q=petsCare&cfg=existingPets', nothing: true },
    { name: 'unknown q → nothing, height 0 still posted', query: '?q=notAQuestion', nothing: true },
]

const browser = await chromium.launch()
const failures = []

for (const c of CASES) {
    const fail = (why) => failures.push(`${c.name}: ${why}`)
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-AR' })
    const page = await context.newPage()
    const requests = []
    page.on('request', r => requests.push(`${r.method()} ${r.url()}`))
    // Unframed, window.parent === window: the page receives its own posts.
    await page.addInitScript((type) => {
        window.__heights = []
        window.addEventListener('message', e => {
            if (e.data && e.data.type === type) window.__heights.push(e.data.height)
        })
    }, HEIGHT)

    try {
        await page.goto(`${base}/form/preview${c.query}`, { waitUntil: 'networkidle' })
        await page.waitForTimeout(300)

        if (c.nothing) {
            if (await page.locator('.ps-title').count()) fail('a .ps-title rendered')
        } else {
            // The screen's title is an <h1>; a follow-up's is the <legend> of its fieldset under it.
            for (const h of c.headings) {
                if (!(await page.getByText(h, { exact: true }).isVisible())) fail(`title «${h}» not visible`)
            }
            if (c.textarea && !(await page.locator('textarea').first().isVisible())) fail('no visible textarea')

            const firstHeading = c.headings[0]
            if (c.pressEnter) {
                await page.keyboard.press('Enter')
                await page.waitForTimeout(300)
                if (!(await page.getByRole('heading', { name: firstHeading, exact: true }).isVisible())) fail('Enter moved off the screen')
            }
            const cont = page.getByRole('button', { name: 'Continuar' })
            if (!(await cont.count())) fail('no «Continuar» button')
            else {
                await cont.click({ force: true })
                await page.waitForTimeout(300)
                if (!(await page.getByRole('heading', { name: firstHeading, exact: true }).isVisible())) fail('«Continuar» moved off the screen')
            }
        }

        if (requests.some(r => /\/submit(\?|$)/.test(r))) fail('a request to /submit was made')
        const stored = await page.evaluate(() => localStorage.length)
        if (stored !== 0) fail(`localStorage has ${stored} item(s)`)

        const heights = await page.evaluate(() => window.__heights)
        if (!heights.length) fail('no height message posted')
        else if (!heights.every(h => typeof h === 'number' && Number.isFinite(h) && h >= 0)) fail(`bad heights ${JSON.stringify(heights)}`)
        else if (c.nothing && !heights.includes(0)) fail(`expected height 0, got ${JSON.stringify(heights)}`)
        else if (!c.nothing && !heights.some(h => h > 0)) fail(`no height > 0, got ${JSON.stringify(heights)}`)
        console.log(`${failures.some(f => f.startsWith(c.name)) ? 'FAIL' : 'ok  '} ${c.name}  heights=${JSON.stringify(heights)}`)
    } catch (e) {
        fail(e instanceof Error ? e.message : String(e))
        console.log(`FAIL ${c.name}`)
    } finally {
        await context.close()
    }
}

await browser.close()
if (failures.length) {
    console.error(`\n${failures.length} failure(s):\n- ${failures.join('\n- ')}`)
    process.exit(1)
}
console.log('\nall preview cases passed')

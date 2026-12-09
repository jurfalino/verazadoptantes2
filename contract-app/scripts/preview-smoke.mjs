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
const SCREEN = 760 // PREVIEW_SCREEN_HEIGHT in src/lib/formPreview.ts

// The real form's draft key for a rescuer link with no animal: draftKey(userId, null)
// in src/lib/adoptionDocs.ts = `${LEGACY_DRAFT_KEY}:${userId ?? '-'}:${animalId ?? '-'}`.
const draftKey = (userId) => `petshield_draft:${userId}:-`
const SEEDED = { key: draftKey('smoke-rescuer'), value: JSON.stringify({ answers: { intent: 'self', hoursAlone: '2-4' }, stepId: 'hoursAlone' }) }

const CASES = [
    { name: 'petExperience open → «¿Qué pasó con tu último animal?» as a text box', query: '?q=petExperience&cfg=way:petExperience:open',
        headings: ['¿Qué pasó con tu último animal?'], textarea: true },
    { name: 'carer → shown under «¿Es para vos o es un regalo?»', query: '?q=carer',
        headings: ['¿Es para vos o es un regalo?', '¿Quién lo va a cuidar día a día?'] },
    // An optional screen: «Continuar» is enabled and Enter would advance on /form.
    { name: 'hoursAlone → Enter and «Continuar» both stay put', query: '?q=hoursAlone',
        headings: ['¿Cuántas horas al día estaría solo el animal?'], pressEnter: true },
    // An applicant's saved draft on this device, for the same rescuer, on another screen.
    { name: 'a saved draft for the same u is neither read nor touched', query: '?u=smoke-rescuer&q=petExperience',
        headings: ['¿Qué pasó con tu último animal?'], draft: SEEDED },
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
        window.__whileLoading = 0
        window.addEventListener('message', e => {
            if (!e.data || e.data.type !== type) return
            window.__heights.push(e.data.height)
            // The editor reveals the frame on the first height: none may come while
            // the form still shows its loading screen.
            if (document.querySelector('[data-testid="form-config-loading"]')) window.__whileLoading++
        })
    }, HEIGHT)
    if (c.draft) {
        await page.addInitScript(({ key, value }) => {
            if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
        }, c.draft)
    }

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
        const stored = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)))
        const want = c.draft ? { [c.draft.key]: c.draft.value } : {}
        if (JSON.stringify(stored) !== JSON.stringify(want)) fail(`localStorage is ${JSON.stringify(stored)}, want ${JSON.stringify(want)}`)

        const heights = await page.evaluate(() => window.__heights)
        const whileLoading = await page.evaluate(() => window.__whileLoading)
        if (whileLoading) fail(`${whileLoading} height(s) posted while the loading screen showed`)
        if (!heights.length) fail('no height message posted')
        else if (!heights.every(h => typeof h === 'number' && Number.isFinite(h) && h >= 0)) fail(`bad heights ${JSON.stringify(heights)}`)
        else if (c.nothing && !heights.includes(0)) fail(`expected height 0, got ${JSON.stringify(heights)}`)
        else if (!c.nothing && !heights.some(h => h > 0)) fail(`no height > 0, got ${JSON.stringify(heights)}`)
        else if (!c.nothing && heights.at(-1) < SCREEN) fail(`last height ${heights.at(-1)} < one phone screen (${SCREEN})`)
        console.log(`${failures.some(f => f.startsWith(c.name)) ? 'FAIL' : 'ok  '} ${c.name}  heights=${JSON.stringify(heights)}`)
    } catch (e) {
        fail(e instanceof Error ? e.message : String(e))
        console.log(`FAIL ${c.name}`)
    } finally {
        await context.close()
    }
}

// The height is the screen's, not the frame's: a frame taller than the content
// must not make the reported height grow, or the editor would feed it back forever.
async function lastHeight(query, height, grow = 0) {
    const context = await browser.newContext({ viewport: { width: 390, height }, locale: 'es-AR' })
    const page = await context.newPage()
    await page.addInitScript((type) => {
        window.__heights = []
        window.addEventListener('message', e => { if (e.data && e.data.type === type) window.__heights.push(e.data.height) })
    }, HEIGHT)
    await page.goto(`${base}/form/preview${query}`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(300)
    if (grow) {
        // A screen taller than one phone screen: the ResizeObserver reports the growth.
        await page.evaluate((px) => {
            const d = document.createElement('div')
            d.style.height = `${px}px`
            document.querySelector('.ps-step-container').append(d)
        }, grow)
        await page.waitForTimeout(300)
    }
    const heights = await page.evaluate(() => window.__heights)
    await context.close()
    return heights.at(-1)
}
{
    const name = 'height does not follow the frame (390×2000 vs 390×844)'
    const query = '?q=petExperience&cfg=way:petExperience:open'
    try {
        const tall = await lastHeight(query, 2000)
        const phone = await lastHeight(query, 844)
        const before = failures.length
        if (!(typeof tall === 'number' && tall < 2000 && tall >= SCREEN)) failures.push(`${name}: in a 2000px frame posted ${tall} (want ${SCREEN} ≤ h < 2000)`)
        if (!(typeof phone === 'number' && Math.abs(tall - phone) <= 2)) failures.push(`${name}: 2000px frame posted ${tall}, 844px frame posted ${phone}`)
        const grown = await lastHeight(query, 2000, 1200)
        if (!(typeof grown === 'number' && grown > Math.max(SCREEN, 1200) && grown < 2000)) failures.push(`${name}: after 1200px more content in a 2000px frame posted ${grown} (want ${Math.max(SCREEN, 1200)} < h < 2000)`)
        console.log(`${failures.length > before ? 'FAIL' : 'ok  '} ${name}  tall=${tall} phone=${phone} grown=${grown}`)
    } catch (e) {
        failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`)
        console.log(`FAIL ${name}`)
    }
}

// Framed by another origin and off screen — a preview opening below the fold on a
// phone. Chrome runs no animation frames there: the height must still come.
{
    const name = 'framed off screen by another origin → a height still comes'
    try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-AR' })
        const page = await context.newPage()
        // The parent must be a site the preview allows to frame it (frame-ancestors in
        // public/_headers): a blank page is refused on a deployed host, which would fail
        // this case for the wrong reason. Served by the test itself, never fetched.
        const parent = 'http://localhost:3000/__preview-smoke-parent'
        await page.route(parent, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="height:9000px"></body>' }))
        await page.goto(parent)
        const heights = await page.evaluate(async (src) => {
            const got = []
            const f = document.createElement('iframe')
            f.style.cssText = 'position:absolute;top:6000px;left:0;width:390px;height:760px;border:0;visibility:hidden'
            addEventListener('message', (e) => { if (e.source === f.contentWindow && e.data && e.data.type === 'buenadoptante:form-preview-height') got.push(e.data.height) })
            f.src = src
            document.body.append(f)
            await new Promise((r) => setTimeout(r, 6000))
            return got
        }, `${base}/form/preview?q=petExperience&cfg=`)
        await context.close()
        const ok = heights.some((h) => h >= SCREEN)
        if (!ok) failures.push(`${name}: got ${JSON.stringify(heights)}`)
        console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  heights=${JSON.stringify(heights)}`)
    } catch (e) {
        failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`)
        console.log(`FAIL ${name}`)
    }
}

await browser.close()
if (failures.length) {
    console.error(`\n${failures.length} failure(s):\n- ${failures.join('\n- ')}`)
    process.exit(1)
}
console.log('\nall preview cases passed')

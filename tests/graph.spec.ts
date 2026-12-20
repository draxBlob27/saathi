import { expect, test, type Page } from '@playwright/test'
import type { Action, Journey, Packet } from '../src/api'

const graphSection = (page: Page) => page.getByRole('region', { name: 'Handoff execution' })

async function applyAction(page: Page, action: Action) {
  const current = await page.request.get('/api/journey')
  expect(current.ok()).toBeTruthy()
  const journey: Journey = await current.json()
  const response = await page.request.post('/api/action', { data: { id: journey.id, version: journey.version, ...action } })
  expect(response.ok()).toBeTruthy()
}

async function openLog(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Activity log', exact: true }).click()
}

test('Strands trace renders both branches, their join and keyboard-selectable execution details', async ({ page }) => {
  await applyAction(page, { action: 'report', doctorAvailable: false })
  await applyAction(page, { action: 'grant' })
  await openLog(page)

  const graph = graphSection(page)
  const report = graph.getByRole('button', { name: /Read Hindi report/ })
  const history = graph.getByRole('button', { name: /Link source records/ })
  const questions = graph.getByRole('button', { name: /Find follow-up questions/ })
  const draft = graph.getByRole('button', { name: /Draft English summary/ })
  const handoff = graph.getByRole('button', { name: /Prepare handoff/ })
  const details = graph.locator('[aria-live="polite"]')
  await expect(graph).toContainText('Local Strands workflow')
  await expect(graph).toContainText('Fictional patient profile')
  await expect(graph.locator('.execution-edges > path')).toHaveCount(5)
  await expect(report).toHaveAttribute('aria-pressed', 'true')
  await expect(details).toContainText('scripted Hindi message')

  await report.focus()
  await page.keyboard.press('Tab')
  await expect(history).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(history).toHaveAttribute('aria-pressed', 'true')
  await expect(details).toContainText('Linked 2 source records.')

  await questions.click()
  await expect(details).toContainText('Read Hindi report and Link source records')
  await draft.click()
  await expect(details).toContainText('Used the summary prepared on the server.')
  await expect(details).toContainText('Uses outputs from Read Hindi report')
  await handoff.click()
  await expect(details).toContainText('Find follow-up questions and Draft English summary')
})

test('the Hindi graph fits a small screen with accessibility settings and respects refusal', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await applyAction(page, { action: 'report', doctorAvailable: false })
  await openLog(page)
  const graph = graphSection(page)
  await expect(graph).toContainText('Awaiting authorization')
  await expect(graph.getByRole('button')).toHaveCount(0)

  await applyAction(page, { action: 'decline' })
  await openLog(page)
  await expect(graph).toContainText('Sharing declined')
  await expect(graph.getByRole('button')).toHaveCount(0)

  await applyAction(page, { action: 'return' })
  await openLog(page)
  await page.getByRole('button', { name: 'Preferences', exact: true }).click()
  for (const name of ['Dark mode', 'Large text', 'High contrast']) {
    await page.getByRole('switch', { name }).click()
  }
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'हिन्दी', exact: true }).click()
  const hindiGraph = page.getByRole('region', { name: 'अनुरोध तैयार करने की प्रक्रिया' })
  await expect(hindiGraph).toContainText('प्रक्रिया पूरी हुई')
  await hindiGraph.getByRole('button', { name: /डॉक्टर के लिए अनुरोध तैयार करें/ }).click()
  await expect(hindiGraph.locator('[aria-live="polite"]')).toContainText('आगे के सवाल एक साथ रखे')
  expect(await page.locator('html').evaluate(html => html.scrollWidth)).toBeLessThanOrEqual(320)
})

test('older traces display recorded steps and no inferred dependencies', async ({ page }) => {
  await applyAction(page, { action: 'report', doctorAvailable: true })
  await page.route('**/api/journey', async route => {
    const response = await route.fetch()
    const journey: Journey = await response.json()
    await route.fulfill({ response, json: {
      ...journey,
      trace: [
        { name: 'Read Hindi report', durationMs: 0.4 },
        { name: 'Link source records', durationMs: 0.8 },
        { name: 'Flag missing details', durationMs: 1.2 },
      ],
    } })
  })

  await openLog(page)
  const graph = graphSection(page)
  await expect(graph).toContainText('Earlier logs contain step timings only.')
  await expect(graph.locator('.execution-edges > path')).toHaveCount(0)
  await graph.getByRole('button', { name: /Flag missing details/ }).click()
  await expect(graph.locator('[aria-live="polite"]')).toContainText('The server recorded the timing for this step.')
})

for (const assistance of ['bedrock', 'fallback'] as const) {
  test(`the clinician handoff displays ${assistance} provenance while retaining manual reply`, async ({ page }) => {
    await applyAction(page, { action: 'report', doctorAvailable: true })
    if (assistance === 'bedrock') {
      await page.route('**/api/auth/me', route => route.fulfill({ json: { enabled: true, role: 'primary' } }))
    }
    await page.route('**/api/clinician?**', async route => {
      const response = await route.fetch()
      const packet: Packet = await response.json()
      await route.fulfill({ response, json: { ...packet, assistance } })
    })
    await page.goto('/')
    if (assistance === 'fallback') {
      await page.getByRole('button', { name: 'Clinician view', exact: true }).click()
    }

    const provenance = page.getByRole('complementary', { name: 'Summary source' })
    if (assistance === 'bedrock') {
      await expect(provenance).toContainText('Amazon Bedrock draft')
      await expect(provenance).toContainText('Verify the draft against the call transcript and source records before replying.')
      await expect(page.getByRole('navigation', { name: 'Patient navigation' })).toHaveCount(0)
    } else {
      await expect(provenance).toContainText('Local fallback summary')
      await expect(provenance).toContainText('The handoff uses the server-prepared summary.')
    }
    const send = page.getByRole('button', { name: 'Send reply' })
    await expect(send).toBeDisabled()
    await page.getByRole('radio', { name: /Call the clinic today/ }).check()
    await send.click()
    await expect(page.getByRole('heading', { name: 'Reply sent' })).toBeVisible()
    if (assistance === 'bedrock') {
      await expect(page.getByRole('button', { name: 'Continue to callback' })).toHaveCount(0)
    }
  })
}

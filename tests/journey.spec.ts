import { test, expect, type Page } from '@playwright/test'

async function decision(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Answer call' }).click()
  const skip = page.getByRole('button', { name: 'Skip line' })
  await skip.click()
  await expect(page.getByText('Savita', { exact: true })).toBeVisible()
  await skip.click()
  const grant = page.getByRole('button', { name: 'Share with Dr. Sen' })
  await expect(grant).toBeDisabled()
  await skip.click()
  await expect(grant).toBeEnabled()
}

test('a reply in another tab reaches the patient, and skipped audio is recorded accurately', async ({ page, context }) => {
  await decision(page)
  await page.getByRole('button', { name: 'Share with Dr. Sen' }).click()
  await expect(page.getByRole('button', { name: 'Open clinician view' })).toBeVisible()

  const clinician = await context.newPage()
  await clinician.goto('/')
  await clinician.getByRole('button', { name: 'Clinician view', exact: true }).click()
  await expect(clinician.getByText('Covering physician', { exact: true })).toBeVisible()
  await clinician.getByRole('button', { name: /Knee care prescription/ }).click()
  await expect(clinician.getByRole('dialog')).toContainText('Physiotherapy referral')
  await expect(clinician.getByRole('dialog')).toContainText('Sample medical record')
  await clinician.getByRole('button', { name: 'Close record' }).click()
  await clinician.getByRole('radio', { name: /Visit the clinic/ }).check()
  await clinician.getByRole('button', { name: 'Send reply' }).click()
  await expect(clinician.getByText('Reply sent')).toBeVisible()
  await clinician.close()

  await page.bringToFront()
  // Headless browsers may keep both tabs visible.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.getByRole('button', { name: 'Call Savita back' }).click()
  await expect(page.getByText(/doctor has replied.*prescriptions/)).toBeVisible()
  await page.getByRole('button', { name: 'Skip line' }).click()
  await page.getByRole('button', { name: 'Skip line' }).click()
  await expect(page.getByRole('heading', { name: 'Follow-up scheduled' })).toBeVisible()
  await page.getByRole('button', { name: 'Activity log' }).click()
  await expect(page.getByText('Callback completed with captions')).toBeVisible()
})

test('refusal keeps the request open for the usual doctor on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await decision(page)
  await page.getByRole('button', { name: 'Wait for Dr. Rao' }).click()
  await expect(page.getByText(/Dr. Sen has no access/)).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Clinician view', exact: true }).click()
  await expect(page.getByText('Sharing was declined')).toBeVisible()
  await page.getByRole('button', { name: 'Care journey' }).click()
  await page.getByRole('button', { name: 'Dr. Rao returns' }).click()
  await page.getByRole('button', { name: 'Open clinician view' }).click()
  await expect(page.getByText('Usual doctor', { exact: true })).toBeVisible()
  await expect(page.getByText('Dr. Meera Rao')).toBeVisible()
  await expect(page.getByText('Dr. Arjun Sen')).toHaveCount(0)
})

test('changing views while consent or a reply is saving restores the correct call', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await decision(page)
  const progress = page.locator('.progress')
  const grant = Promise.withResolvers<void>()
  const reply = Promise.withResolvers<void>()
  await page.route('**/api/action', async route => {
    const action = route.request().postDataJSON().action
    if (action === 'grant') await grant.promise
    if (action === 'reply') await reply.promise
    await route.continue()
  })
  const journey = page.getByRole('button', { name: 'Care journey', exact: true }).first()
  try {
    await page.getByRole('button', { name: 'Share with Dr. Sen' }).click()
    await expect(progress).toContainText('Preparing the handoff…')
    await expect(progress.locator('.progress-ring')).toHaveCSS('animation-name', 'none')
    await page.getByRole('button', { name: 'Activity log' }).click()
    await expect(progress).toContainText('Preparing the handoff…')
    await journey.click()
    await expect(progress).toContainText('Preparing the handoff…')
    await expect(page.getByRole('button', { name: 'Skip line' })).toHaveCount(0)
    grant.resolve()
    await expect(page.locator('.caption')).toContainText('Dr. Sen has received')
    await page.getByRole('button', { name: 'Open clinician view' }).click()
    await page.getByRole('radio', { name: /Visit the clinic/ }).check()
    await page.getByRole('button', { name: 'Send reply' }).click()
    await expect(progress).toContainText('Sending reply…')
    await journey.click()
    await expect(progress).toContainText('Sending reply…')
    await expect(page.getByRole('button', { name: 'Connect wearable' })).toBeDisabled()
    reply.resolve()
    await expect(page.getByRole('button', { name: 'Call Savita back' })).toBeEnabled()
    await expect(progress).toHaveCount(0)
    await expect(page.locator('.caption')).toHaveCount(0)
  } finally {
    grant.resolve()
    reply.resolve()
  }
})

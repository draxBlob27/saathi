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
  await clinician.getByRole('button', { name: /Knee care prescription/ }).click()
  await expect(clinician.getByRole('dialog')).toContainText('Physiotherapy referral')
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
  await expect(page.getByText('Callback simulated with captions')).toBeVisible()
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
  await page.getByRole('button', { name: /Simulate Dr. Rao/ }).click()
  await page.getByRole('button', { name: 'Open clinician view' }).click()
  await expect(page.getByText('Dr. Meera Rao')).toBeVisible()
  await expect(page.getByText('Dr. Arjun Sen')).toHaveCount(0)
})

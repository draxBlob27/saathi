import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('one demo disclosure stays visible across care roles on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('/')
  for (const name of ['Care journey', 'Clinician view', 'Caretaker']) {
    await button(page, name).click()
    await expect(button(page, name)).toHaveAttribute('aria-current', 'page')
    await expect(page.getByText('Demo mode', { exact: true })).toHaveCount(1)
    await expect(page.getByText('Demo mode', { exact: true })).toBeInViewport()
    await expect(page.getByText('Fictional patient data and simulated calls.', { exact: true })).toBeInViewport()
    expect(await page.locator('html').evaluate(root => root.scrollWidth)).toBeLessThanOrEqual(320)
  }
  await button(page, 'Care journey').click()
  await button(page, 'Restart scenario').click()
  await expect(page.getByRole('dialog', { name: 'Restart scenario?' })).toBeVisible()
})

test('notification read state persists and check-in opens from the inbox', async ({ page }) => {
  await page.goto('/')
  const bell = button(page, 'Notifications')
  const inbox = page.getByRole('dialog', { name: 'Notifications' })
  await expect(bell).toHaveAccessibleDescription('1 unread')
  await bell.click()
  await expect(inbox).toContainText('1 unread')
  await button(page, 'Mark all read').click()
  await expect(inbox).toContainText('All caught up')
  await page.keyboard.press('Escape')
  await expect(bell).toBeFocused()
  await page.reload()
  await expect(bell).toBeEnabled()
  await expect(bell).toHaveAccessibleDescription('0 unread')
  await bell.click()
  await inbox.getByRole('button', { name: /Daily check-in/ }).click()
  await expect(inbox).toBeHidden()
  const check = page.getByRole('dialog', { name: 'Daily check-in' })
  await expect(check.getByRole('radio', { name: 'Good' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(check).toBeHidden()
  await expect(bell).toBeFocused()
  await expect(button(page, 'Daily check-in')).toBeVisible()
})

test('Hindi and accessibility settings survive reload and apply to phone navigation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('/')
  await button(page, 'Preferences').click()
  for (const name of ['Dark mode', 'Large text', 'High contrast', 'Reduce motion']) {
    const toggle = page.getByRole('switch', { name })
    await toggle.click()
    await expect(toggle).toBeChecked()
  }
  await page.keyboard.press('Escape')
  await button(page, 'हिन्दी').click()
  await expect(page.getByText('डेमो मोड', { exact: true })).toBeInViewport()
  await expect(page.getByText('मरीज़ की जानकारी और कॉल काल्पनिक हैं।', { exact: true })).toBeInViewport()
  await expect(button(page, 'आज की सेहत')).toBeVisible()
  await page.reload()
  const html = page.locator('html')
  await expect(html).toHaveAttribute('lang', 'hi')
  await expect(html).toHaveAttribute('data-theme', 'dark')
  for (const key of ['large', 'contrast', 'reduced']) await expect(html).toHaveAttribute('data-' + key, 'true')
  const nav = page.getByRole('navigation', { name: 'मरीज़ के विकल्प' })
  await expect(nav).toHaveCSS('position', 'fixed')
  for (const name of ['दवाइयाँ', 'सेहत', 'प्रोफ़ाइल', 'होम']) {
    const link = nav.getByRole('button', { name })
    await link.click()
    await expect(link).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('main h1, main h2').first()).toBeVisible()
    expect(await html.evaluate(root => root.scrollWidth)).toBeLessThanOrEqual(320)
  }
  await button(page, 'English').click()
  await expect(button(page, 'Daily check-in')).toBeVisible()
})

test('the home call card stays inside the viewport on small tablets', async ({ page }) => {
  await page.goto('/')
  await expect(button(page, 'Answer call')).toBeVisible()
  for (const width of [575, 620, 650]) {
    await page.setViewportSize({ width, height: 880 })
    expect(await page.locator('html').evaluate(root => root.scrollWidth)).toBeLessThanOrEqual(width)
  }
})

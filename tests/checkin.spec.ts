import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })

test('daily check-in is reviewed before saving and updates the same entry after a reload', async ({ page }) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const open = button(page, /Daily check-in/)
  const writes: unknown[] = []
  page.on('request', request => {
    if (request.url().endsWith('/api/action')) writes.push(request.postDataJSON().checkIn)
  })
  await open.click()
  await expect(button(page, 'Next')).toBeDisabled()
  await dialog.getByRole('radio', { name: 'Good' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(dialog.getByRole('radio', { name: 'Okay' })).toBeChecked()
  await page.keyboard.press('Tab')
  await expect(button(page, 'Next')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('heading', { name: /pain/ })).toBeFocused()
  await button(page, 'Back').click()
  await expect(dialog.getByRole('radio', { name: 'Okay' })).toBeChecked()
  await button(page, 'Next').click()
  for (const answer of ['A lot of pain', 'Well', 'Less than usual', 'Easy']) {
    await dialog.getByRole('radio', { name: answer, exact: true }).check()
    await button(page, answer === 'Easy' ? 'Review answers' : 'Next').click()
  }
  const note = dialog.getByRole('textbox', { name: 'Note (optional)' })
  await expect(note).toHaveAttribute('maxlength', '500')
  await note.fill('A short walk today')
  await dialog.getByRole('button', { name: /Mood/ }).click()
  await dialog.getByRole('radio', { name: 'Good' }).check()
  await button(page, 'Review answers').click()
  await expect(note).toHaveValue('A short walk today')
  expect(writes).toEqual([])
  await button(page, 'Save check-in').click()
  await expect(dialog.getByRole('heading', { name: 'Check-in saved' })).toBeFocused()
  expect(writes).toEqual([{ mood: 0, pain: 2, sleep: 0, appetite: 1, mobility: 0, note: 'A short walk today' }])
  await page.keyboard.press('Tab')
  await expect(button(page, 'Done')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await page.reload()
  await open.click()
  await expect(note).toHaveValue('A short walk today')
  await dialog.getByRole('button', { name: /Pain/ }).click()
  await expect(dialog.getByRole('radio', { name: 'A lot of pain' })).toBeChecked()
  await dialog.getByRole('radio', { name: 'Some pain' }).check()
  await button(page, 'Review answers').click()
  await button(page, 'Save changes').click()
  await expect(button(page, 'Done')).toBeVisible()
  const { checkIns } = await (await page.request.get('/api/journey')).json()
  expect(checkIns).toHaveLength(1)
  expect(checkIns[0]).toMatchObject({ mood: 0, pain: 1, sleep: 0, appetite: 1, mobility: 0, note: 'A short walk today' })
})

test('Hindi questions support read-aloud, cancel it on Next and work without audio', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.addInitScript(() => {
    const log = () => document.documentElement.dataset
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => [],
      speak: (message: SpeechSynthesisUtterance) => { log().spoken = message.lang + ' ' + message.text },
      cancel: () => { log().stopped = 'yes' },
    } })
  })
  await page.goto('/')
  await button(page, 'हिन्दी').click()
  const open = button(page, /आज की सेहत/)
  await open.click()
  const dialog = page.getByRole('dialog')
  await button(page, 'सवाल सुनें').click()
  await expect(page.locator('html')).toHaveAttribute('data-spoken', /hi-IN आज आपका मन कैसा है.*अच्छा.*उदास/)
  await dialog.getByRole('radio', { name: 'उदास' }).check()
  await button(page, 'आगे').click()
  await expect(page.locator('html')).toHaveAttribute('data-stopped', 'yes')
  await page.keyboard.press('Escape')
  await page.evaluate(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }))
  await open.click()
  await expect(dialog).toContainText('आवाज़ उपलब्ध नहीं है')
  await expect(button(page, 'आगे')).toBeDisabled()
  const answers = ['अच्छा', 'थोड़ा दर्द है', 'अच्छी', 'रोज़ जैसी', 'आसान है']
  for (const answer of answers) {
    await dialog.getByRole('radio', { name: answer, exact: true }).check()
    await button(page, answer === 'आसान है' ? 'जवाब जाँचें' : 'आगे').click()
  }
  await expect(dialog).toContainText('अपने जवाब जाँचें')
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button(page, 'जवाब सहेजें').click()
  await expect(dialog).toContainText('आज के जवाब सहेजे गए')
})

test('Hindi callers can return to the scripted call when microphone access is blocked', async ({ page }) => {
  await page.route('**/api/features', route => route.fulfill({ json: { speech: true } }))
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      getUserMedia: () => Promise.reject(new DOMException('No access', 'NotAllowedError')),
    } })
  })
  await page.goto('/')
  await button(page, 'हिन्दी').click()
  await button(page, 'कॉल उठाएँ').click()
  await button(page, 'अपना संदेश हिंदी में रिकॉर्ड करें').click()
  await button(page, 'रिकॉर्ड करना शुरू करें').click()
  await expect(page.getByRole('alert')).toContainText('माइक्रोफ़ोन इस्तेमाल करने की अनुमति दें')
  await button(page, 'पहले से रिकॉर्ड की गई कॉल सुनें').click()
  await button(page, 'आगे बढ़ें').click()
  await button(page, 'आगे बढ़ें').click()
  await expect(button(page, 'डॉ. सेन से साझा करें')).toHaveAccessibleDescription(/डॉक्टर मीरा राव/)
  await button(page, 'डॉ. राव का इंतज़ार करें').click()
  await expect(page.getByText(/डॉ. सेन जानकारी नहीं देख सकते/)).toBeVisible()
})

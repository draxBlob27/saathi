import { expect, test, type Locator, type Page } from '@playwright/test'

async function openWearables(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect wearable', exact: true }).click()
  return page.getByRole('group', { name: 'Wearable readings' })
}

async function submit(page: Page, button: Locator) {
  const response = page.waitForResponse('**/api/action')
  await button.click()
  expect((await response).ok()).toBe(true)
}

test('preview the latest valid CSV row locally, confirm it, then disconnect on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 })
  const updates: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST') updates.push(request.postData() ?? '')
  })
  const panel = await openWearables(page)
  const file = (contents: string) => panel.getByLabel('Wearable CSV').setInputFiles({
    name: 'watch.csv', mimeType: 'text/csv', buffer: Buffer.from(contents),
  })
  await panel.getByRole('button', { name: /Import CSV/ }).click()
  await file('measuredAt,steps\n2025-02-30T12:00:00Z,5')
  await expect(panel.getByRole('alert')).toContainText('valid date')
  await file('measuredAt,heartRate\n2025-02-28T12:00:00Z,251')
  await expect(panel.getByRole('alert')).toContainText('20 to 250')
  const data = '\uFEFFmeasuredAt,steps,heart_rate,spo2,sleepHours,ignored\r\n' +
    '2025-01-15T08:00:00+05:30,"2,450",76,98,7.5,private-column\r\n' +
    '2025-01-15T02:29:00Z,0,65,,0,other'
  await file(data)
  await expect(panel).toContainText('newest of 2')
  await expect(panel).toContainText('2,450')
  await expect(panel).toContainText('replace all sample readings')
  await panel.getByRole('button', { name: 'Cancel' }).click()
  await panel.getByRole('button', { name: /Import CSV/ }).click()
  await file(data)
  await expect(panel.getByText('Review reading')).toBeVisible()
  expect(updates).toHaveLength(0)
  await submit(page, panel.getByRole('button', { name: 'Save reading' }))
  expect(updates).toHaveLength(1)
  expect(updates[0]).not.toContain('private-column')
  expect(JSON.parse(updates[0]).reading).toEqual({
    source: 'csv', measuredAt: '2025-01-15T02:30:00.000Z', steps: 2450, heartRate: 76, spo2: 98, sleepHours: 7.5,
  })

  await openWearables(page)
  await expect(panel).toContainText('2,450')
  await panel.getByRole('button', { name: 'Sample wearable data' }).click()
  await expect(panel.getByText('Sample wearable data', { exact: true })).toBeVisible()
  await expect(panel).toContainText('replace all saved CSV and Bluetooth readings')
  await panel.getByRole('button', { name: 'Cancel' }).click()
  await panel.getByRole('button', { name: 'Disconnect', exact: true }).click()
  expect(updates).toHaveLength(1)
  await submit(page, panel.getByRole('button', { name: 'Disconnect and clear' }))
  await openWearables(page)
  await expect(panel).toBeVisible()
  await expect(panel.getByText('Latest saved reading')).toHaveCount(0)
})

test('Web Bluetooth takes one valid pulse and disconnects before approval', async ({ page }) => {
  await page.addInitScript(() => {
    const sensor = Object.assign(new EventTarget(), {
      value: new DataView(new ArrayBuffer(0)),
      async startNotifications() {
        // No skin contact, truncated 16-bit data, then a valid 16-bit pulse.
        for (const bytes of [[4, 61], [1, 72], [7, 85, 0], [0, 95]]) {
          this.value = new DataView(new Uint8Array(bytes).buffer)
          this.dispatchEvent(new Event('characteristicvaluechanged'))
        }
      },
    })
    const service = { getCharacteristic: async (name: string) => name === 'heart_rate_measurement' && sensor }
    const server = { getPrimaryService: async (name: string) => name === 'heart_rate' && service }
    const device = Object.assign(new EventTarget(), {
      name: 'Mock chest strap',
      gatt: {
        connect: async () => server,
        disconnect: () => { document.body.dataset.ble = 'disconnected' },
      },
    })
    Object.defineProperty(navigator, 'bluetooth', { value: {
      requestDevice: async ({ filters }: { filters: { services: string[] }[] }) =>
        filters[0].services[0] === 'heart_rate' && device,
    } })
  })
  const panel = await openWearables(page)
  await panel.getByRole('button', { name: /Bluetooth monitor/ }).click()
  await panel.getByRole('button', { name: 'Find a monitor' }).click()
  await expect(panel).toContainText('Mock chest strap')
  await expect(panel).toContainText('85 bpm')
  await expect(page.locator('body')).toHaveAttribute('data-ble', 'disconnected')
  await submit(page, panel.getByRole('button', { name: 'Save reading' }))
  await openWearables(page)
  await expect(panel).toContainText('85 bpm')
})

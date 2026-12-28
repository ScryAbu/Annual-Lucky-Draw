// TEST_PROFILE must be an isolated, registered directory. No desktop interaction.
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import assert from 'node:assert/strict'
import { join } from 'node:path'

const profile = process.env.TEST_PROFILE
if (!profile) throw new Error('Set TEST_PROFILE')
const server = await createServer({ mode: 'web', server: { host: '127.0.0.1', port: 5186 } })
let context
try {
  await server.listen()
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true, viewport: { width: 1366, height: 768 },
  })
  const page = context.pages()[0]
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => {
    const clear = CanvasRenderingContext2D.prototype.clearRect
    window.paintCount = 0
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.dataset.celebration) window.paintCount++
      return clear.apply(this, args)
    }
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.getByRole('button', { name: /外观设置/ }).click()
  const effect = page.locator('canvas[data-celebration]')
  const select = page.getByLabel('中奖特效', { exact: true }).and(page.locator('select'))
  assert.equal(await select.inputValue(), 'confetti')
  await select.scrollIntoViewIfNeeded()
  for (const mode of ['fountain', 'stars', 'confetti', 'fireworks']) {
    await select.selectOption(mode)
    await page.waitForFunction(value => {
      const canvas = document.querySelector('canvas[data-celebration="' + value + '"]')
      if (!canvas) return false
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      return pixels.some(v => v > 0)
    }, mode)
  }
  const panel = page.getByRole('region', { name: '中奖特效' })
  await page.waitForTimeout(600)
  await panel.screenshot({ path: join(profile, 'preview.png') })
  const low = page.getByLabel(/低配置模式/)
  await low.check()
  assert.equal(await effect.count(), 0)
  assert.ok(await select.isDisabled())
  await low.uncheck()
  assert.equal(await select.inputValue(), 'fireworks')
  await select.selectOption('none')
  assert.equal(await effect.count(), 0)
  await select.selectOption('fireworks')
  await page.evaluate(async () => {
    const { useEmployeeStore } = await import('/src/stores/employeeStore.ts')
    const { usePrizeStore } = await import('/src/stores/prizeStore.ts')
    const { useThemeStore } = await import('/src/stores/themeStore.ts')
    const { useLotteryStore } = await import('/src/stores/lotteryStore.ts')
    const employees = Array.from({ length: 30 }, (_, i) => ({
      id: String(i + 1).padStart(3, '0'), name: '嘉宾' + (i + 1), department: '产品部', photoFile: '', isWinner: false,
    }))
    const prize = { id: 'demo', name: '一等奖', count: 30, winners: [], includeWinners: false, isTemporary: false, order: 0 }
    useEmployeeStore.setState({ employees })
    usePrizeStore.setState({ prizes: [prize] })
    window.reveal = (n, lowPower = false) => {
      window.paintCount = 0
      useThemeStore.getState().setDisplayOptions({ lowPower })
      useLotteryStore.setState({ status: 'showing', currentWinners: employees.slice(0, n), currentPrize: prize })
    }
    location.hash = '/lottery'
  })
  await page.getByRole('button', { name: '开始', exact: true }).waitFor()
  assert.equal(await effect.count(), 0)
  for (const count of [1, 30]) {
    if (count === 30) await page.setViewportSize({ width: 3840, height: 2160 })
    await page.evaluate(n => window.reveal(n), count)
    await effect.waitFor()
    assert.equal(await effect.count(), 1)
    await page.waitForFunction(() => window.paintCount > 10)
    const info = await effect.evaluate(c => [c.width, c.height, getComputedStyle(c).pointerEvents])
    assert.deepEqual(info, [1280, 720, 'none'])
    if (count === 1) {
      await page.waitForTimeout(280)
      await page.screenshot({ path: join(profile, 'single.png') })
    }
    await effect.waitFor({ state: 'detached', timeout: 6000 })
    const draws = await page.evaluate(() => window.paintCount)
    assert.ok(draws <= 81)
    console.log({ count, draws, info })
    assert.equal(await page.locator('h3').count(), count)
    await page.keyboard.press('Space')
    await page.getByRole('heading', { name: '一等奖' }).waitFor({ state: 'hidden' })
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  const popup = page.waitForEvent('popup')
  await page.evaluate(async () => (await import('/src/utils/screenLink.ts')).openScreen())
  const screen = await popup
  screen.on('pageerror', e => errors.push(e.message))
  await screen.getByText('一等奖', { exact: true }).first().waitFor()
  await page.evaluate(() => window.reveal(1))
  await page.waitForFunction(() => window.paintCount >= 3)
  const projected = screen.locator('canvas[data-celebration="fireworks"]')
  await projected.waitFor()
  assert.deepEqual(await screen.locator('h3').allTextContents(), await page.locator('h3').allTextContents())
  await screen.keyboard.press('Space')
  await effect.waitFor({ state: 'detached', timeout: 1500 })
  await projected.waitFor({ state: 'detached', timeout: 1500 })
  const stopped = await page.evaluate(() => window.paintCount)
  await page.waitForTimeout(450)
  assert.equal(await page.evaluate(() => window.paintCount), stopped)
  await page.evaluate(() => window.reveal(1, true))
  await page.getByRole('heading', { name: '一等奖' }).waitFor()
  await page.waitForTimeout(600)
  assert.equal(await effect.count(), 0)
  assert.equal(await page.evaluate(() => window.paintCount), 0)
  await screen.getByRole('heading', { name: '一等奖' }).waitFor()
  assert.equal(await projected.count(), 0)
  await screen.close()
  await page.keyboard.press('Space')
  // 两个附加模式实际抽取、确认结果落库，只在揭晓后播放。
  await page.evaluate(async () => {
    const { db } = await import('/src/db/database.ts')
    const { useEmployeeStore } = await import('/src/stores/employeeStore.ts')
    const { usePrizeStore } = await import('/src/stores/prizeStore.ts')
    const { useThemeStore } = await import('/src/stores/themeStore.ts')
    const pool = useEmployeeStore.getState().employees.slice(0, 3).map(p => ({ ...p, points: 1 }))
    await db.employees.bulkPut(pool)
    await db.prizes.bulkPut(usePrizeStore.getState().prizes)
    await useEmployeeStore.getState().loadFromDB()
    useThemeStore.getState().setDisplayOptions({ lowPower: false, showPhoto: false })
  })
  for (const route of ['/prize-wheel', '/ultimate']) {
    await page.evaluate(route => { location.hash = route }, route)
    if (route === '/prize-wheel') await page.getByRole('button', { name: /嘉宾1/ }).click()
    await page.getByRole('button', { name: '开始', exact: true }).click()
    assert.equal(await effect.count(), 0)
    await page.getByRole('button', { name: '停止', exact: true }).click()
    await page.getByRole('button', { name: '继续', exact: true }).waitFor()
    await effect.waitFor()
    assert.equal(await effect.getAttribute('data-celebration'), 'fireworks')
    await page.waitForTimeout(600)
    await page.keyboard.press('Space')
    await effect.waitFor({ state: 'detached' })
  }
  const winners = await page.evaluate(async () => {
    const { db } = await import('/src/db/database.ts')
    return (await db.prizes.get('demo')).winners
  })
  assert.equal(new Set(winners).size, 2)
  assert.deepEqual(errors, [])
  console.log('Celebration checks passed')
} finally {
  await context?.close()
  await server.close()
}

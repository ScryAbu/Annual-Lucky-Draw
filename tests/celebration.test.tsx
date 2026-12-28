import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import Celebration from '../src/components/WinnerDisplay/Celebration'
import { createCelebration } from '../src/components/WinnerDisplay/paintCelebration'
import { useThemeStore } from '../src/stores/themeStore'

vi.mock('../src/components/WinnerDisplay/paintCelebration', () => ({ createCelebration: vi.fn() }))
const card = { current: document.createElement('div') }
const paint = vi.fn()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  vi.mocked(createCelebration).mockReturnValue(paint)
  useThemeStore.getState().setDisplayOptions({ lowPower: false, winnerEffect: undefined })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

it('旧设置默认彩纸，每次揭晓只播放一次，限帧后释放画布', () => {
  const view = render(<Celebration card={card} />)
  expect(view.container.querySelector('canvas')?.dataset.celebration).toBe('confetti')
  act(() => vi.advanceTimersByTime(3100))
  expect(createCelebration).toHaveBeenCalledTimes(1)
  expect(paint.mock.calls.length).toBeGreaterThan(0)
  expect(paint.mock.calls.length).toBeLessThanOrEqual(81)
  expect(view.container.querySelector('canvas')).toBeNull()
  expect(vi.getTimerCount()).toBe(0)
})

it.each([100, 800])('在 %i 毫秒提前关闭时取消后续绘制', ms => {
  const view = render(<Celebration card={card} />)
  act(() => vi.advanceTimersByTime(ms))
  view.unmount()
  const calls = paint.mock.calls.length
  act(() => vi.advanceTimersByTime(4000))
  expect(paint).toHaveBeenCalledTimes(calls)
  expect(vi.getTimerCount()).toBe(0)
})

it('低配置模式与手动关闭都不分配画布或安排绘制', () => {
  for (const lowPower of [true, false]) {
    useThemeStore.getState().setDisplayOptions({ lowPower, winnerEffect: lowPower ? 'fireworks' : 'none' })
    vi.advanceTimersByTime(0) // 先派发持久化设置触发的 storage 事件
    const view = render(<Celebration card={card} />)
    expect(view.container.querySelector('canvas')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    view.unmount()
  }
})

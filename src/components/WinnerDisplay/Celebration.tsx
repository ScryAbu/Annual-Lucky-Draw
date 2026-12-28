import { RefObject, useEffect, useRef, useState } from 'react'
import { useIsPresent } from 'framer-motion'
import { useThemeStore } from '../../stores/themeStore'
import { createCelebration } from './paintCelebration'

interface Props {
  card: RefObject<HTMLElement>
}

export default function Celebration({ card }: Props) {
  const options = useThemeStore(s => s.displayOptions)
  const theme = useThemeStore(s => s.theme.type)
  const present = useIsPresent()
  const effect = options.winnerEffect ?? 'confetti'
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [finished, setFinished] = useState(false)
  const enabled = present && !options.lowPower && effect !== 'none'

  useEffect(() => {
    if (!enabled || finished) return
    let frame = 0
    // 等卡片进入画面再量一次位置。每个窗口最多一张画布，结束即卸载。
    const timer = window.setTimeout(() => {
      if (!canvasRef.current || !card.current) return
      const paint = createCelebration(canvasRef.current, card.current, effect, theme)
      if (!paint) return setFinished(true)
      const start = performance.now()
      let previous = -1
      const tick = (now: number) => {
        const elapsed = Math.max(0, now - start)
        if (elapsed >= 2700) return setFinished(true)
        const sample = Math.floor(elapsed * 30 / 1000)
        if (sample !== previous) {
          paint(elapsed / 1000)
          previous = sample
        }
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }, 300)
    return () => {
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [enabled, finished, card, effect, theme])

  return enabled && !finished ? (
    <canvas ref={canvasRef} aria-hidden="true" data-celebration={effect}
      className="pointer-events-none absolute inset-0 w-full h-full" />
  ) : null
}

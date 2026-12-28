import type { ThemeType, WinnerEffect } from '../../types'

const palettes: Record<ThemeType, string[]> = {
  'tech-dark': ['#fff4c2', '#ffbd57', '#f794e0', '#89eaff', '#c4aeff'],
  'chinese-red': ['#fffbd4', '#ffd25a', '#ff994d', '#ffabb6', '#fff5bf'],
  'minimal-light': ['#e38a0e', '#ec4777', '#6352da', '#0284bb', '#ad42c4'],
}

type Context = CanvasRenderingContext2D
const TAU = Math.PI * 2

function sparkle(ctx: Context, x: number, y: number, size: number) {
  ctx.beginPath()
  ctx.moveTo(x, y - size)
  ctx.quadraticCurveTo(x, y, x + size * 0.75, y)
  ctx.quadraticCurveTo(x, y, x, y + size)
  ctx.quadraticCurveTo(x, y, x - size * 0.75, y)
  ctx.quadraticCurveTo(x, y, x, y - size)
  ctx.fill()
}

// 从照片下方升起，烟花绽放后减速，尾迹随重力下落。
function firework(ctx: Context, colors: string[], x: number, y: number, r: number, time: number, wave: number) {
  if (time < 0 || time >= 1.55) return
  if (time < 0.35) {
    const top = y + r * 1.6 * (1 - time / 0.35) ** 2
    ctx.fillStyle = colors[0]
    for (let i = 0; i < 10; i++) {
      ctx.globalAlpha = 1 - i / 10
      ctx.fillRect(x - 1, top + i * 4, 2, 4)
    }
    ctx.globalAlpha = 1
    sparkle(ctx, x, top, 7)
    return
  }
  const t = (time - 0.35) / 1.2
  const distance = 1 - (1 - t) ** 3
  const tail = Math.max(0, distance - 0.37 * (1 - t))
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r)
  glow.addColorStop(0, colors[0])
  glow.addColorStop(1, colors[1 + 2 * wave] + '00')
  ctx.fillStyle = glow
  ctx.globalAlpha = 0.26 * (1 - t) ** 2
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
  ctx.fillStyle = colors[0]
  ctx.globalAlpha = Math.max(0, 1 - 3 * t)
  sparkle(ctx, x, y, r * 0.35)
  const drop = r * 0.4 * t * t
  for (let i = 0; i < 48; i++) {
    const angle = i * TAU / 48 + wave * 0.18
    const speed = r * (i % 2 ? 1 : 0.65) * (0.9 + 0.1 * Math.sin(i * 31))
    const dx = Math.cos(angle) * speed, dy = Math.sin(angle) * speed
    const px = x + dx * distance, py = y + dy * distance + drop
    ctx.globalAlpha = (1 - t * t) * (0.78 + 0.22 * Math.cos(i + t * 24))
    ctx.strokeStyle = colors[i % 3 ? 1 + wave * 2 : 2 + wave * 2]
    ctx.beginPath()
    ctx.moveTo(x + dx * tail, y + dy * tail + drop * 0.75)
    ctx.lineTo(px, py)
    ctx.stroke()
    if (i % 5 === 0) sparkle(ctx, px, py, Math.min(7, 0.08 * r))
    else ctx.fillRect(px - 1.3, py - 1.3, 2.6, 2.6)
    // 细小余烬在主光束后方闪烁，避免大范围模糊滤镜。
    ctx.globalAlpha *= 0.6
    const ember = distance * (0.18 + (i * 0.37) % 0.72)
    ctx.fillRect(x + dx * ember, y + dy * ember + drop, 2, 2)
  }
}

// 按经过的时间直接计算位置。慢机器跳过中间帧，不补算，粒子数与中奖人数无关。
export function createCelebration(canvas: HTMLCanvasElement, card: HTMLElement, effect: WinnerEffect, theme: ThemeType) {
  const ctx = canvas.getContext('2d')
  const area = canvas.getBoundingClientRect()
  if (!ctx || !area.width || !area.height) return
  const scale = Math.min(1, 1280 / area.width, 720 / area.height)
  const w = canvas.width = Math.round(area.width * scale)
  const h = canvas.height = Math.round(area.height * scale)
  // 只取布局坐标，忽略卡片入场时的位移和缩放。
  const offset = (node: HTMLElement, key: 'offsetTop' | 'offsetLeft') => {
    let result = 0
    for (let el: HTMLElement | null = node; el && el !== canvas.offsetParent; el = el.offsetParent as HTMLElement | null) {
      result += el[key]
    }
    return result
  }
  const anchor = card.querySelector('img') ?? card
  const top = offset(anchor, 'offsetTop') + anchor.offsetHeight / 2
  const left = offset(card, 'offsetLeft')
  const mid = Math.max(h * 0.28, Math.min(h * 0.75, top * scale))
  const margin = Math.min(w / 2, Math.max(w * 0.08, left * scale))
  const r = Math.min(h * 0.24, margin * 0.44)
  const colors = palettes[theme]
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(1.2, r / 80)

  return (seconds: number) => {
    ctx.clearRect(0, 0, w, h)
    for (const side of [-1, 1]) {
      const edge = side < 0 ? margin : w - margin
      const x = edge + side * r * 1.1
      if (effect === 'fireworks') {
        firework(ctx, colors, x, mid, r, seconds, 0)
        firework(ctx, colors, x + side * r * 0.38, mid - r * 0.75, r * 0.68, seconds - 0.85, 1)
        continue
      }
      for (let i = 0; i < 56; i++) {
        // 均匀打散发射时间和落点，避免用抽奖随机源。
        const a = (i * 0.618034) % 1, b = (i * 0.414214) % 1
        ctx.fillStyle = colors[i % colors.length]
        if (effect === 'stars') {
          const t = (seconds - a * 1.65) / 0.95
          if (t < 0 || t > 1) continue
          const pulse = Math.sin(t * Math.PI)
          ctx.globalAlpha = pulse
          sparkle(ctx, edge + side * (0.12 + 1.8 * b) * r, mid + r * (Math.cos(i * 7) - t * 0.8), (4 + i % 10) * pulse)
        } else {
          const falling = effect === 'confetti'
          const t = falling ? (seconds - a * 0.75) / (1.45 + b * 0.5) : (seconds - a * 1.05) / 1.55
          if (t < 0 || t > 1) continue
          const px = falling ? w / 2 + side * b * w / 2 + 16 * Math.sin(t * 7 + i)
            : edge + side * r * (0.15 + (0.12 + b * 2) * t)
          const py = falling ? t * (h + 24) - 12
            : mid + r * (0.9 - (6 + i % 4) * t + 8 * t * t)
          ctx.globalAlpha = Math.min(1, (1 - t) * 3)
          ctx.save()
          ctx.translate(px, py)
          ctx.rotate(i + t * 10)
          ctx.fillRect(-2, -5, 4, (6 + i % 8) * Math.cos(t * 13 + i))
          ctx.restore()
        }
      }
    }
  }
}

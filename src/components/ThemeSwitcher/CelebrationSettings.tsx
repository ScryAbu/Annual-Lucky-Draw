import { useRef, useState } from 'react'
import { WINNER_EFFECTS, WinnerEffect } from '../../types'
import { useThemeStore } from '../../stores/themeStore'
import Celebration from '../WinnerDisplay/Celebration'

const labels: Record<WinnerEffect, string> = {
  confetti: '彩纸飘落', fireworks: '双侧烟花', fountain: '礼花喷泉', stars: '星光闪耀', none: '关闭',
}

export default function CelebrationSettings() {
  const { displayOptions, setDisplayOptions, theme } = useThemeStore()
  const selected = displayOptions.winnerEffect ?? 'confetti'
  const [preview, setPreview] = useState(0)
  const sample = useRef<HTMLDivElement>(null)
  const disabled = displayOptions.lowPower || selected === 'none'
  const light = theme.type === 'minimal-light'

  return <section aria-label="中奖特效" className="border-t border-[var(--border)] mt-4 pt-4">
    <div className="flex items-center justify-between gap-2 mb-3">
      <label htmlFor="winner-effect" className="text-sm font-semibold">中奖特效</label>
      <div className="flex gap-2">
        <select id="winner-effect" className="ui-input text-sm" disabled={displayOptions.lowPower}
          value={selected} onChange={e => {
            setDisplayOptions({ winnerEffect: e.target.value as WinnerEffect })
            setPreview(n => n + 1)
          }}>
          {WINNER_EFFECTS.map(effect => <option key={effect} value={effect}>{labels[effect]}</option>)}
        </select>
        <button type="button" disabled={disabled} className="ui-btn ui-btn-sm self-center"
          onClick={() => setPreview(n => n + 1)}>预览</button>
      </div>
    </div>
    <div className="relative overflow-hidden rounded-xl flex items-center justify-center h-40"
      style={{ background: light ? '#f2f2ff' : theme.type === 'chinese-red' ? '#740f19' : '#161033' }}>
      {preview > 0 && !disabled && <Celebration key={preview} card={sample} />}
      <div ref={sample} className="relative flex flex-col items-center gap-2">
        {displayOptions.showPhoto && <svg aria-hidden="true" viewBox="0 0 64 64" width="64" height="64">
          <circle cx="32" cy="32" r="31" fill={theme.colors.primary} stroke={light ? '#d1d5db' : '#ffedc4'} strokeWidth="2"/>
          <circle cx="32" cy="23" r="10" fill="white"/>
          <path d="M13 48a20 20 0 0 1 38 0Q32 68 13 48" fill="white"/>
        </svg>}
        <span className="font-semibold">{displayOptions.showName ? '张晓明' : displayOptions.showId ? 'A0088' : displayOptions.showDepartment ? '产品研发部' : ''}</span>
      </div>
    </div>
    <p className="text-xs ui-muted mt-2">{displayOptions.lowPower ? '低配置模式已暂停中奖特效，关闭低配置模式后恢复原选择。'
      : selected === 'none' ? '只展示中奖结果，不播放特效。' : '常规抽奖、轮盘和终极大奖通用。每次揭晓播放约 3 秒。'}</p>
  </section>
}

import { clearWinnerRecords } from '../../utils/commitWinners'
import { NumberList } from '../RosterRules'
import { splitList } from '../../utils/participants'
import { eligibleEmployees } from '../../utils/draw'
import Checkin from './Checkin'
import { useEmployeeStore } from '../../stores/employeeStore'
import { useState, useMemo, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { usePrizeStore } from '../../stores/prizeStore'
import { useThemeStore } from '../../stores/themeStore'
import { Prize } from '../../types'
import * as XLSX from 'xlsx'

interface PrizeFormData {
  name: string
  count: number
  isTemporary: boolean
  includeWinners: boolean
  prizeImage?: string
  prizeImageName?: string
}

const defaultFormData: PrizeFormData = {
  name: '',
  count: 1,
  isTemporary: false,
  includeWinners: false,
}

export default function PrizeManager() {
  const { prizes, addPrize, updatePrize, deletePrize, batchImportPrizes } = usePrizeStore()
  const { theme } = useThemeStore()
  
  const employees = useEmployeeStore(s => s.employees)
  const [checking, setChecking] = useState(false)
  const [scope, setScope] = useState<string>()
  const [excluded, setExcluded] = useState('')
  const excludedIds = splitList(excluded)
  const groups = useMemo(() => [...new Set(employees.flatMap(e => e.groups ?? []))], [employees])
  const departments = useMemo(() => [...new Set(employees.map(e => e.department).filter(Boolean))], [employees])
  const known = useMemo(() => new Set(employees.map(e => e.id)), [employees])
  const ids = useMemo(() => scope === undefined ? undefined :
    [...new Set(scope.split(/[\n,，;；\t]+/).map(id => id.trim()).filter(Boolean))], [scope])
  const unknown = ids?.filter(id => !known.has(id)) ?? []
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formData, setFormData] = useState<PrizeFormData>(defaultFormData)
  
  const isDark = theme.type !== 'minimal-light'
  const isChineseRed = theme.type === 'chinese-red'

  // 获取主题按钮样式
  const getPrimaryButtonClass = () => 'ui-btn-primary'

  // 打开新增表单
  const handleAdd = useCallback(() => {
    setExcluded('')
    setScope(undefined)
    setEditingId(null)
    setFormData(defaultFormData)
    setShowForm(true)
  }, [])

  // 打开编辑表单
  const handleEdit = useCallback((prize: Prize) => {
    setExcluded(prize.excludedIds?.join('\n') ?? '')
    setScope(prize.participantIds?.join('\n'))
    setEditingId(prize.id)
    setFormData({
      name: prize.name,
      count: prize.count,
      isTemporary: prize.isTemporary,
      includeWinners: prize.includeWinners,
      prizeImage: prize.prizeImage,
      prizeImageName: prize.prizeImageName,
    })
    setShowForm(true)
  }, [])

  // 选择奖品图片
  const handleSelectImage = useCallback(async () => {
    const result = await window.electronAPI.selectImage()
    if (result) {
      setFormData((prev) => ({
        ...prev,
        prizeImage: result.data,
        prizeImageName: result.name,
      }))
    }
  }, [])

  // 提交表单
  const handleSubmit = () => {
    if (!formData.name || formData.count < 1) return

    if (ids && (!ids.length || unknown.length)) return alert('请填写有效的参与号码')
    if (formData.count < (prizes.find(p => p.id === editingId)?.winners.length ?? 0)) return alert('名额不能少于已中奖人数')
    if (excludedIds.some(id => !known.has(id))) return alert('排除名单中有未匹配号码，请核对')
    const data = { ...formData, excludedIds, name: formData.name.trim(), participantIds: ids }
    if (editingId) {
      updatePrize(editingId, data)
    } else {
      addPrize(data)
    }
    
    setShowForm(false)
    setFormData(defaultFormData)
  }

  const parseBooleanCell = (value: unknown) => {
    if (typeof value === 'boolean') return value
    if (typeof value === 'number') return value > 0
    const normalized = String(value ?? '').trim().toLowerCase()
    return ['是', 'true', '1', 'yes', 'y', '包含', '含已中奖'].includes(normalized)
  }

  const parsePrizeRows = (buffer: ArrayBuffer): PrizeFormData[] => {
    const workbook = XLSX.read(buffer, { type: 'array' })
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' })

    return rows
      .map((row) => {
        const name = String(
          row['奖项'] ||
          row['奖项名称'] ||
          row['名称'] ||
          row['name'] ||
          ''
        ).trim()
        const countValue = Number(
          row['数量'] ||
          row['名额'] ||
          row['中奖人数'] ||
          row['count'] ||
          1
        )
        const count = Number.isFinite(countValue) && countValue > 0 ? Math.floor(countValue) : 1

        return {
          name,
          count,
          isTemporary: parseBooleanCell(row['临时奖项'] || row['是否临时'] || row['isTemporary']),
          includeWinners: parseBooleanCell(row['包含已中奖'] || row['返场抽奖'] || row['includeWinners']),
          prizeImage: undefined,
          prizeImageName: undefined,
        }
      })
      .filter((item) => Boolean(item.name))
  }

  const handleImportPrizes = useCallback(async (mode: 'append' | 'replace') => {
    const result = await window.electronAPI.selectExcel()
    if (!result) return

    try {
      const parsed = parsePrizeRows(result.buffer)
      if (parsed.length === 0) {
        alert('未识别到有效奖项，请确认 Excel 至少包含「奖项名称/奖项」列。')
        return
      }

      if (mode === 'replace' && prizes.length > 0) {
        if (prizes.some(p => p.winners.length)) return alert('请先导出并清除中奖记录，再覆盖奖项')
        const ok = confirm(`将覆盖当前 ${prizes.length} 个奖项并导入 ${parsed.length} 个新奖项，确定继续吗？`)
        if (!ok) return
      }

      batchImportPrizes(parsed, mode)
      alert(`已${mode === 'replace' ? '覆盖' : '追加'}导入 ${parsed.length} 个奖项。`)
    } catch (error) {
      console.error('Failed to import prizes:', error)
      alert('奖项导入失败，请检查 Excel 格式是否正确。')
    }
  }, [batchImportPrizes, prizes])

  // 删除奖项
  const handleDelete = useCallback((id: string) => {
    if (confirm('确定要删除这个奖项吗？')) {
      deletePrize(id)
    }
  }, [deletePrize])

  // 重置所有奖项
  const handleResetAll = useCallback(() => {
    if (confirm('确定要重置所有奖项的中奖记录吗？')) {
      void clearWinnerRecords().catch(() => alert('清除失败，原记录已保留'))
    }
  }, [])

  return (
    <div className="space-y-6">
      {/* 奖项列表 */}
      <div className={`rounded-xl p-6 relative z-10 ${
        'ui-card'
      }`}>
        <div className="flex items-center justify-between mb-4">
          <h3 className={`text-lg font-semibold ${'text-[var(--text)]'}`}>
            奖项列表
          </h3>
          <div className="flex gap-2">
            <button
              onClick={() => handleImportPrizes('append')}
              className={`
                px-4 py-2 rounded-lg text-sm font-medium transition-all
                ${isDark
                  ? 'bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500/30'
                  : 'bg-cyan-100 text-cyan-700 hover:bg-cyan-200'
                }
              `}
            >
              ⬆️ 导入奖项（追加）
            </button>
            <button
              onClick={() => handleImportPrizes('replace')}
              className={`
                px-4 py-2 rounded-lg text-sm font-medium transition-all
                ${isDark
                  ? 'bg-red-500/20 text-red-300 hover:bg-red-500/30'
                  : 'bg-red-100 text-red-700 hover:bg-red-200'
                }
              `}
            >
              🧹 导入奖项（覆盖）
            </button>
            {prizes.length > 0 && (
              <button
                onClick={handleResetAll}
                className={`
                  px-4 py-2 rounded-lg text-sm font-medium transition-all
                  ${isDark
                    ? 'bg-orange-500/20 text-orange-400 hover:bg-orange-500/30'
                    : 'bg-orange-100 text-orange-600 hover:bg-orange-200'
                  }
                `}
              >
                重置记录
              </button>
            )}
            <button
              onClick={handleAdd}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${getPrimaryButtonClass()}`}
            >
              + 添加奖项
            </button>
          </div>
        </div>

        {prizes.length === 0 ? (
          <div className={`text-center py-12 ${'text-[var(--subtle)]'}`}>
            <div className="text-4xl mb-2">🎁</div>
            <p>暂无奖项，请添加</p>
          </div>
        ) : (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-2">
            {prizes.map((prize, index) => (
              <motion.div
                key={prize.id}
                layout
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className={`
                  flex items-center gap-4 p-4 rounded-xl
                  ${'bg-[var(--surface)]'}
                `}
              >
                {/* 序号 */}
                <div className={`
                  w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold
                  ${isChineseRed ? 'bg-yellow-500 text-red-900' : isDark ? 'bg-indigo-600 text-white' : 'bg-blue-100 text-blue-600'}
                `}>
                  {index + 1}
                </div>

                {/* 奖品图片 */}
                {prize.prizeImage ? (
                  <img
                    src={prize.prizeImage}
                    alt={prize.name}
                    className="w-12 h-12 rounded-lg object-cover"
                  />
                ) : (
                  <div className={`
                    w-12 h-12 rounded-lg flex items-center justify-center text-2xl
                    ${isDark ? 'bg-white/10' : 'bg-gray-100'}
                  `}>
                    🎁
                  </div>
                )}

                {/* 奖项信息 */}
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`font-semibold ${'text-[var(--text)]'}`}>
                      {prize.name}
                    </span>
                    {prize.isTemporary && (
                      <span className={`
                        text-xs px-2 py-0.5 rounded-full
                        ${isDark ? 'bg-yellow-500/20 text-yellow-400' : 'bg-yellow-100 text-yellow-600'}
                      `}>
                        临时
                      </span>
                    )}
                    {!!prize.excludedIds?.length && <span className="text-xs ui-muted">排除 {prize.excludedIds.length} 人</span>}
                    {prize.participantIds && <span className="text-xs ui-muted">指定 {prize.participantIds.filter(id => known.has(id)).length} 人</span>}
                    {prize.includeWinners && (
                      <span className={`
                        text-xs px-2 py-0.5 rounded-full
                        ${isDark ? 'bg-purple-500/20 text-purple-400' : 'bg-purple-100 text-purple-600'}
                      `}>
                        含已中奖
                      </span>
                    )}
                  </div>
                  <p className={`text-sm ${'text-[var(--muted)]'}`}>
                    中奖人数: {prize.winners.length} / {prize.count}
                  </p>
                </div>

                {/* 进度条 */}
                <div className="w-32">
                  <div className={`h-2 rounded-full overflow-hidden ${'bg-[var(--surface-2)]'}`}>
                    <motion.div
                      className={`h-full ${
                        prize.winners.length >= prize.count
                          ? 'bg-green-500'
                          : isDark ? 'bg-indigo-500' : 'bg-blue-500'
                      }`}
                      initial={{ width: 0 }}
                      animate={{ width: `${(prize.winners.length / prize.count) * 100}%` }}
                    />
                  </div>
                </div>

                {/* 操作按钮 */}
                <div className="flex gap-2">
                  <button
                    onClick={() => handleEdit(prize)}
                    className={`
                      p-2 rounded-lg transition-all
                      ${'hover:bg-[var(--surface-2)]'}
                    `}
                  >
                    ✏️
                  </button>
                  <button
                    onClick={() => handleDelete(prize.id)}
                    className={`
                      p-2 rounded-lg transition-all
                      ${isDark ? 'hover:bg-red-500/20' : 'hover:bg-red-100'}
                    `}
                  >
                    🗑️
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        )}
        <p className={`text-xs mt-3 ${'text-[var(--subtle)]'}`}>
          导入表头示例：奖项名称、数量、包含已中奖(可选)、临时奖项(可选)
        </p>
      </div>

      {/* 新增/编辑表单弹窗 */}
      <AnimatePresence>
        {showForm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
            onClick={() => !checking && setShowForm(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className={`
                w-full max-w-md max-h-[92vh] overflow-y-auto p-6 rounded-2xl mx-4
                ${'ui-menu'}
              `}
              onClick={(e) => e.stopPropagation()}
            >
              {checking ? <Checkin employees={employees} finish={signed => {
                if (signed) setScope([...new Set([...(ids ?? []), ...signed])].join('\n'))
                setChecking(false)
              }} /> : <>
              <h3 className={`text-xl font-bold mb-6 ${'text-[var(--text)]'}`}>
                {editingId ? '编辑奖项' : '添加奖项'}
              </h3>

              <div className="space-y-4">
                {/* 奖项名称 */}
                <div>
                  <label className={`block text-sm mb-1 ${'text-[var(--muted)]'}`}>
                    奖项名称
                  </label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="如：一等奖、特等奖"
                    className={`
                      w-full px-4 py-3 rounded-xl outline-none transition-colors
                      ${isChineseRed
                        ? 'bg-red-800/50 text-white border border-yellow-500/30 focus:border-yellow-500'
                        : isDark
                          ? 'bg-white/10 text-white border border-white/10 focus:border-indigo-500'
                          : 'bg-gray-100 text-gray-800 border border-gray-200 focus:border-blue-500'
                      }
                    `}
                  />
                </div>

                {/* 中奖人数 */}
                <div>
                  <label className={`block text-sm mb-1 ${'text-[var(--muted)]'}`}>
                    中奖人数
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={formData.count}
                    onChange={(e) => setFormData({ ...formData, count: parseInt(e.target.value) || 1 })}
                    className={`
                      w-full px-4 py-3 rounded-xl outline-none transition-colors
                      ${isChineseRed
                        ? 'bg-red-800/50 text-white border border-yellow-500/30 focus:border-yellow-500'
                        : isDark
                          ? 'bg-white/10 text-white border border-white/10 focus:border-indigo-500'
                          : 'bg-gray-100 text-gray-800 border border-gray-200 focus:border-blue-500'
                      }
                    `}
                  />
                </div>

                {/* 奖品图片 */}
                <div>
                  <label className={`block text-sm mb-1 ${'text-[var(--muted)]'}`}>
                    奖品图片（可选）
                  </label>
                  <div
                    onClick={handleSelectImage}
                    className={`
                      flex items-center gap-4 p-4 rounded-xl cursor-pointer border-2 border-dashed
                      transition-all hover:scale-[1.02]
                      ${isDark
                        ? 'border-white/20 hover:border-indigo-500'
                        : 'border-gray-200 hover:border-blue-500'
                      }
                    `}
                  >
                    {formData.prizeImage ? (
                      <>
                        <img
                          src={formData.prizeImage}
                          alt="奖品"
                          className="w-16 h-16 rounded-lg object-cover"
                        />
                        <div>
                          <p className={`text-sm ${'text-[var(--text)]'}`}>
                            {formData.prizeImageName}
                          </p>
                          <p className={`text-xs ${'text-[var(--subtle)]'}`}>
                            点击更换图片
                          </p>
                        </div>
                      </>
                    ) : (
                      <div className={`text-center w-full ${'text-[var(--subtle)]'}`}>
                        <span className="text-2xl">🖼️</span>
                        <p className="text-sm mt-1">点击上传奖品图片</p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={ids !== undefined} onChange={e => setScope(e.target.checked ? '' : undefined)} />
                      仅限指定名单
                    </label>
                    {typeof window.electronAPI?.startCheckin === 'function' && <button className="ui-btn" disabled={!employees.length} onClick={() => setChecking(true)}>扫码签到</button>}
                  </div>
                  {ids && <>
                    {!!groups.length && <select className="ui-input w-full" aria-label="按分组添加人员" value="" onChange={e => {
                      const added = employees.filter(person => person.groups?.includes(e.target.value)).map(person => person.id)
                      setScope([...new Set([...ids, ...added])].join('\n'))
                    }}>
                      <option value="" disabled>按分组添加人员</option>
                      {groups.map(g => <option key={g}>{g}</option>)}
                    </select>}
                    {!!departments.length && <select className="ui-input w-full" value="" onChange={e => {
                      const added = employees.filter(person => person.department === e.target.value).map(person => person.id)
                      setScope([...new Set([...ids, ...added])].join('\n'))
                    }}>
                      <option value="" disabled>按部门添加人员</option>
                      {departments.map(d => <option key={d}>{d}</option>)}
                    </select>}
                    <textarea className="w-full rounded-xl p-3 bg-black/10 border border-[var(--border)]" rows={3}
                      placeholder="粘贴 Excel 工号 / 号码列，每行一个，或用逗号分隔" value={scope} onChange={e => setScope(e.target.value)} />
                    <div className="flex items-center justify-between">
                      <span>已匹配 {ids.length - unknown.length} / {employees.length} 人</span>
                      <button className="underline" onClick={() => navigator.clipboard.writeText(ids.join('\n'))}>复制号码</button>
                    </div>
                    {unknown.length > 0 && <p className="text-red-400">未匹配 {unknown.length} 个号码，含 {unknown.slice(0, 3).join('、')}</p>}
                    {!ids.length && <p className="ui-muted">请粘贴号码或扫码签到，保存后生效。</p>}
                  </>}
                </div>

                <details className="text-sm space-y-2">
                  <summary className="cursor-pointer">本奖项排除名单 · {excludedIds.length} 人</summary>
                  <NumberList people={employees} value={excluded} onChange={setExcluded} />
                </details>
                <p className="text-xs ui-muted">常规可抽 {eligibleEmployees(employees, {
                  ...formData, id: editingId ?? '', order: 0, participantIds: ids, excludedIds,
                  winners: prizes.find(p => p.id === editingId)?.winners ?? [],
                }).length} 人 · 排除优先于指定名单和返场</p>
                {/* 抽奖池选项 */}
                <div>
                  <label className={`flex items-center gap-3 cursor-pointer`}>
                    <input
                      type="checkbox"
                      checked={formData.includeWinners}
                      onChange={(e) => setFormData({ ...formData, includeWinners: e.target.checked })}
                      className="w-5 h-5 rounded"
                    />
                    <span className={'text-[var(--muted)]'}>
                      包含已中奖人员（返场抽奖）
                    </span>
                  </label>
                </div>
              </div>

              {/* 按钮 */}
              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => setShowForm(false)}
                  className={`
                    flex-1 py-3 rounded-xl font-semibold transition-all
                    ${isDark
                      ? 'bg-white/10 text-white hover:bg-white/20'
                      : 'bg-gray-100 text-gray-800 hover:bg-gray-200'
                    }
                  `}
                >
                  取消
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={!formData.name.trim() || ids?.length === 0 || !!unknown.length}
                  className={`
                    flex-1 py-3 rounded-xl font-semibold transition-all
                    ${!formData.name
                      ? 'bg-gray-500/50 cursor-not-allowed'
                      : getPrimaryButtonClass()
                    }
                  `}
                >
                  确定
                </button>
              </div>
              </>}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

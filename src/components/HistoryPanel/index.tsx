import { useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useEmployeeStore } from '../../stores/employeeStore'
import { usePrizeStore } from '../../stores/prizeStore'
import { useThemeStore } from '../../stores/themeStore'
import ExportWinners from '../ExportWinners'

interface HistoryPanelProps {
  isOpen: boolean
  onToggle: () => void
}

export default function HistoryPanel({ isOpen, onToggle }: HistoryPanelProps) {
  const { employees } = useEmployeeStore()
  const { prizes } = usePrizeStore()
  const { theme } = useThemeStore()
  
  const isDark = theme.type !== 'minimal-light'
  const count = prizes.reduce((n, p) => n + p.winners.length, 0)
  const groupedWinners = useMemo(() => {
    if (!isOpen) return []
    const byId = new Map(employees.map(e => [e.id, e]))
    return prizes.filter(p => p.winners.length).map(prize => ({
      prize, winners: prize.winners.flatMap(id => byId.get(id) ?? []),
    }))
  }, [isOpen, employees, prizes])

  return (
    <>
      {/* 切换按钮 */}
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={onToggle}
        className={`
          fixed right-4 top-1/2 -translate-y-1/2 z-40
          px-2 py-4 rounded-l-xl
          ${isDark ? 'bg-white/10 text-white' : 'bg-gray-100 text-gray-800'}
          ${isOpen ? '-translate-x-80' : ''}
          transition-transform duration-300
        `}
      >
        <span className="writing-vertical">
          {isOpen ? '▶' : '◀'} 中奖记录 ({count})
        </span>
      </motion.button>

      {/* 侧边栏 */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 20 }}
            className={`
              fixed right-0 top-0 bottom-0 w-80 z-30
              ${'bg-[var(--surface-solid)]'}
              backdrop-blur-md border-l
              ${'border-[var(--border)]'}
              flex flex-col
            `}
          >
            {/* 标题栏 */}
            <div className={`
              flex items-center justify-between px-4 py-4 border-b
              ${'border-[var(--border)]'}
            `}>
              <h3 className={`font-bold ${'text-[var(--text)]'}`}>
                中奖记录
              </h3>
              <ExportWinners />
              <button className="ui-btn" aria-label="关闭中奖记录" onClick={onToggle}>×</button>
            </div>

            {/* 列表 */}
            <div className="flex-1 overflow-auto p-4">
              {count === 0 ? (
                <div className={`text-center py-12 ${'text-[var(--subtle)]'}`}>
                  <div className="text-4xl mb-2">🎯</div>
                  <p>暂无中奖记录</p>
                </div>
              ) : (
                <div className="space-y-6">
                  {groupedWinners.map(({ prize, winners: prizeWinners }) => (
                    <div key={prize.id}>
                      <div className="flex items-center gap-2 mb-3">
                        {prize.prizeImage && (
                          <img
                            src={prize.prizeImage}
                            alt={prize.name}
                            className="w-6 h-6 object-contain"
                          />
                        )}
                        <h4 className={`font-semibold ${'text-[var(--text)]'}`}>
                          {prize.name}
                        </h4>
                        <span className={`text-xs ${'text-[var(--subtle)]'}`}>
                          ({prizeWinners.length}/{prize.count})
                        </span>
                      </div>
                      
                      <div className="space-y-2">
                        {prizeWinners.map((winner) => (
                          <motion.div
                            key={winner.id}
                            initial={{ opacity: 0, x: 20 }}
                            animate={{ opacity: 1, x: 0 }}
                            className={`
                              flex items-center gap-3 p-3 rounded-xl
                              ${'bg-[var(--surface)]'}
                            `}
                          >
                            {/* 头像 */}
                            <div className="w-10 h-10 rounded-full overflow-hidden bg-gray-300">
                              {winner.photoData ? (
                                <img
                                  src={winner.photoData}
                                  alt={winner.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className={`
                                  w-full h-full flex items-center justify-center
                                  text-white font-bold
                                  ${isDark ? 'bg-indigo-600' : 'bg-blue-500'}
                                `}>
                                  {winner.name.charAt(0)}
                                </div>
                              )}
                            </div>
                            
                            {/* 信息 */}
                            <div className="flex-1 min-w-0">
                              <p className={`font-medium truncate ${'text-[var(--text)]'}`}>
                                {winner.name}
                              </p>
                              <p className={`text-xs truncate ${'text-[var(--subtle)]'}`}>
                                {winner.id} · {winner.department}
                              </p>
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

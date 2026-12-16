import { useState } from 'react'
import { useEmployeeStore } from '../stores/employeeStore'
import { usePrizeStore } from '../stores/prizeStore'
import { exportWinnersToExcel, winnerRows } from '../utils/excelParser'

export default function ExportWinners({ label = '导出 Excel' }: { label?: string }) {
  const [busy, setBusy] = useState(false)
  const prizes = usePrizeStore(s => s.prizes)
  const employees = useEmployeeStore(s => s.employees)
  async function save() {
    setBusy(true)
    try {
      const buffer = exportWinnersToExcel(winnerRows(employees, prizes))
      const name = '中奖名单_' + new Date().toISOString().slice(0, 10) + '.xlsx'
      if (window.electronAPI?.exportExcel) {
        if (await window.electronAPI.exportExcel(buffer, name)) alert('导出成功！')
      } else {
        const link = document.createElement('a')
        link.href = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
        link.download = name
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      }
    } catch { alert('导出失败，请检查保存位置或关闭已打开的文件后重试') }
    finally { setBusy(false) }
  }
  return <button className="ui-btn" disabled={busy || !prizes.some(p => p.winners.length)} onClick={save}>{busy ? '导出中...' : label}</button>
}

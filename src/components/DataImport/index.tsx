import { usePeoplePage } from '../PeoplePager'
import { useState, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useEmployeeStore } from '../../stores/employeeStore'
import { usePrizeStore } from '../../stores/prizeStore'
import { useThemeStore } from '../../stores/themeStore'
import { parseExcelFile, getExcelHeaders, autoDetectFieldMapping, convertToEmployees } from '../../utils/excelParser'
import { FieldMapping, DEFAULT_FIELD_MAPPING, Employee } from '../../types'
import { assignMissingIds } from '../../utils/participants'
import * as XLSX from 'xlsx'
import ImageCropper from '../ImageCropper'
import { matchedFiles, thumbnail } from '../../utils/photoImport'
import RosterRules from '../RosterRules'

interface ImportStats {
  total: number
  withPhoto: number
  withoutPhoto: number
  updated?: number
  added?: number
  isMerge?: boolean
}

export default function DataImport() {
  const { employees, setEmployees, addEmployee, updateEmployee, clearAll } = useEmployeeStore()
  const page = usePeoplePage(employees)
  const prizes = usePrizeStore(s => s.prizes)
  const { theme } = useThemeStore()
  
  const [excelFile, setExcelFile] = useState<string | null>(null)
  const [loadedCount, setLoadedCount] = useState<number | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [fieldMapping, setFieldMapping] = useState<FieldMapping>(DEFAULT_FIELD_MAPPING)
  const [excelData, setExcelData] = useState<any[]>([])
  const [photos, setPhotos] = useState<Map<string, string>>(new Map())
  const [isLoading, setIsLoading] = useState(false)
  const [importStats, setImportStats] = useState<ImportStats | null>(null)
  
  // 员工管理相关状态
  const [showEmployeeForm, setShowEmployeeForm] = useState(false)
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null)
  const [employeeForm, setEmployeeForm] = useState({ id: '', name: '', department: '', photoFile: '', photoData: '', points: 0, weight: 1 })
  
  // 图片裁剪相关状态
  const [showCropper, setShowCropper] = useState(false)
  const [cropperImage, setCropperImage] = useState('')

  const isDark = theme.type !== 'minimal-light'
  const isChineseRed = theme.type === 'chinese-red'

  // 获取主题按钮样式
  const getPrimaryButtonClass = () => 'ui-btn-primary'

  // 下载 Excel 模板
  const handleDownloadTemplate = useCallback(() => {
    const templateData = [
      { '工号': 'EMP001', '姓名': '张三', '部门': '技术部', '照片文件名': 'zhangsan.jpg' },
      { '工号': 'EMP002', '姓名': '李四', '部门': '市场部', '照片文件名': 'lisi.jpg' },
      { '工号': 'EMP003', '姓名': '王五', '部门': '人事部', '照片文件名': 'wangwu.jpg' },
    ]
    
    const worksheet = XLSX.utils.json_to_sheet(templateData.map((row, i) => ({ ...row, '分组': i ? 'B组' : 'A组、嘉宾', '全局排除': '否' })))
    worksheet['!cols'] = [{ wch: 12 }, { wch: 10 }, { wch: 15 }, { wch: 20 }]
    
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, '员工名单')
    
    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const url = URL.createObjectURL(blob)
    
    const a = document.createElement('a')
    a.href = url
    a.download = '员工名单模板.xlsx'
    a.click()
    URL.revokeObjectURL(url)
  }, [])

  // 导出当前数据库
  const handleExportData = useCallback(() => {
    if (employees.length === 0) {
      alert('暂无数据可导出')
      return
    }

    const exportData = employees.map(emp => ({
      '工号': emp.id,
      '姓名': emp.name,
      '部门': emp.department,
      '分组': emp.groups?.join('、') ?? '',
      '全局排除': emp.excluded ? '是' : '否',
      '照片文件名': emp.photoFile || '',
      '权重': emp.weight ?? 1,
      '积分': typeof emp.points === 'number' ? emp.points : 0,
      '是否中奖': emp.isWinner ? '是' : '否',
      '中奖奖项': emp.prizeId ? (prizes.find(p => p.id === emp.prizeId)?.name ?? emp.prizeId) : '',
    }))
    
    const worksheet = XLSX.utils.json_to_sheet(exportData)
    worksheet['!cols'] = [{ wch: 12 }, { wch: 10 }, { wch: 15 }, { wch: 20 }, { wch: 10 }, { wch: 20 }]
    
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, '员工名单')
    
    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const url = URL.createObjectURL(blob)
    
    const a = document.createElement('a')
    a.href = url
    a.download = `员工名单_${new Date().toISOString().slice(0,10)}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
  }, [employees, prizes])

  // 选择 Excel 文件
  const handleSelectExcel = useCallback(async () => {
    try {
      const result = await window.electronAPI.selectExcel()
      if (result) {
        setExcelFile(result.name)
        if (excelData.length) { setPhotos(new Map()); setLoadedCount(null) }
        const data = parseExcelFile(result.buffer)
        const hdrs = data.length ? Object.keys(data[0]) : getExcelHeaders(result.buffer)
        setHeaders(hdrs)
        setExcelData(data)
        
        const autoMapping = autoDetectFieldMapping(hdrs)
        setFieldMapping(autoMapping)
      }
    } catch (error) {
      console.error('Failed to select Excel:', error)
    }
  }, [excelData.length])

  const [progress, setProgress] = useState('')
  const [failed, setFailed] = useState<string[]>([])
  const handleSelectPhotos = async () => {
    if (isLoading) return
    try {
      setIsLoading(true)
      setProgress('')
      const people = assignMissingIds(convertToEmployees(excelData, fieldMapping), employees)
      const names = await window.electronAPI.selectPhotosFolder()
      if (!names) return
      const files = matchedFiles(names, people)
      const next = new Map<string, string>()
      const errors: string[] = []
      for (const [i, file] of files.entries()) {
        setProgress((i + 1) + ' / ' + files.length)
        try {
          const data = await thumbnail(await window.electronAPI.readPhoto(file))
          next.set(file.toLowerCase(), data)
          next.set(file.replace(/\.[^.]+$/, '').toLowerCase(), data)
        } catch {
          errors.push(file)
        }
      }
      setFailed(errors)
      setPhotos(next)
      setLoadedCount(files.length - errors.length)
    } catch (error) {
      alert('无法载入照片，请核对名单和目录。' + String(error))
    } finally {
      setIsLoading(false)
    }
  }

  // 处理导入数据（通用函数）
  const processImportData = useCallback(() => {
    let employeeList: Employee[]
    try { employeeList = assignMissingIds(convertToEmployees(excelData, fieldMapping), employees) }
    catch (error) { alert(String(error)); return null }
    
    let withPhoto = 0
    let withoutPhoto = 0
    
    const employeesWithPhotos = employeeList.map((emp) => {
      const photoKey = emp.photoFile?.toLowerCase() || ''
      const idKey = emp.id?.toLowerCase() || ''
      const nameKey = emp.name?.toLowerCase() || ''
      
      let photoData = photos.get(photoKey) || 
                     photos.get(photoKey.replace(/\.[^/.]+$/, '')) ||
                     photos.get(idKey) ||
                     photos.get(nameKey)
      
      if (photoData) withPhoto++
      else withoutPhoto++
      
      return { ...emp, photoData }
    })

    return { employeesWithPhotos, withPhoto, withoutPhoto }
  }, [excelData, fieldMapping, photos, employees])

  // 覆盖导入
  const handleImportReplace = useCallback(() => {
    if (excelData.length === 0) return

    if (employees.some(e => e.isWinner)) return alert('已有中奖记录，请使用增量导入或先清除记录')
    if (employees.length > 0) {
      if (!confirm(`⚠️ 警告：当前已有 ${employees.length} 条员工数据！\n\n覆盖导入将删除所有现有数据，确定要继续吗？`)) {
        return
      }
    }

    const processed = processImportData()
    if (!processed) return
    const { employeesWithPhotos, withPhoto, withoutPhoto } = processed
    if (!setEmployees(employeesWithPhotos)) return
    setImportStats({ total: employeesWithPhotos.length, withPhoto, withoutPhoto })
    setExcelFile(null)
    setExcelData([])
    setPhotos(new Map())
    setLoadedCount(null)
    setHeaders([])
  }, [excelData, employees, processImportData, setEmployees])

  // 增量导入（合并）
  const handleImportMerge = useCallback(() => {
    if (excelData.length === 0) return

    const processed = processImportData()
    if (!processed) return
    const { employeesWithPhotos, withPhoto, withoutPhoto } = processed
    
    // 合并逻辑：相同工号的更新，不同的新增
    const existingMap = new Map(employees.map(e => [e.id, e]))
    let updated = 0
    let added = 0

    employeesWithPhotos.forEach((newEmp) => {
      const existing = existingMap.get(newEmp.id)
      if (existing) {
        // 更新现有员工（保留中奖状态和照片，合并积分）
        existingMap.set(newEmp.id, {
          ...existing,
          name: newEmp.name,
          department: newEmp.department,
          groups: newEmp.groups ?? existing.groups,
          excluded: newEmp.excluded ?? existing.excluded,
          photoFile: newEmp.photoFile,
          photoData: newEmp.photoData || existing.photoData,
          weight: newEmp.weight ?? 1,
          points: (() => {
            const incoming = (newEmp as Employee).points
            return (typeof incoming === 'number' && incoming > 0) ? incoming : (existing.points ?? incoming ?? 0)
          })(),
        })
        updated++
      } else {
        existingMap.set(newEmp.id, newEmp)
        added++
      }
    })

    const mergedList = Array.from(existingMap.values())
    if (!setEmployees(mergedList)) return
    setImportStats({ 
      total: employeesWithPhotos.length, 
      withPhoto, 
      withoutPhoto,
      // @ts-ignore - 扩展属性
      updated,
      added,
      isMerge: true,
    })
    setExcelFile(null)
    setExcelData([])
    setPhotos(new Map())
    setLoadedCount(null)
    setHeaders([])
  }, [excelData, employees, processImportData, setEmployees])

  // 打开添加员工表单
  const handleAddEmployee = useCallback(() => {
    setEditingEmployee(null)
    setEmployeeForm({ id: '', name: '', department: '', photoFile: '', photoData: '', points: 0, weight: 1 })
    setShowEmployeeForm(true)
  }, [])

  // 打开编辑员工表单
  const handleEditEmployee = useCallback((emp: Employee) => {
    setEditingEmployee(emp)
    setEmployeeForm({
      id: emp.id,
      name: emp.name,
      department: emp.department,
      photoFile: emp.photoFile,
      photoData: emp.photoData || '',
      weight: emp.weight ?? 1,
      points: typeof emp.points === 'number' ? emp.points : 0,
    })
    setShowEmployeeForm(true)
  }, [])

  // 删除员工
  const handleDeleteEmployee = useCallback((id: string) => {
    if (confirm('确定要删除这个员工吗？')) {
      const newList = employees.filter(e => e.id !== id)
      setEmployees(newList)
    }
  }, [employees, setEmployees])

  // 提交员工表单
  const handleSubmitEmployee = useCallback(async () => {
    if (!employeeForm.id.trim() && !employeeForm.name.trim()) {
      alert('姓名或工号 / 号码至少填写一项')
      return
    }

    // 检查工号是否重复
    if (employees.some(e => e.id === employeeForm.id.trim() && e.id !== editingEmployee?.id)) {
      alert('工号已存在')
      return
    }

    const newEmployee: Employee = {
      id: editingEmployee?.id || employeeForm.id.trim() || assignMissingIds([{ ...employeeForm, isWinner: false }], employees)[0].id,
      name: employeeForm.name,
      department: employeeForm.department,
      photoFile: employeeForm.photoFile,
      isWinner: editingEmployee?.isWinner || false,
      prizeId: editingEmployee?.prizeId,
      photoData: employeeForm.photoData || editingEmployee?.photoData,
      points: Math.max(0, Number(employeeForm.points) || 0),
      weight: Math.max(1, Math.min(100, Number(employeeForm.weight) || 1)),
      winTime: editingEmployee?.winTime,
    }

    if (editingEmployee) {
      updateEmployee(editingEmployee.id, newEmployee)
    } else {
      addEmployee(newEmployee)
    }

    setShowEmployeeForm(false)
  }, [employeeForm, editingEmployee, employees, addEmployee, updateEmployee])

  // 为员工选择照片（打开裁剪器）
  const handleSelectEmployeePhoto = useCallback(async () => {
    const result = await window.electronAPI.selectImage()
    if (result) {
      setCropperImage(result.data)
      setShowCropper(true)
    }
  }, [])

  // 裁剪完成后的处理
  const handleCropConfirm = useCallback((croppedImage: string) => {
    setEmployeeForm((prev) => ({ ...prev, photoData: croppedImage }))
    setShowCropper(false)
    setCropperImage('')
  }, [])

  // 清除数据
  const handleClear = useCallback(() => {
    if (confirm('确定要清除所有员工数据吗？')) {
      clearAll()
      setExcelFile(null)
      setLoadedCount(null)
      setHeaders([])
      setExcelData([])
      setPhotos(new Map())
      setImportStats(null)
    }
  }, [clearAll])

  return (
    <div className="space-y-6">
      {/* Excel 导入区 */}
      <div className={`rounded-xl p-6 relative z-10 ${
        'ui-card'
      }`}>
        <div className="flex items-center justify-between mb-4">
          <h3 className={`text-lg font-semibold ${'text-[var(--text)]'}`}>
            第一步：选择 Excel 名单
          </h3>
          <button
            onClick={handleDownloadTemplate}
            className={`
              px-4 py-2 rounded-lg text-sm font-medium transition-all
              ${isChineseRed 
                ? 'bg-yellow-500/20 text-yellow-400 hover:bg-yellow-500/30' 
                : isDark 
                  ? 'bg-indigo-500/20 text-indigo-400 hover:bg-indigo-500/30'
                  : 'bg-blue-100 text-blue-600 hover:bg-blue-200'
              }
            `}
          >
            📥 下载模板
          </button>
        </div>
        
        <div 
          onClick={isLoading ? undefined : handleSelectExcel}
          className={`
            border-2 border-dashed rounded-xl p-8 text-center cursor-pointer
            transition-all duration-300 hover:scale-[1.02]
            ${isChineseRed 
              ? 'border-yellow-500/30 hover:border-yellow-500 hover:bg-yellow-500/10'
              : isDark 
                ? 'border-white/20 hover:border-indigo-500 hover:bg-indigo-500/10' 
                : 'border-gray-300 hover:border-blue-500 hover:bg-blue-50'
            }
          `}
        >
          {excelFile ? (
            <div className="space-y-2">
              <div className="text-4xl">📊</div>
              <p className={`font-medium ${'text-[var(--text)]'}`}>{excelFile}</p>
              <p className={`text-sm ${'text-[var(--muted)]'}`}>
                共 {excelData.length} 条数据，点击重新选择
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-4xl">📁</div>
              <p className={'text-[var(--muted)]'}>
                点击选择 Excel 文件（.xlsx / .xls）
              </p>
            </div>
          )}
        </div>

        {/* 字段映射 */}
        <AnimatePresence>
          {headers.length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="mt-4 grid grid-cols-2 gap-4"
            >
              {Object.entries(DEFAULT_FIELD_MAPPING).map(([key, label]) => (
                <div key={key}>
                  <label className={`block text-sm mb-1 ${'text-[var(--muted)]'}`}>{label}</label>
                  <select
                    value={fieldMapping[key as keyof FieldMapping]}
                    disabled={isLoading}
                    onChange={(e) => { setFieldMapping({ ...fieldMapping, [key]: e.target.value }); setLoadedCount(null); setPhotos(new Map()) }}
                    className={`
                      w-full px-3 py-2 rounded-lg outline-none transition-colors
                      ${isChineseRed
                        ? 'bg-red-900/50 text-white border border-yellow-500/30 focus:border-yellow-500'
                        : isDark 
                          ? 'bg-white/10 text-white border border-white/10 focus:border-indigo-500' 
                          : 'bg-white text-gray-800 border border-gray-200 focus:border-blue-500'
                      }
                    `}
                  >
                    <option value="">-- 请选择 --</option>
                    {headers.map((h) => (<option key={h} value={h}>{h}</option>))}
                  </select>
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 照片导入区 */}
      <div className={`rounded-xl p-6 relative z-10 ${
        'ui-card'
      }`}>
        <h3 className={`text-lg font-semibold mb-2 ${'text-[var(--text)]'}`}>
          第二步：选择照片文件夹
        </h3>
        <p className={`text-sm mb-4 ${'text-[var(--muted)]'}`}>
          将员工照片放在一个文件夹中，照片文件名需与 Excel 中的「照片文件名」列一致
        </p>
        
        <div 
          onClick={handleSelectPhotos}
          className={`
            border-2 border-dashed rounded-xl p-6 text-center cursor-pointer
            transition-all duration-300 hover:scale-[1.02]
            ${isChineseRed 
              ? 'border-yellow-500/30 hover:border-yellow-500 hover:bg-yellow-500/10'
              : isDark 
                ? 'border-white/20 hover:border-indigo-500 hover:bg-indigo-500/10' 
                : 'border-gray-300 hover:border-blue-500 hover:bg-blue-50'
            }
          `}
        >
          {isLoading ? (
            <div className="space-y-2">
              <div className="animate-spin text-4xl">⏳</div>
              <p className={'text-[var(--muted)]'}>正在读取照片 {progress}</p>
            </div>
          ) : loadedCount !== null ? (
            <div className="space-y-2">
              <div className="text-4xl">✅</div>
              <p className={`font-medium ${'text-[var(--text)]'}`}>
                已加载 {loadedCount} 张照片
              </p>
              <p className={`text-xs ${'text-[var(--muted)]'}`}>
                {!!failed.length && <span className="block text-orange-500">跳过 {failed.length} 张损坏或无法读取的照片 · {failed.slice(0, 3).join('、')}</span>}
                点击重新选择文件夹
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-4xl">📁</div>
              <p className={'text-[var(--muted)]'}>点击选择照片所在文件夹</p>
              <p className={`text-xs ${'text-[var(--subtle)]'}`}>
                支持 jpg/png/gif/webp 格式 · 可选步骤
              </p>
            </div>
          )}
        </div>

        {/* 匹配说明 */}
        <div className={`mt-3 p-3 rounded-lg text-xs ${isDark ? 'bg-white/5' : 'bg-gray-200/50'}`}>
          <p className={'text-[var(--muted)]'}>
            💡 <strong>照片匹配规则：</strong>按以下顺序尝试匹配：
          </p>
          <p className={`mt-1 ${'text-[var(--subtle)]'}`}>
            1. Excel中的「照片文件名」→ 2. 工号 → 3. 姓名
          </p>
        </div>
      </div>

      {/* 导入按钮 */}
      {excelData.length > 0 && (
        <div className={`rounded-xl p-4 ${'bg-[var(--surface-2)]'}`}>
          <p className={`text-sm mb-3 ${'text-[var(--muted)]'}`}>
            第三步：选择导入方式（共 {excelData.length} 条数据）
          </p>
          <div className="flex gap-3">
            <button
              disabled={isLoading}
              onClick={handleImportMerge}
              className={`
                flex-1 py-3 px-4 rounded-xl font-semibold transition-all
                ${isChineseRed
                  ? 'bg-green-600 hover:bg-green-500 text-white'
                  : isDark 
                    ? 'bg-green-600 hover:bg-green-500 text-white' 
                    : 'bg-green-500 hover:bg-green-600 text-white'
                }
              `}
            >
              ➕ 增量导入
              <span className="block text-xs font-normal opacity-80">合并新数据，保留现有</span>
            </button>
            <button
              disabled={isLoading}
              onClick={handleImportReplace}
              className={`
                flex-1 py-3 px-4 rounded-xl font-semibold transition-all
                ${isDark
                  ? 'bg-orange-600 hover:bg-orange-500 text-white'
                  : 'bg-orange-500 hover:bg-orange-600 text-white'
                }
              `}
            >
              🔄 覆盖导入
              <span className="block text-xs font-normal opacity-80">清空后重新导入</span>
            </button>
          </div>
        </div>
      )}

      {/* 导入统计 */}
      <AnimatePresence>
        {importStats && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`rounded-xl p-6 ${isDark ? 'bg-green-500/20' : 'bg-green-100'}`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="text-4xl">✅</div>
                <div>
                  <p className={`font-semibold ${isDark ? 'text-green-400' : 'text-green-700'}`}>
                    {importStats.isMerge ? '增量导入成功！' : '导入成功！'}
                  </p>
                  <p className={`text-sm ${isDark ? 'text-green-300' : 'text-green-600'}`}>
                    {importStats.isMerge ? (
                      <>新增 {importStats.added} 人，更新 {importStats.updated} 人</>
                    ) : (
                      <>共 {importStats.total} 人</>
                    )}
                    {' · '}{importStats.withPhoto} 人有照片，{importStats.withoutPhoto} 人无照片
                  </p>
                </div>
              </div>
              <button
                onClick={() => setImportStats(null)}
                className={`text-xl hover:opacity-70 ${isDark ? 'text-green-400' : 'text-green-600'}`}
              >
                ✕
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 当前数据管理 */}
      <div className={`rounded-xl p-6 relative z-10 ${
        'ui-card'
      }`}>
        <div className="flex items-center justify-between mb-4">
          <h3 className={`text-lg font-semibold ${'text-[var(--text)]'}`}>
            员工数据管理
          </h3>
          <div className="flex gap-2 flex-wrap justify-end">
            <button
              onClick={handleAddEmployee}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${getPrimaryButtonClass()}`}
            >
              + 添加
            </button>
            {employees.length > 0 && (
              <>
                <button
                  onClick={handleExportData}
                  className={`
                    px-4 py-2 rounded-lg text-sm font-medium transition-all
                    ${isChineseRed 
                      ? 'bg-yellow-500/20 text-yellow-400 hover:bg-yellow-500/30' 
                      : isDark 
                        ? 'bg-indigo-500/20 text-indigo-400 hover:bg-indigo-500/30'
                        : 'bg-blue-100 text-blue-600 hover:bg-blue-200'
                    }
                  `}
                >
                  📤 导出
                </button>
                <button
                  onClick={handleClear}
                  className={`
                    px-4 py-2 rounded-lg text-sm font-medium transition-all
                    ${isDark ? 'bg-red-600/20 text-red-400 hover:bg-red-600/30' : 'bg-red-100 text-red-600 hover:bg-red-200'}
                  `}
                >
                  🗑️ 清空
                </button>
              </>
            )}
          </div>
        </div>
        
        {!!employees.length && <RosterRules />}
        {page.controls}
        {employees.length === 0 ? (
          <div className={`text-center py-12 ${'text-[var(--subtle)]'}`}>
            <div className="text-4xl mb-2">👥</div>
            <p>暂无员工数据</p>
            <p className="text-sm mt-1">可通过 Excel 导入或手动添加</p>
          </div>
        ) : (
          <div className="max-h-80 overflow-auto rounded-lg">
            <table className="w-full text-sm">
              <thead className={`sticky top-0 ${'bg-[var(--surface-solid)]'}`}>
                <tr>
                  <th className="px-3 py-2 text-left">照片</th>
                  <th className="px-3 py-2 text-left">工号</th>
                  <th className="px-3 py-2 text-left">姓名</th>
                  <th className="px-3 py-2 text-left">部门</th>
                  <th className="px-3 py-2 text-center">积分</th>
                  <th className="px-3 py-2 text-center">状态</th>
                  <th className="px-3 py-2 text-center">操作</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map((emp) => (
                  <tr 
                    key={emp.id} 
                    className={`border-t ${isChineseRed ? 'border-yellow-500/20' : 'border-[var(--border)]'}`}
                  >
                    <td className="px-3 py-2">
                      {emp.photoData ? (
                        <img src={emp.photoData} alt="" className="w-8 h-8 rounded-full object-cover" />
                      ) : (
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold
                          ${isChineseRed ? 'bg-yellow-600' : isDark ? 'bg-indigo-600' : 'bg-blue-500'}`}>
                          {emp.name.charAt(0)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">{emp.id}</td>
                    <td className="px-3 py-2">{emp.name}</td>
                    <td className="px-3 py-2">{emp.department}<small className="block ui-muted">{emp.groups?.join('、')}</small></td>
                    <td className="px-3 py-2 text-center">{typeof emp.points === 'number' ? emp.points : 0}</td>
                    <td className="px-3 py-2 text-center">
                      {emp.excluded && <span className="mr-2">已排除</span>}
                      {emp.isWinner ? (
                        <span className="text-yellow-500">🏆</span>
                      ) : (
                        <span className="text-green-500">●</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <button onClick={() => handleEditEmployee(emp)} className="px-2 hover:opacity-70">✏️</button>
                      <button onClick={() => handleDeleteEmployee(emp.id)} className="px-2 hover:opacity-70">🗑️</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        
        <p className={`text-sm mt-4 ${'text-[var(--subtle)]'}`}>
          共 {employees.length} 人 · {employees.filter(e => e.isWinner).length} 人已中奖 · {employees.filter(e => !e.isWinner).length} 人可参与抽奖
        </p>
      </div>

      {/* 员工编辑弹窗 */}
      <AnimatePresence>
        {showEmployeeForm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
            onClick={() => setShowEmployeeForm(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className={`w-full max-w-md p-6 rounded-2xl mx-4 max-h-[90vh] overflow-auto ${'ui-menu'}`}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className={`text-xl font-bold mb-6 ${'text-[var(--text)]'}`}>
                {editingEmployee ? '编辑员工' : '添加员工'}
              </h3>

              <div className="space-y-4">
                <div>
                  <label className={`block text-sm mb-1 ${'text-[var(--muted)]'}`}>工号 / 号码（可留空）</label>
                  <input
                    type="text"
                    value={employeeForm.id}
                    onChange={(e) => setEmployeeForm({ ...employeeForm, id: e.target.value })}
                    disabled={!!editingEmployee}
                    className={`
                      w-full px-4 py-3 rounded-xl outline-none transition-colors
                      ${editingEmployee ? 'opacity-50 cursor-not-allowed' : ''}
                      ${isChineseRed
                        ? 'bg-red-800/50 text-white border border-yellow-500/30 focus:border-yellow-500'
                        : isDark
                          ? 'bg-white/10 text-white border border-white/10 focus:border-indigo-500'
                          : 'bg-gray-100 text-gray-800 border border-gray-200 focus:border-blue-500'
                      }
                    `}
                  />
                </div>
                
                <div>
                  <label className={`block text-sm mb-1 ${'text-[var(--muted)]'}`}>姓名（号码抽奖可留空）</label>
                  <input
                    type="text"
                    value={employeeForm.name}
                    onChange={(e) => setEmployeeForm({ ...employeeForm, name: e.target.value })}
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
                
                <div>
                  <label className={`block text-sm mb-1 ${'text-[var(--muted)]'}`}>部门</label>
                  <input
                    type="text"
                    value={employeeForm.department}
                    onChange={(e) => setEmployeeForm({ ...employeeForm, department: e.target.value })}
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

                <div>
                  <label className={`block text-sm mb-1 ${'text-[var(--muted)]'}`}>优先级系数（1–100，默认 1）</label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={employeeForm.weight}
                    onChange={e => setEmployeeForm({ ...employeeForm, weight: Number(e.target.value) })}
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
                <div>
                  <label className={`block text-sm mb-1 ${'text-[var(--muted)]'}`}>积分（终极大奖权重）</label>
                  <input
                    type="number"
                    min={0}
                    value={employeeForm.points}
                    onChange={(e) => setEmployeeForm({ ...employeeForm, points: Math.max(0, parseInt(e.target.value, 10) || 0) })}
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
                  <p className={`text-xs mt-1 ${'text-[var(--subtle)]'}`}>积分越高，抽中终极大奖的概率越大</p>
                </div>

                <div>
                  <label className={`block text-sm mb-1 ${'text-[var(--muted)]'}`}>照片（可选）</label>
                  <div 
                    onClick={handleSelectEmployeePhoto}
                    className={`
                      flex items-center gap-4 p-4 rounded-xl cursor-pointer border-2 border-dashed transition-all
                      ${isChineseRed
                        ? 'border-yellow-500/30 hover:border-yellow-500 hover:bg-yellow-500/10'
                        : isDark
                          ? 'border-white/20 hover:border-indigo-500 hover:bg-indigo-500/10'
                          : 'border-gray-200 hover:border-blue-500 hover:bg-blue-50'
                      }
                    `}
                  >
                    {employeeForm.photoData ? (
                      <img src={employeeForm.photoData} alt="" className="w-16 h-16 rounded-full object-cover border-2 border-white/20" />
                    ) : (
                      <div className={`w-16 h-16 rounded-full flex items-center justify-center text-2xl
                        ${isChineseRed ? 'bg-yellow-500/20' : isDark ? 'bg-white/10' : 'bg-gray-100'}`}>
                        📷
                      </div>
                    )}
                    <div>
                      <p className={`font-medium ${'text-[var(--text)]'}`}>
                        {employeeForm.photoData ? '点击更换照片' : '点击上传照片'}
                      </p>
                      <p className={`text-xs ${'text-[var(--subtle)]'}`}>
                        支持裁剪调整，自动压缩
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => setShowEmployeeForm(false)}
                  className={`
                    flex-1 py-3 rounded-xl font-semibold transition-all
                    ${isDark ? 'bg-white/10 text-white hover:bg-white/20' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}
                  `}
                >
                  取消
                </button>
                <button
                  onClick={handleSubmitEmployee}
                  className={`flex-1 py-3 rounded-xl font-semibold transition-all ${getPrimaryButtonClass()}`}
                >
                  确定
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 图片裁剪器 */}
      <ImageCropper
        isOpen={showCropper}
        imageData={cropperImage}
        onConfirm={handleCropConfirm}
        onCancel={() => {
          setShowCropper(false)
          setCropperImage('')
        }}
        isDark={isDark}
        isChineseRed={isChineseRed}
      />
    </div>
  )
}

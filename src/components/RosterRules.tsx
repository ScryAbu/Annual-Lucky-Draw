import { useMemo, useState } from 'react'
import { Employee } from '../types'
import { useEmployeeStore } from '../stores/employeeStore'
import { splitList } from '../utils/participants'

export function NumberList({ people, value, onChange }: {
  people: Employee[]; value: string; onChange: (s: string) => void
}) {
  const [search, setSearch] = useState('')
  const selected = new Set(splitList(value))
  const q = search.trim().toLowerCase()
  const matches = q ? people.filter(e => [e.name, e.id].some(v => v.toLowerCase().includes(q))).slice(0, 12) : []
  return <div className="space-y-2">
    <input className="ui-input w-full" placeholder="搜索姓名或号码，勾选添加" value={search} onChange={e => setSearch(e.target.value)} />
    {q && <div className="max-h-28 overflow-auto">
      {matches.length === 0 && '没有匹配人员'}
      {matches.map(p => <label key={p.id} className="block cursor-pointer">
        <input type="checkbox" checked={selected.has(p.id)} onChange={e => {
          if (e.target.checked) selected.add(p.id)
          else selected.delete(p.id)
          onChange([...selected].join('\n'))
        }} /> {p.id} · {p.name} {p.department}
      </label>)}
    </div>}
    <textarea className="ui-input w-full" rows={3} value={value} placeholder="粘贴工号或号码，每行一个或逗号分隔" onChange={e => onChange(e.target.value)} />
    <span className="ui-muted">已填 {selected.size} 人</span>
  </div>
}

export default function RosterRules() {
  const { employees, setEmployees } = useEmployeeStore()
  const groups = useMemo(() => [...new Set(employees.flatMap(p => p.groups ?? []))], [employees])
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [mode, setMode] = useState('new')
  function select(key: string) {
    setMode(key)
    const group = key.startsWith('g:') ? key.slice(2) : ''
    setName(group)
    setValue(employees.filter(e => key === 'all' ? e.excluded : key !== 'new' && e.groups?.includes(group)).map(e => e.id).join('\n'))
  }
  function save() {
    const group = name.trim()
    const exclude = mode === 'all'
    if (!exclude && (!group || splitList(group)[0] !== group)) return alert('请填写一个分组名称，不能包含分隔符')
    if (mode === 'new' && groups.includes(group)) return alert('分组已存在，请从列表选择')
    const ids = new Set(splitList(value))
    const known = new Set(employees.map(e => e.id))
    const invalid = [...ids].filter(id => !known.has(id))
    if (invalid.length) return alert('未匹配号码 ' + invalid.slice(0, 5).join('、'))
    if (!ids.size && mode === 'new') return alert('请添加组员')
    if (!ids.size && !confirm(exclude ? '清空全局排除名单？' : '删除此分组？已保存的奖项名单保持不变。')) return
    if (setEmployees(employees.map(e => {
      if (exclude) return { ...e, excluded: ids.has(e.id) }
      const next = new Set(e.groups)
      if (ids.has(e.id)) next.add(group)
      else next.delete(group)
      return { ...e, groups: [...next] }
    }))) select('new')
  }
  return <details className="mb-4 text-sm">
    <summary className="cursor-pointer font-semibold">分组与全局排除 · {groups.length} 组 · 已排除 {employees.filter(p => p.excluded).length} 人</summary>
    <div className="mt-3 space-y-3">
      <select className="ui-input w-full" aria-label="管理名单" value={mode} onChange={e => select(e.target.value)}>
        <option value="new">新建分组</option><option value="all">全局排除名单</option>
        {groups.map(g => <option key={g} value={'g:' + g}>{g}</option>)}
      </select>
      {mode === 'new' && <input className="ui-input w-full" placeholder="分组名称" value={name} onChange={e => setName(e.target.value)} />}
      <p className="ui-muted">{mode === 'all' ? '排除后所有奖项均不能抽中，已有记录不变。' : '每人可加入多组。修改分组后，已保存的奖项名单不会自动更新。'}</p>
      <NumberList key={mode} people={employees} value={value} onChange={setValue} />
      <button className="ui-btn ui-btn-primary ml-3" onClick={save}>{mode === 'all' ? '保存全局排除' : '保存分组'}</button>
    </div>
  </details>
}

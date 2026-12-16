import { useMemo, useState } from 'react'
import { Employee } from '../types'

export function usePeoplePage(people: Employee[]) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? people.filter(e => [e.id, e.name, e.department].some(v => v.toLowerCase().includes(q))) : people
  }, [people, query])
  const pages = Math.max(1, Math.ceil(matches.length / 50))
  const page = Math.min(index, pages - 1)
  const controls = people.length > 50 || query ? (
    <div className="flex gap-3 items-center justify-center text-sm mb-3 tabular">
      <input placeholder="搜索工号、姓名或部门" className="px-3 py-2 rounded-xl bg-black/10 border border-current" value={query}
        onChange={e => { setQuery(e.target.value); setIndex(0) }} />
      <span>{matches.length} 人</span>
      <button className="disabled:opacity-40" disabled={!page} onClick={() => setIndex(page - 1)}>上一页</button>
      <span>{page + 1} / {pages}</span>
      <button className="disabled:opacity-40" disabled={page + 1 >= pages} onClick={() => setIndex(page + 1)}>下一页</button>
    </div>
  ) : null
  return { controls, rows: matches.slice(page * 50, page * 50 + 50) }
}

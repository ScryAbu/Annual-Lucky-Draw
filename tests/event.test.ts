import { expect, it } from 'vitest'
import { checkinSession } from '../electron/checkin'
import { db } from '../src/db/database'
import { clearWinnerRecords, commitWinners } from '../src/utils/commitWinners'
import { drawEmployees, eligibleEmployees, sceneWindow } from '../src/utils/draw'
import { exportWinnersToExcel, parseExcelFile, winnerRows, convertToEmployees } from '../src/utils/excelParser'
import { DEFAULT_FIELD_MAPPING } from '../src/types'
import * as XLSX from 'xlsx'
import { people, prize } from './fixtures'

it('200 人指定 30 人抽 3 人，范围外整批拒绝，返场按奖项导出', async () => {
  const pool = people(200)
  const p = { ...prize, participantIds: pool.slice(-30).map(e => e.id), count: 3 }
  const second = { ...prize, id: 'q', name: '返场奖', includeWinners: true }
  await db.employees.bulkPut(pool)
  await db.prizes.bulkPut([p, second])
  const allowed = eligibleEmployees(pool, p)
  expect(allowed).toEqual(pool.slice(-30))
  expect(eligibleEmployees(pool, { ...p, participantIds: [] })).toEqual([])
  await expect(commitWinners(p.id, [pool[0], allowed[0]])).rejects.toThrow('参与资格')
  expect((await db.employees.get(allowed[0].id))?.isWinner).toBe(false)
  const drawn = drawEmployees(allowed, 3, true)
  await commitWinners(p.id, drawn)
  await commitWinners(second.id, [drawn[0]])
  const rows = winnerRows(await db.employees.toArray(), await db.prizes.toArray())
  expect(rows).toHaveLength(4)
  expect(rows.every(row => row.winTime)).toBe(true)
  const data = parseExcelFile(exportWinnersToExcel(rows))
  expect(data.map(r => r['工号'])).toEqual([...drawn.map(e => e.id), drawn[0].id])
  expect(data[3]['奖项']).toBe('返场奖')
  await clearWinnerRecords()
  expect(await db.prizes.get(p.id)).toMatchObject({ participantIds: p.participantIds, winners: [], winTimes: [] })
  expect((await db.employees.toArray()).some(e => e.isWinner)).toBe(false)
})

it('400 人跨页最多换 6 张，末位和画面外中奖者同时出现', () => {
  const pool = people(400)
  const seen = new Set()
  let prev = sceneWindow(pool, 0, [])
  for (let i = 0; i < 420; i += 6) {
    const cards = sceneWindow(pool, i, [])
    expect(new Set(cards).size).toBe(180)
    expect(cards.filter((e, j) => e !== prev[j]).length).toBeLessThanOrEqual(6)
    cards.forEach(e => seen.add(e))
    prev = cards
  }
  expect(seen.size).toBe(400)
  const winners = [pool[179], pool[399]]
  expect(sceneWindow(pool, 0, winners)).toEqual(expect.arrayContaining(winners))
})

it('万人 Excel 导入后从完整名单抽取，末位可中，场景只渲染 180 张', () => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(people(10000).map(e => ({ 工号: e.id, 姓名: e.name }))), '名单')
  const pool = convertToEmployees(parseExcelFile(XLSX.write(book, { type: 'array', bookType: 'xlsx' })), DEFAULT_FIELD_MAPPING)
  expect(pool).toHaveLength(10000)
  const winners = drawEmployees(eligibleEmployees(pool, prize), 30, false, () => 0.999999)
  expect(winners[0].id).toBe('10000')
  expect(new Set(winners).size).toBe(30)
  const cards = sceneWindow(pool, 0, winners)
  expect(cards).toHaveLength(180)
  expect(cards).toEqual(expect.arrayContaining(winners))
}, 15000)

it('签到链接隔离、核对工号与姓名、去重、关闭服务', async () => {
  const session = checkinSession([['0001', '访客甲']])
  try {
    const url = await session.start('127.0.0.1')
    const send = (name: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ id: '0001', name }).toString() })
    expect((await fetch(url + 'x')).status).toBe(404)
    expect(await (await fetch(url)).text()).not.toContain('访客甲')
    expect((await send('访客乙')).status).toBe(400)
    expect(session.ids.size).toBe(0)
    expect((await send('访客甲')).status).toBe(200)
    expect(await (await send('访客甲')).text()).toContain('无需重复')
    expect(session.stop()).toEqual(['0001'])
    await expect(fetch(url)).rejects.toThrow()
  } finally { session.stop() }
})

it('全局和单奖排除优先于返场、指定名单和权重，并在入库时复核', async () => {
  const pool = people(3)
  pool[0].excluded = true
  pool[0].weight = 100
  const p = { ...prize, participantIds: pool.map(e => e.id), excludedIds: [pool[1].id], includeWinners: true }
  await db.employees.bulkPut(pool)
  await db.prizes.put(p)
  expect(eligibleEmployees(pool, p)).toEqual([pool[2]])
  expect(eligibleEmployees(pool, prize)).toEqual(pool.slice(1))
  for (const e of pool.slice(0, 2)) await expect(commitWinners(p.id, [e])).rejects.toThrow('参与资格')
})
it('低配置窗口保留屏外中奖人，Excel 支持多组和显式排除', () => {
  const pool = people(500)
  const window = sceneWindow(pool, 0, pool.slice(-30), 60)
  expect(new Set(window).size).toBe(60)
  expect(window).toEqual(expect.arrayContaining(pool.slice(-30)))
  const row = { [DEFAULT_FIELD_MAPPING.id]: '01', 分组: 'A、B,A', 全局排除: '是' }
  expect(convertToEmployees([row], DEFAULT_FIELD_MAPPING)[0]).toMatchObject({ groups: ['A','B'], excluded: true })
  expect(() => convertToEmployees([{ ...row, 全局排除: '？' }], DEFAULT_FIELD_MAPPING)).toThrow('全局排除')
})

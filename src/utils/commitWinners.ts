import { db } from '../db/database'
import { useEmployeeStore } from '../stores/employeeStore'
import { usePrizeStore } from '../stores/prizeStore'
import { eligibleEmployees } from './draw'
import { Employee } from '../types'

export async function commitWinners(prizeId: string, winners: Employee[]) {
  const ids = winners.map(e => e.id)
  const time = Date.now()
  const result = await db.transaction('rw', db.employees, db.prizes, async () => {
    const prize = await db.prizes.get(prizeId)
    if (!prize || !ids.length || new Set(ids).size !== ids.length || ids.length > prize.count - prize.winners.length) throw new Error('奖项名额已变化')
    const people = await db.employees.bulkGet(ids)
    const valid = eligibleEmployees(people.filter((e): e is Employee => !!e), prize)
    if (valid.length !== ids.length) throw new Error('参与资格已变化')
    const updated = valid.map(e => ({ ...e, isWinner: true, prizeId, winTime: time }))
    const winTimes = prize.winners.map((_, i) => prize.winTimes?.[i] ?? null)
    const saved = { ...prize, winners: [...prize.winners, ...ids], winTimes: [...winTimes, ...ids.map(() => time)] }
    await db.employees.bulkPut(updated)
    await db.prizes.put(saved)
    return { updated, saved }
  })
  const changed = new Map(result.updated.map(e => [e.id, e]))
  useEmployeeStore.setState(s => ({ employees: s.employees.map(e => changed.get(e.id) ?? e) }))
  usePrizeStore.setState(s => ({ prizes: s.prizes.map(p => p.id === prizeId ? result.saved : p) }))
}

export async function clearWinnerRecords() {
  await db.transaction('rw', db.employees, db.prizes, async () => {
    await db.employees.filter(e => e.isWinner).modify({ isWinner: false, prizeId: undefined, winTime: undefined })
    await db.prizes.toCollection().modify({ winners: [], winTimes: [] })
  })
  useEmployeeStore.setState(s => ({
    employees: s.employees.map(e => e.isWinner ? { ...e, isWinner: false, prizeId: undefined, winTime: undefined } : e),
  }))
  usePrizeStore.setState(s => ({
    prizes: s.prizes.map(p => ({ ...p, winners: [], winTimes: [] })), currentPrizeIndex: 0,
  }))
}

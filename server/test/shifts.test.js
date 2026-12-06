import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { db } from '../src/db.js'
import { resetDb } from './reset.js'
import { removeShift } from '../src/services/shifts.js'

const app = createApp()
beforeEach(resetDb)
afterAll(() => db.destroy())

async function driver(name) {
  const [d] = await db('drivers').insert({ name }).returning('*')
  return d
}

describe('shifts', () => {
  it('upsert идемпотентен (тот же ключ обновляет, не дублирует)', async () => {
    const d = await driver('Иванов')
    await request(app).put('/api/shifts')
      .send({ driver_id: d.id, date: '2026-06-01', shift_type: 'day', status: 'planned' }).expect(200)
    await request(app).put('/api/shifts')
      .send({ driver_id: d.id, date: '2026-06-01', shift_type: 'day', status: 'present' }).expect(200)
    const rows = await db('shifts').where({ driver_id: d.id })
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('present')
  })

  it('available возвращает только present', async () => {
    const a = await driver('Петров')
    const b = await driver('Сидоров')
    await request(app).put('/api/shifts').send({ driver_id: a.id, date: '2026-06-02', shift_type: 'day', status: 'present' })
    await request(app).put('/api/shifts').send({ driver_id: b.id, date: '2026-06-02', shift_type: 'day', status: 'sick' })
    const res = await request(app).get('/api/shifts/available?date=2026-06-02&shift_type=day')
    expect(res.status).toBe(200)
    expect(res.body).toHaveLength(1)
    expect(res.body[0].name).toBe('Петров')
  })

  it('отсутствие поверх открытой смены → 409 shift_is_open', async () => {
    const d = await driver('Иванов')
    await db('shifts').insert({ driver_id: d.id, date: '2026-06-05', shift_type: 'day', status: 'present', odometer_start: 5000 })
    const res = await request(app).put('/api/shifts')
      .send({ driver_id: d.id, date: '2026-06-05', shift_type: 'day', status: 'absent' }).expect(409)
    expect(res.body.error).toBe('shift_is_open')
    expect((await db('shifts').where({ driver_id: d.id, date: '2026-06-05' }).first()).status).toBe('present')
  })

  it('отсутствие ставится поверх смены без выезда и поверх завершённой', async () => {
    const d = await driver('Иванов')
    await db('shifts').insert({ driver_id: d.id, date: '2026-06-06', shift_type: 'day', status: 'present' })
    await db('shifts').insert({ driver_id: d.id, date: '2026-06-07', shift_type: 'day', status: 'present', odometer_start: 5000, odometer_end: 5100 })
    await request(app).put('/api/shifts').send({ driver_id: d.id, date: '2026-06-06', shift_type: 'day', status: 'absent' }).expect(200)
    await request(app).put('/api/shifts').send({ driver_id: d.id, date: '2026-06-07', shift_type: 'day', status: 'absent' }).expect(200)
    // «График»: Выходной → Болеет → Смена — завершённая смена с пробегом возвращается в present, а не удаляется
    await request(app).delete('/api/shifts?driver_id=' + d.id + '&date=2026-06-07&shift_type=day').expect(204)
    expect((await db('shifts').where({ driver_id: d.id, date: '2026-06-07' }).first()).status).toBe('present')
  })

  it('удаление не трогает смену с пробегом: возвращает status present', async () => {
    const d = await driver('Иванов')
    await db('shifts').insert({ driver_id: d.id, date: '2026-06-03', shift_type: 'day', status: 'present', odometer_start: 5000 })
    await db('shifts').insert({ driver_id: d.id, date: '2026-06-04', shift_type: 'day', status: 'absent' })
    await removeShift({ driver_id: d.id, date: '2026-06-03', shift_type: 'day' })
    await removeShift({ driver_id: d.id, date: '2026-06-04', shift_type: 'day' })
    const withOdo = await db('shifts').where({ driver_id: d.id, date: '2026-06-03' }).first()
    expect(withOdo.status).toBe('present')
    expect(withOdo.odometer_start).toBe(5000)
    expect(await db('shifts').where({ driver_id: d.id, date: '2026-06-04' })).toHaveLength(0)
  })

  it('миграция 053: время и заправка смены, листы', async () => {
    const d = await driver('Иванов')
    await db('shifts').insert({ driver_id: d.id, date: '2026-06-06', shift_type: 'day', status: 'present', odometer_start: 10, started_at: db.fn.now(), fuel_added: '20.00' })
    const [v] = await db('vehicles').insert({ gov_number: 'А001АА' }).returning('*')
    const [w] = await db('waybills').insert({ vehicle_id: v.id, month: '2026-12-01', year: 2026, number: 1 }).returning('*')
    const row = await db('shifts').where({ driver_id: d.id }).first()
    expect(row.fuel_added).toBe('20.00')
    expect(row.started_at).not.toBeNull()
    expect(w.closed).toBeNull()
    await expect(db('waybills').insert({ vehicle_id: v.id, month: '2026-12-01', year: 2026, number: 2 })).rejects.toThrow()
  })
})

import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { db } from '../src/db.js'
import { resetDb } from './reset.js'
import { goOnShift, finishShift } from '../src/services/driverShift.js'

beforeEach(resetDb)
afterAll(() => db.destroy())

async function mkDriver() { const [d] = await db('drivers').insert({ name: 'Иванов' }).returning('*'); return d }
async function mkVehicle() { const [v] = await db('vehicles').insert({ gov_number: 'А001АА', mileage: 1000 }).returning('*'); return v }
const DATE = '2026-06-09'

describe('driverShift', () => {
  it('goOnShift создаёт present-строку с пробегом и обновляет mileage машины', async () => {
    const d = await mkDriver(); const v = await mkVehicle()
    const row = await goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1500 })
    expect(row.status).toBe('present')
    expect(row.vehicle_id).toBe(v.id)
    expect(row.odometer_start).toBe(1500)
    const veh = await db('vehicles').where({ id: v.id }).first()
    expect(veh.mileage).toBe(1500)
  })

  it('goOnShift поверх отсутствия строки (present-by-default) — создаёт новую', async () => {
    const d = await mkDriver()
    const before = await db('shifts').where({ driver_id: d.id, date: DATE })
    expect(before).toHaveLength(0)
    await goOnShift(d.id, { date: DATE, odometerStart: 100 })
    const after = await db('shifts').where({ driver_id: d.id, date: DATE })
    expect(after).toHaveLength(1)
  })

  it('finishShift пишет odometer_end', async () => {
    const d = await mkDriver(); const v = await mkVehicle()
    await goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1500 })
    const row = await finishShift(d.id, { odometerEnd: 1620 })
    expect(row.odometer_end).toBe(1620)
  })

  it('finishShift без выхода на смену → 409', async () => {
    const d = await mkDriver()
    await expect(finishShift(d.id, { odometerEnd: 50 })).rejects.toThrow()
  })

  it('повторный выход при открытой смене → 409 already_on_shift, старт не перезаписан', async () => {
    const d = await mkDriver(); const v = await mkVehicle()
    await goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1500 })
    await expect(goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1700 }))
      .rejects.toMatchObject({ status: 409, message: 'already_on_shift' })
    expect((await db('shifts').where({ driver_id: d.id }).first()).odometer_start).toBe(1500)
  })

  it('повторный выход после завершения смены → 409 shift_closed, конец сохранён', async () => {
    const d = await mkDriver(); const v = await mkVehicle()
    await goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1500 })
    await finishShift(d.id, { odometerEnd: 1620 })
    await expect(goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1700 }))
      .rejects.toMatchObject({ status: 409, message: 'shift_closed' })
    expect((await db('shifts').where({ driver_id: d.id }).first()).odometer_end).toBe(1620)
  })

  it('finishShift находит открытую смену за прошлый день', async () => {
    const d = await mkDriver(); const v = await mkVehicle()
    await goOnShift(d.id, { date: '2026-06-08', vehicleId: v.id, odometerStart: 1500 })
    const row = await finishShift(d.id, { odometerEnd: 1620 })
    expect(row.date).toBe('2026-06-08')
    expect(row.odometer_end).toBe(1620)
  })

  it('повторное завершение → 409 not_on_shift, конец не перезаписан', async () => {
    const d = await mkDriver(); const v = await mkVehicle()
    await goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1500 })
    await finishShift(d.id, { odometerEnd: 1620 })
    await expect(finishShift(d.id, { odometerEnd: 1700 })).rejects.toMatchObject({ status: 409, message: 'not_on_shift' })
    expect((await db('shifts').where({ driver_id: d.id }).first()).odometer_end).toBe(1620)
  })

  it('goOnShift при открытой смене за прошлый день → 409 already_on_shift, вторая смена не создаётся', async () => {
    const d = await mkDriver(); const v = await mkVehicle()
    await goOnShift(d.id, { date: '2026-06-08', vehicleId: v.id, odometerStart: 1500 })
    await expect(goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1700 }))
      .rejects.toMatchObject({ status: 409, message: 'already_on_shift' })
    expect(await db('shifts').where({ driver_id: d.id })).toHaveLength(1)
  })

  it('finishShift закрывает ровно одну открытую смену — самую раннюю', async () => {
    const d = await mkDriver()
    await db('shifts').insert({ driver_id: d.id, date: '2026-06-05', shift_type: 'day', status: 'present', odometer_start: 1000 })
    await db('shifts').insert({ driver_id: d.id, date: '2026-06-07', shift_type: 'day', status: 'present', odometer_start: 1200 })
    const row = await finishShift(d.id, { odometerEnd: 1300 })
    expect(row.date).toBe('2026-06-05')
    expect(row.odometer_end).toBe(1300)
    expect((await db('shifts').where({ driver_id: d.id, date: '2026-06-07' }).first()).odometer_end).toBeNull()
  })
})

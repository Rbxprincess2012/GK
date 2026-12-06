import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { db } from '../src/db.js'
import { resetDb } from './reset.js'
import { goOnShift, finishShift, openShift, addFuel, parseOdometer, parseLitres, checkOdometerStart, checkOdometerEnd } from '../src/services/driverShift.js'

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

  it('goOnShift пишет started_at, openShift возвращает открытую смену', async () => {
    const d = await mkDriver(); const v = await mkVehicle()
    expect(await openShift(d.id)).toBeNull()
    const row = await goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1500 })
    expect(row.started_at).not.toBeNull()
    expect((await openShift(d.id)).odometer_start).toBe(1500)
  })

  it('finishShift пишет finished_at, после него открытой смены нет', async () => {
    const d = await mkDriver(); const v = await mkVehicle()
    await goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1500 })
    const row = await finishShift(d.id, { odometerEnd: 1620 })
    expect(row.finished_at).not.toBeNull()
    expect(await openShift(d.id)).toBeNull()
    expect((await db('vehicles').where({ id: v.id }).first()).mileage).toBe(1620)
  })

  it('parseOdometer: целые километры, пробелы убирает', () => {
    expect(parseOdometer('56560')).toBe(56560)
    expect(parseOdometer('56 560')).toBe(56560)
    for (const bad of ['-5', '12.5', 'abc', '']) expect(parseOdometer(bad)).toBeNull()
  })

  it('parseLitres: запятая, точка и пробел равнозначны; не число, ноль и минус — отказ', () => {
    expect(parseLitres('20')).toBe(20)
    expect(parseLitres('15,5')).toBe(15.5)
    expect(parseLitres('15.5')).toBe(15.5)
    expect(parseLitres(' 20 ')).toBe(20)
    for (const bad of ['0', '-5', '−5', 'двадцать', 'abc', '']) expect(parseLitres(bad)).toBeNull()
  })

  it('checkOdometerEnd: меньше старта — отказ, больше 800 км за смену — переспрос, подтверждение пропускает', () => {
    const shift = { odometer_start: 56440 }
    expect(checkOdometerEnd(shift, 56000)).toEqual({ ok: false, code: 'below_start', start: 56440 })
    expect(checkOdometerEnd(shift, 65440)).toEqual({ ok: false, code: 'too_long', km: 9000 })
    expect(checkOdometerEnd(shift, 65440, { confirmed: true })).toEqual({ ok: true })
    expect(checkOdometerEnd(shift, 56560)).toEqual({ ok: true })
  })

  it('checkOdometerStart: меньше последнего пробега машины — переспрос, подтверждение пропускает', async () => {
    const v = await mkVehicle() // mileage 1000, смен нет
    expect(await checkOdometerStart(v.id, 900)).toEqual({ ok: false, code: 'below_previous', previous: 1000 })
    expect(await checkOdometerStart(v.id, 900, { confirmed: true })).toEqual({ ok: true })
    expect(await checkOdometerStart(v.id, 1500)).toEqual({ ok: true })
  })

  it('addFuel складывает заправки за смену в сотых литра', async () => {
    const d = await mkDriver(); const v = await mkVehicle()
    await goOnShift(d.id, { date: DATE, vehicleId: v.id, odometerStart: 1500 })
    await addFuel(d.id, 20)
    const row = await addFuel(d.id, 15.5)
    expect(String(row.fuel_added)).toBe('35.50')
  })

  it('addFuel без открытой смены → 409 not_on_shift', async () => {
    const d = await mkDriver()
    await expect(addFuel(d.id, 20)).rejects.toMatchObject({ status: 409, message: 'not_on_shift' })
  })
})

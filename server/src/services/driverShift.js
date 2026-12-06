import { db } from '../db.js'
import { upsertShift } from './shifts.js'

// Тип смены day/night — заглушка (нигде не выводится). Бот всегда пишет дефолт 'day'.
const DEFAULT_SHIFT = 'day'

// «Вышел на смену»: ставим present + машину + пробег на старте поверх модели present-by-default
// (строки в shifts для водителя могло не быть — upsert её создаёт). Обновляем пробег машины.
export async function goOnShift(driverId, { date, vehicleId = null, odometerStart = null, shiftType = DEFAULT_SHIFT }) {
  // пока открыта любая смена (за любую дату) — новый выход невозможен
  const open = await db('shifts')
    .where({ driver_id: driverId })
    .whereNotNull('odometer_start').whereNull('odometer_end')
    .first()
  if (open) throw Object.assign(new Error('already_on_shift'), { status: 409 })
  // смена за этот день уже завершена — день закрыт
  const existing = await db('shifts')
    .where({ driver_id: driverId, date, shift_type: shiftType }).first()
  if (existing && existing.odometer_start != null && existing.odometer_start !== '' && existing.odometer_end != null) {
    throw Object.assign(new Error('shift_closed'), { status: 409 })
  }
  const row = await upsertShift({
    driver_id: driverId, date, shift_type: shiftType,
    status: 'present', vehicle_id: vehicleId, odometer_start: odometerStart,
    odometer_end: null,
  })
  if (vehicleId && odometerStart != null) {
    await db('vehicles').where({ id: vehicleId }).update({ mileage: odometerStart })
  }
  return row
}

// «Завершить смену»: закрываем одну открытую смену — самую раннюю (дата, затем id),
// без даты в аргументах — смена, закончившаяся после полуночи, не остаётся висеть открытой.
export async function finishShift(driverId, { odometerEnd }) {
  const open = await db('shifts')
    .where({ driver_id: driverId })
    .whereNotNull('odometer_start').whereNull('odometer_end')
    .orderBy(['date', 'id']).first()
  if (!open) throw Object.assign(new Error('not_on_shift'), { status: 409 })
  const [row] = await db('shifts')
    .where({ id: open.id })
    .update({ odometer_end: odometerEnd }).returning('*')
  if (row.vehicle_id && odometerEnd != null) {
    await db('vehicles').where({ id: row.vehicle_id }).update({ mileage: odometerEnd })
  }
  return row
}

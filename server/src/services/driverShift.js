import { db } from '../db.js'
import { upsertShift } from './shifts.js'

// Тип смены day/night — заглушка (нигде не выводится). Бот всегда пишет дефолт 'day'.
const DEFAULT_SHIFT = 'day'

// «Вышел на смену»: ставим present + машину + пробег на старте поверх модели present-by-default
// (строки в shifts для водителя могло не быть — upsert её создаёт). Обновляем пробег машины.
export async function goOnShift(driverId, { date, vehicleId = null, odometerStart = null, shiftType = DEFAULT_SHIFT }) {
  const existing = await db('shifts')
    .where({ driver_id: driverId, date, shift_type: shiftType }).first()
  // смена с пробегом уже есть: открытую не перезаписываем, закрытая = день завершён
  if (existing && existing.odometer_start != null && existing.odometer_start !== '') {
    if (existing.odometer_end == null) throw Object.assign(new Error('already_on_shift'), { status: 409 })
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

// «Завершить смену»: пишем пробег в конец открытой смены — без даты, находим её по водителю,
// чтобы смена, закончившаяся после полуночи, не осталась висеть открытой.
export async function finishShift(driverId, { odometerEnd }) {
  const [row] = await db('shifts')
    .where({ driver_id: driverId })
    .whereNotNull('odometer_start').whereNull('odometer_end')
    .update({ odometer_end: odometerEnd }).returning('*')
  if (!row) throw Object.assign(new Error('not_on_shift'), { status: 409 })
  if (row.vehicle_id && odometerEnd != null) {
    await db('vehicles').where({ id: row.vehicle_id }).update({ mileage: odometerEnd })
  }
  return row
}

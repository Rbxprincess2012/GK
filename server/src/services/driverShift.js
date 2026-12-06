import { db } from '../db.js'
import { upsertShift } from './shifts.js'

// Тип смены day/night — заглушка (нигде не выводится). Бот всегда пишет дефолт 'day'.
const DEFAULT_SHIFT = 'day'

// Открытая смена водителя: present, пробег на старте есть, конца нет. Самая ранняя
// (дата, затем id) — все операции над открытой сменой работают с одной и той же строкой.
export async function openShift(driverId) {
  const row = await db('shifts')
    .where({ driver_id: driverId, status: 'present' })
    .whereNotNull('odometer_start').whereNull('odometer_end')
    .orderBy(['date', 'id']).first()
  return row ?? null // knex .first() без строк даёт undefined, контракт — row|null
}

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
    odometer_end: null, finished_at: null,
    started_at: db.fn.now(),
  })
  if (vehicleId && odometerStart != null) {
    await db('vehicles').where({ id: vehicleId }).update({ mileage: odometerStart })
  }
  return row
}

// «Завершить смену»: закрываем одну открытую смену — самую раннюю (дата, затем id),
// без даты в аргументах — смена, закончившаяся после полуночи, не остаётся висеть открытой.
export async function finishShift(driverId, { odometerEnd }) {
  const open = await openShift(driverId)
  if (!open) throw Object.assign(new Error('not_on_shift'), { status: 409 })
  const [row] = await db('shifts')
    .where({ id: open.id })
    .update({ odometer_end: odometerEnd, finished_at: db.fn.now() }).returning('*')
  if (row.vehicle_id && odometerEnd != null) {
    await db('vehicles').where({ id: row.vehicle_id }).update({ mileage: odometerEnd })
  }
  return row
}

// Ввод водителя в боте: целые километры, пробелы игнорируем; всё остальное — null.
export function parseOdometer(text) {
  const s = String(text).replace(/\s/g, '')
  return /^\d+$/.test(s) ? Number(s) : null
}

// Литры: запятая равнозначна точке; число должно быть больше нуля.
export function parseLitres(text) {
  const s = String(text).trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  return n > 0 ? n : null
}

// Последний известный пробег машины: максимум из vehicles.mileage и пробегов всех её смен.
async function lastKnownMileage(vehicleId) {
  const vehicle = await db('vehicles').where({ id: vehicleId }).first()
  const rows = await db('shifts').where({ vehicle_id: vehicleId })
  const known = [vehicle?.mileage, ...rows.flatMap(r => [r.odometer_start, r.odometer_end])]
    .filter(x => x != null && x !== '')
  return known.length ? Math.max(...known) : null
}

// Старт смены меньше последнего пробега машины — почти наверняка опечатка; пропускаем только с подтверждением.
export async function checkOdometerStart(vehicleId, km, { confirmed = false } = {}) {
  const previous = await lastKnownMileage(vehicleId)
  if (previous == null || km >= previous || confirmed) return { ok: true }
  return { ok: false, code: 'below_previous', previous }
}

// Конец смены меньше старта — отказ безусловно; больше 800 км за смену — переспрос.
export function checkOdometerEnd(shift, km, { confirmed = false } = {}) {
  if (km < shift.odometer_start) return { ok: false, code: 'below_start', start: shift.odometer_start }
  const kmRun = km - shift.odometer_start
  if (kmRun > 800 && !confirmed) return { ok: false, code: 'too_long', km: kmRun }
  return { ok: true }
}

// «Заправил N литров»: копим в fuel_added открытой смены, в целых сотых литра
// (numeric из PostgreSQL приходит строкой — складываем без потери копеек).
export async function addFuel(driverId, litres) {
  const open = await openShift(driverId)
  if (!open) throw Object.assign(new Error('not_on_shift'), { status: 409 })
  const cents = Math.round(Number(open.fuel_added || 0) * 100) + Math.round(litres * 100)
  const [row] = await db('shifts')
    .where({ id: open.id })
    .update({ fuel_added: (cents / 100).toFixed(2) }).returning('*')
  return row
}

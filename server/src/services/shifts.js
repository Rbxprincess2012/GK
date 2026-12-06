import { db } from '../db.js'

export async function upsertShift(data) {
  // Открытая смена (есть пробег на старте, конца нет) — водитель в рейсе: отсутствие сверху не ставим
  if (ABSENCE.includes(data.status)) {
    const row = await db('shifts')
      .where({ driver_id: data.driver_id, date: data.date, shift_type: data.shift_type }).first()
    if (row && row.odometer_start != null && row.odometer_start !== '' && row.odometer_end == null) {
      throw Object.assign(new Error('shift_is_open'), { status: 409 })
    }
  }
  const [row] = await db('shifts')
    .insert(data)
    .onConflict(['driver_id', 'date', 'shift_type'])
    .merge()
    .returning('*')
  return row
}

export function range(from, to) {
  return db('shifts').whereBetween('date', [from, to]).orderBy(['date', 'driver_id'])
}

// Смену, начатую водителем в боте (есть пробег), не удаляем — возвращаем в «Смена» (present)
export async function removeShift({ driver_id, date, shift_type }) {
  const row = await db('shifts').where({ driver_id, date, shift_type }).first()
  if (!row) return
  if (row.odometer_start != null && row.odometer_start !== '') {
    await db('shifts').where({ driver_id, date, shift_type }).update({ status: 'present' })
  } else {
    await db('shifts').where({ driver_id, date, shift_type }).del()
  }
}

// По умолчанию КАЖДЫЙ активный водитель на смене. Отсутствие отмечается вручную
// записью в shifts со статусом-отсутствием (absent — выходной, sick — болеет, vacation).
// Доступные = все активные минус отмеченные отсутствующими в этот день/смену.
const ABSENCE = ['absent', 'sick', 'vacation']

export function availableDrivers(date, shiftType) {
  return db('drivers as dr')
    .where('dr.is_active', true)
    .whereNotExists(function () {
      this.select('*').from('shifts as s')
        .whereRaw('s.driver_id = dr.id')
        .andWhere({ 's.date': date, 's.shift_type': shiftType })
        .whereIn('s.status', ABSENCE)
    })
    .leftJoin('shifts as s', function () {
      this.on('s.driver_id', 'dr.id')
        .andOnVal('s.date', date)
        .andOnVal('s.shift_type', shiftType)
    })
    .select('dr.id', 'dr.name', 'dr.phone',
      db.raw('COALESCE(s.vehicle_id, dr.default_vehicle_id) AS vehicle_id'),
      db.raw(`(SELECT v.capacity_slots FROM vehicles v
               WHERE v.id = COALESCE(s.vehicle_id, dr.default_vehicle_id)) AS capacity_slots`),
      db.raw(`(SELECT v.empty_capacity FROM vehicles v
               WHERE v.id = COALESCE(s.vehicle_id, dr.default_vehicle_id)) AS empty_capacity`),
      db.raw(`(SELECT v.kind FROM vehicles v
               WHERE v.id = COALESCE(s.vehicle_id, dr.default_vehicle_id)) AS vehicle_kind`),
      db.raw(`(SELECT COALESCE(array_agg(vct.container_type_id), '{}')
               FROM vehicle_container_types vct
               WHERE vct.vehicle_id = COALESCE(s.vehicle_id, dr.default_vehicle_id)) AS vehicle_sizes`))
    .orderBy('dr.name')
}

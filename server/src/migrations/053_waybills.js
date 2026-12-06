// Время смены, заправка за смену и лист путевого на машину за месяц — дизайн, раздел 5.
export async function up(knex) {
  await knex.schema.alterTable('shifts', (t) => {
    t.timestamp('started_at')
    t.timestamp('finished_at')
    t.decimal('fuel_added', 7, 2)
  })
  await knex.schema.createTable('waybills', (t) => {
    t.increments('id').primary()
    t.integer('vehicle_id').references('vehicles.id').notNullable().index()
    t.date('month').notNullable()
    t.integer('year').notNull()
    t.integer('number').notNullable()
    t.decimal('fuel_start', 7, 2).nullable()
    t.date('closed').nullable()
    t.timestamp('created_at').defaultTo(knex.fn.now())
    t.timestamp('updated_at').defaultTo(knex.fn.now())
    t.unique(['vehicle_id', 'month'])
    t.unique(['year', 'number'])
  })
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('waybills')
  await knex.schema.alterTable('shifts', (t) => {
    t.dropColumn('started_at'); t.dropColumn('finished_at'); t.dropColumn('fuel_added')
  })
}

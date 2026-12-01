def migrate(cr, version):
    """Two columns changed shape since the 17.0.1.0.2 release; Odoo cannot alter
    them on its own while the old foreign keys exist, so convert them first.

    1. simply_fleet_vehicle_service.service_station: Many2one(station) -> Char.
       Store the station name instead of its id.
    2. simply_vehicle_work_order.technician_id: Many2one(res.users) ->
       Many2one(simply.fleet.technician). The new table does not exist yet, so
       park the old users' names in a side table and clear the column; the
       post-migrate script creates the technicians and re-links the orders.
    Both steps do nothing once the data is already in the new shape."""
    # 1. service_station -> text
    cr.execute("""
        SELECT data_type FROM information_schema.columns
         WHERE table_name = 'simply_fleet_vehicle_service'
           AND column_name = 'service_station'
    """)
    row = cr.fetchone()
    if row and row[0] != 'character varying':
        cr.execute("ALTER TABLE simply_fleet_vehicle_service "
                   "DROP CONSTRAINT IF EXISTS simply_fleet_vehicle_service_service_station_fkey")
        cr.execute("ALTER TABLE simply_fleet_vehicle_service "
                   "ALTER COLUMN service_station TYPE varchar USING service_station::varchar")
        cr.execute("""
            UPDATE simply_fleet_vehicle_service v
               SET service_station = s.name
              FROM simply_fleet_service_station s
             WHERE s.id::varchar = v.service_station
        """)
    # 2. work order technician: res.users -> simply.fleet.technician
    cr.execute("""
        SELECT 1 FROM pg_constraint
         WHERE conname = 'simply_vehicle_work_order_technician_id_fkey'
           AND confrelid = 'res_users'::regclass
    """)
    if cr.fetchone():
        cr.execute("DROP TABLE IF EXISTS sf_wo_technician_stash")
        cr.execute("""
            CREATE TABLE sf_wo_technician_stash AS
            SELECT w.id AS work_order_id, p.name AS technician_name
              FROM simply_vehicle_work_order w
              JOIN res_users u ON u.id = w.technician_id
              JOIN res_partner p ON p.id = u.partner_id
             WHERE w.technician_id IS NOT NULL
        """)
        cr.execute("ALTER TABLE simply_vehicle_work_order "
                   "DROP CONSTRAINT simply_vehicle_work_order_technician_id_fkey")
        cr.execute("UPDATE simply_vehicle_work_order SET technician_id = NULL")

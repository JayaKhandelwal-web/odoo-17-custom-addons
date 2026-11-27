def migrate(cr, version):
    """Finish the work order technician conversion started in pre-migrate:
    create one simply.fleet.technician per former user (same name) and link the
    work orders to it. Skipped when there is nothing parked."""
    cr.execute("SELECT to_regclass('sf_wo_technician_stash')")
    if not cr.fetchone()[0]:
        return
    cr.execute("SELECT DISTINCT technician_name FROM sf_wo_technician_stash")
    for (name,) in cr.fetchall():
        cr.execute("SELECT id FROM simply_fleet_technician WHERE name = %s ORDER BY id LIMIT 1", (name,))
        row = cr.fetchone()
        if row:
            tech_id = row[0]
        else:
            cr.execute("""
                INSERT INTO simply_fleet_technician
                       (name, active, create_uid, write_uid, create_date, write_date)
                VALUES (%s, true, 1, 1, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
                RETURNING id
            """, (name,))
            tech_id = cr.fetchone()[0]
        cr.execute("""
            UPDATE simply_vehicle_work_order w
               SET technician_id = %s
              FROM sf_wo_technician_stash s
             WHERE s.work_order_id = w.id AND s.technician_name = %s
        """, (tech_id, name))
    cr.execute("DROP TABLE sf_wo_technician_stash")

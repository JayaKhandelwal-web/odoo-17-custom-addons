def migrate(cr, version):
    """Hiring OS no longer sits on Odoo Recruitment. Interviews and scorecards pointed at
    hr_applicant. Park each link in a spare column, so the move to the new applicant table can
    happen safely; the post-migration script puts the links back."""
    for table in ('kredily_hiring_interview', 'kredily_hiring_scorecard'):
        cr.execute("""
            SELECT conname FROM pg_constraint
             WHERE conrelid = %s::regclass AND contype = 'f'
               AND confrelid = to_regclass('hr_applicant')""", (table,))
        for (name,) in cr.fetchall():
            cr.execute('ALTER TABLE %s DROP CONSTRAINT "%s"' % (table, name))
        cr.execute('ALTER TABLE %s ADD COLUMN IF NOT EXISTS old_applicant_id integer' % table)
        cr.execute('UPDATE %s SET old_applicant_id = applicant_id WHERE old_applicant_id IS NULL' % table)
        cr.execute('ALTER TABLE %s ALTER COLUMN applicant_id DROP NOT NULL' % table)
        cr.execute('UPDATE %s SET applicant_id = NULL' % table)
    # The stages Hiring OS used to add to Recruitment stay there as ordinary Recruitment data.
    # Release them, so the module upgrade does not try to delete stages old candidates still use.
    cr.execute("DELETE FROM ir_model_data WHERE module = 'kredily_hiring' AND model = 'hr.recruitment.stage'")

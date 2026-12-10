import logging

from odoo import SUPERUSER_ID, api
from odoo.tools.sql import add_foreign_key, table_exists, column_exists

_logger = logging.getLogger(__name__)


def migrate(cr, version):
    """Copy any existing Odoo Recruitment data into Hiring OS's own tables (same ids, so
    interviews and scorecards keep pointing at the right candidate)."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    _move_recruiters(cr)
    if table_exists(cr, 'hr_applicant'):
        _move_applicants(env, cr)
    _move_groups(cr)
    for table in ('kredily_hiring_interview', 'kredily_hiring_scorecard'):
        if column_exists(cr, table, 'old_applicant_id'):
            # put the parked links back, only for candidates that really were copied
            cr.execute('''UPDATE %s t SET applicant_id = t.old_applicant_id
                           WHERE t.applicant_id IS NULL
                             AND EXISTS (SELECT 1 FROM kredily_hiring_applicant a WHERE a.id = t.old_applicant_id)''' % table)
            cr.execute('DELETE FROM %s WHERE applicant_id IS NULL' % table)  # orphans of deleted candidates
            cr.execute('ALTER TABLE %s DROP COLUMN old_applicant_id' % table)
        cr.execute('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %s_applicant_id_fkey' % (table, table))
        add_foreign_key(cr, table, 'applicant_id', 'kredily_hiring_applicant', 'id', 'cascade')
        cr.execute('ALTER TABLE %s ALTER COLUMN applicant_id SET NOT NULL' % table)


def _move_recruiters(cr):
    if column_exists(cr, 'hr_job', 'user_id'):
        cr.execute("UPDATE hr_job SET kredily_recruiter_id = user_id "
                   "WHERE kredily_recruiter_id IS NULL AND user_id IS NOT NULL")


def _name_of(value):
    if isinstance(value, dict):
        return value.get('en_US') or next(iter(value.values()), '')
    return value or ''


def _move_applicants(env, cr):
    Stage, Source = env['kredily.hiring.stage'], env['kredily.hiring.source']
    stage_map, source_map = {}, {}
    # only stages that candidates actually sit in; the standard ones already exist as Hiring OS stages
    cr.execute("""SELECT id, name, sequence, COALESCE(fold, false) FROM hr_recruitment_stage
                   WHERE id IN (SELECT stage_id FROM hr_applicant WHERE stage_id IS NOT NULL)""")
    for old_id, name, seq, fold in cr.fetchall():
        name = _name_of(name)
        stage = Stage.search([('name', '=', name)], limit=1) or Stage.create(
            {'name': name, 'sequence': seq or 10, 'fold': fold})
        stage_map[old_id] = stage.id
    if table_exists(cr, 'utm_source'):
        cr.execute("SELECT id, name FROM utm_source")
        for old_id, name in cr.fetchall():
            name = _name_of(name)
            if name:
                source_map[old_id] = (Source.search([('name', '=', name)], limit=1)
                                      or Source.create({'name': name})).id
    has_source = column_exists(cr, 'hr_applicant', 'source_id')
    has_phone = column_exists(cr, 'hr_applicant', 'partner_phone')
    cr.execute("""
        SELECT a.id, a.name, a.partner_name, a.email_from, %s, a.job_id, a.stage_id, %s, a.description,
               a.active, a.date_last_stage_update, a.create_date, a.write_date,
               a.kredily_offer_state, a.kredily_experience_years, a.kredily_skills
          FROM hr_applicant a""" % ('a.partner_phone' if has_phone else 'NULL',
                                    'a.source_id' if has_source else 'NULL'))
    rows = cr.fetchall()
    count = 0
    for (rid, name, pname, email, phone, job, stage, source, desc, active, last, cdate, wdate,
         offer, exp, skills) in rows:
        cr.execute("SELECT 1 FROM kredily_hiring_applicant WHERE id = %s", (rid,))
        if cr.fetchone():
            continue
        cr.execute("""
            INSERT INTO kredily_hiring_applicant
                (id, name, partner_name, email_from, partner_phone, job_id, stage_id, source_id,
                 description, active, date_last_stage_update, create_date, write_date,
                 kredily_offer_state, kredily_experience_years, kredily_skills, create_uid, write_uid)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,1,1)""",
                   (rid, _name_of(name), _name_of(pname) or _name_of(name) or 'Candidate', email, phone, job,
                    stage_map.get(stage), source_map.get(source), desc,
                    True if active is None else active, last, cdate, wdate,
                    offer or 'none', exp or 0.0, skills))
        count += 1
    cr.execute("SELECT setval(pg_get_serial_sequence('kredily_hiring_applicant', 'id'), "
               "GREATEST((SELECT COALESCE(MAX(id), 1) FROM kredily_hiring_applicant), 1))")
    _logger.info("Hiring OS: moved %s candidate(s) out of Odoo Recruitment.", count)


def _move_groups(cr):
    """People who were Recruitment users/managers keep the same level of access."""
    for old, new in (('group_hr_recruitment_user', 'group_kredily_hiring_user'),
                     ('group_hr_recruitment_manager', 'group_kredily_hiring_manager')):
        cr.execute("""
            INSERT INTO res_groups_users_rel (gid, uid)
            SELECT ng.res_id, r.uid
              FROM ir_model_data og
              JOIN res_groups_users_rel r ON r.gid = og.res_id
              JOIN ir_model_data ng ON ng.module = 'kredily_hiring' AND ng.name = %s AND ng.model = 'res.groups'
             WHERE og.module = 'hr_recruitment' AND og.name = %s AND og.model = 'res.groups'
            ON CONFLICT DO NOTHING""", (new, old))

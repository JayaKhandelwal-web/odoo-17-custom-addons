from datetime import date, datetime, timedelta

from odoo import fields
from odoo.http import request, Controller, route


def _parse_date(value):
    if not value:
        return fields.Date.context_today(request.env.user)
    if isinstance(value, date):
        return value
    return datetime.strptime(str(value)[:10], '%Y-%m-%d').date()


def _my_employee():
    return request.env.user.employee_id


def _round_quarter(hours):
    """Rounding: nearest 15 min."""
    return round(hours * 4) / 4.0


class KredilyTimesheetApi(Controller):

    @route('/kredily/timesheet/data', type='json', auth='user')
    def timesheet_data(self, anchor=None, **kw):
        env = request.env
        Entry = env['kredily.timesheet.entry']
        me = _my_employee()
        anchor_date = _parse_date(anchor)
        week_start, week_end = Entry.week_bounds(anchor_date)
        is_member = bool(me and me.is_timesheet_member)
        result = {
            'anchor': fields.Date.to_string(anchor_date),
            'week_start': fields.Date.to_string(week_start),
            'week_end': fields.Date.to_string(week_end),
            'me': {'name': me.name if me else (env.user.name or ''), 'is_member': is_member},
            'day_entries': [],
            'week_entries': [],
            'week_days': [],
            'week_total': 0.0,
            'week_status': 'draft',
            'last_week_count': 0,
        }
        if me:
            week = Entry.search([
                ('employee_id', '=', me.id),
                ('work_date', '>=', week_start),
                ('work_date', '<=', week_end),
            ], order='work_date, start_time, id')
            result['week_entries'] = [r._to_dict() for r in week]
            result['day_entries'] = [r._to_dict() for r in week if r.work_date == anchor_date]
            for i in range(7):
                d = week_start + timedelta(days=i)
                hours = sum(r.hours for r in week if r.work_date == d)
                result['week_days'].append({
                    'date': fields.Date.to_string(d),
                    'label': d.strftime('%a %d'),
                    'hours': round(hours, 2),
                })
            result['week_total'] = round(sum(r.hours for r in week), 2)
            statuses = set(week.mapped('status'))
            for s in ('rejected', 'submitted', 'approved', 'draft'):
                if s in statuses:
                    result['week_status'] = s
                    break
            prev_start = week_start - timedelta(days=7)
            result['last_week_count'] = Entry.search_count([
                ('employee_id', '=', me.id),
                ('work_date', '>=', prev_start),
                ('work_date', '<=', prev_start + timedelta(days=6)),
            ])
        return result

    @route('/kredily/timesheet/add', type='json', auth='user')
    def timesheet_add(self, vals=None, **kw):
        me = _my_employee()
        if not me or not me.is_timesheet_member:
            return {'error': 'You are not a member of this timesheet workspace.'}
        vals = vals or {}
        try:
            start = _round_quarter(float(vals.get('start_time') or 0))
            end = _round_quarter(float(vals.get('end_time') or 0))
        except (TypeError, ValueError):
            return {'error': 'Invalid time.'}
        if end <= start:
            return {'error': 'End time must be after start time.'}
        work_date = _parse_date(vals.get('work_date'))
        Entry = request.env['kredily.timesheet.entry']
        overlap = Entry.search_count([
            ('employee_id', '=', me.id),
            ('work_date', '=', work_date),
            ('start_time', '<', end),
            ('end_time', '>', start),
        ])
        rec = Entry.create({
            'employee_id': me.id,
            'work_date': work_date,
            'project': (vals.get('project') or 'Acme').strip(),
            'task': (vals.get('task') or 'Development').strip(),
            'description': (vals.get('description') or '').strip(),
            'tags': (vals.get('tags') or '').strip(),
            'billable': bool(vals.get('billable', True)),
            'start_time': start,
            'end_time': end,
        })
        return {'success': True, 'id': rec.id,
                'warning': 'This entry overlaps an existing entry.' if overlap else ''}

    @route('/kredily/timesheet/delete', type='json', auth='user')
    def timesheet_delete(self, entry_id=None, **kw):
        me = _my_employee()
        rec = request.env['kredily.timesheet.entry'].browse(int(entry_id or 0))
        if not me or not rec.exists() or rec.employee_id != me or rec.status not in ('draft', 'rejected'):
            return {'error': 'This entry cannot be deleted.'}
        rec.unlink()
        return {'success': True}

    @route('/kredily/timesheet/copy_last_week', type='json', auth='user')
    def timesheet_copy_last_week(self, anchor=None, **kw):
        me = _my_employee()
        if not me or not me.is_timesheet_member:
            return {'error': 'You are not a member of this timesheet workspace.'}
        Entry = request.env['kredily.timesheet.entry']
        week_start, _ = Entry.week_bounds(_parse_date(anchor))
        prev_start = week_start - timedelta(days=7)
        prev = Entry.search([
            ('employee_id', '=', me.id),
            ('work_date', '>=', prev_start),
            ('work_date', '<=', prev_start + timedelta(days=6)),
        ])
        for r in prev:
            Entry.create({
                'employee_id': me.id,
                'work_date': r.work_date + timedelta(days=7),
                'project': r.project, 'task': r.task,
                'description': r.description, 'tags': r.tags,
                'start_time': r.start_time, 'end_time': r.end_time,
            })
        return {'success': True, 'count': len(prev)}

    @route('/kredily/timesheet/submit', type='json', auth='user')
    def timesheet_submit(self, anchor=None, ids=None, **kw):
        """Submit the whole week (no ids) or only the given entry ids."""
        me = _my_employee()
        if not me or not me.is_timesheet_member:
            return {'error': 'You are not a member of this timesheet workspace.'}
        Entry = request.env['kredily.timesheet.entry']
        domain = [('employee_id', '=', me.id), ('status', 'in', ('draft', 'rejected'))]
        if ids:
            domain.append(('id', 'in', [int(i) for i in ids]))
        else:
            start, end = Entry.week_bounds(_parse_date(anchor))
            domain += [('work_date', '>=', start), ('work_date', '<=', end)]
        recs = Entry.search(domain)
        recs.write({'status': 'submitted'})
        return {'success': True, 'count': len(recs)}

    @route('/kredily/timesheet/manager', type='json', auth='user')
    def timesheet_manager(self, anchor=None, **kw):
        env = request.env
        Entry = env['kredily.timesheet.entry']
        anchor_date = _parse_date(anchor)
        week_start, week_end = Entry.week_bounds(anchor_date)
        me = _my_employee()
        team = env['hr.employee'].search([('parent_id', '=', me.id)]) if me else env['hr.employee']
        members = env['hr.employee'].search([('is_timesheet_member', '=', True)], order='name')
        week = Entry.search([('work_date', '>=', week_start), ('work_date', '<=', week_end)])
        if team:
            week = week.filtered(lambda r: r.employee_id in team)
        pending = Entry.search([('status', '=', 'submitted')] + ([('employee_id', 'in', team.ids)] if team else []),
                               order='work_date desc, id desc', limit=50)
        projects = {}
        for r in week:
            projects[r.project] = projects.get(r.project, 0.0) + r.hours
        by_employee = {}
        for r in week:
            by_employee[r.employee_id.name] = by_employee.get(r.employee_id.name, 0.0) + r.hours
        return {
            'hours_week': round(sum(week.mapped('hours')), 2),
            'pending_count': len(pending),
            'team_members': len(team),
            'utilization': round(100.0 * sum(week.filtered('billable').mapped('hours')) / sum(week.mapped('hours')), 0) if sum(week.mapped('hours')) else 0,
            'pending': [dict(r._to_dict(), employee=r.employee_id.name) for r in pending],
            'projects': [{'name': k, 'hours': round(v, 2)} for k, v in sorted(projects.items())],
            'members': [{
                'id': m.id,
                'name': m.name,
                'role': m.job_title or '',
                'email': m.work_email or '',
                'department': m.department_id.name or '',
            } for m in members],
            'report_hours': [{'name': k, 'hours': round(v, 2)} for k, v in sorted(by_employee.items())],
        }

    @route('/kredily/timesheet/approve', type='json', auth='user')
    def timesheet_approve(self, ids=None, decision='approve', **kw):
        recs = request.env['kredily.timesheet.entry'].browse([int(i) for i in (ids or [])])
        recs = recs.filtered(lambda r: r.status == 'submitted')
        recs.write({'status': 'approved' if decision == 'approve' else 'rejected'})
        return {'success': True, 'count': len(recs)}

    @route('/kredily/timesheet/directory', type='json', auth='user')
    def timesheet_directory(self, term=None, **kw):
        domain = [('is_timesheet_member', '=', False), ('active', '=', True)]
        if term:
            domain.append(('name', 'ilike', term))
        emps = request.env['hr.employee'].search(domain, order='name', limit=50)
        return {'rows': [{'id': e.id, 'name': e.name, 'job_title': e.job_title or ''} for e in emps]}

    @route('/kredily/timesheet/member/add', type='json', auth='user')
    def timesheet_member_add(self, employee_id=None, **kw):
        emp = request.env['hr.employee'].browse(int(employee_id or 0))
        if not emp.exists():
            return {'error': 'Employee not found.'}
        emp.write({'is_timesheet_member': True})
        return {'success': True}

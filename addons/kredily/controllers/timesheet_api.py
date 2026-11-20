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


class KredilyTimesheetApi(Controller):

    @route('/kredily/timesheet/data', type='json', auth='user')
    def timesheet_data(self, anchor=None, **kw):
        env = request.env
        Entry = env['kredily.timesheet.entry']
        me = _my_employee()
        anchor_date = _parse_date(anchor)
        week_start, week_end = Entry.week_bounds(anchor_date)
        my_name = me.name if me else (env.user.name or '')
        result = {
            'anchor': fields.Date.to_string(anchor_date),
            'week_start': fields.Date.to_string(week_start),
            'week_end': fields.Date.to_string(week_end),
            'me': {'name': my_name, 'is_member': bool(me)},
            'day_entries': [],
            'week_entries': [],
            'week_days': [],
            'week_total': 0.0,
            'week_status': 'draft',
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
            if statuses:
                for s in ('rejected', 'submitted', 'approved', 'draft'):
                    if s in statuses:
                        result['week_status'] = s
                        break
        return result

    @route('/kredily/timesheet/add', type='json', auth='user')
    def timesheet_add(self, vals=None, **kw):
        me = _my_employee()
        if not me:
            return {'error': 'You are not a member of this timesheet workspace.'}
        vals = vals or {}
        try:
            start = float(vals.get('start_time') or 0)
            end = float(vals.get('end_time') or 0)
        except (TypeError, ValueError):
            return {'error': 'Invalid time.'}
        if end <= start:
            return {'error': 'End time must be after start time.'}
        rec = request.env['kredily.timesheet.entry'].create({
            'employee_id': me.id,
            'work_date': _parse_date(vals.get('work_date')),
            'project': (vals.get('project') or 'Acme').strip(),
            'task': (vals.get('task') or 'Development').strip(),
            'description': (vals.get('description') or '').strip(),
            'tags': (vals.get('tags') or '').strip(),
            'start_time': start,
            'end_time': end,
        })
        return {'success': True, 'id': rec.id}

    @route('/kredily/timesheet/delete', type='json', auth='user')
    def timesheet_delete(self, entry_id=None, **kw):
        me = _my_employee()
        rec = request.env['kredily.timesheet.entry'].browse(int(entry_id or 0))
        if not me or not rec.exists() or rec.employee_id != me or rec.status not in ('draft', 'rejected'):
            return {'error': 'This entry cannot be deleted.'}
        rec.unlink()
        return {'success': True}

    @route('/kredily/timesheet/submit', type='json', auth='user')
    def timesheet_submit(self, anchor=None, ids=None, **kw):
        """Submit the whole week (no ids) or only the given entry ids."""
        me = _my_employee()
        if not me:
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
        week = Entry.search([('work_date', '>=', week_start), ('work_date', '<=', week_end)])
        if team:
            week = week.filtered(lambda r: r.employee_id in team)
        pending = Entry.search([('status', '=', 'submitted')] + ([('employee_id', 'in', team.ids)] if team else []),
                               order='work_date desc, id desc', limit=50)
        return {
            'hours_week': round(sum(week.mapped('hours')), 2),
            'pending_count': len(pending),
            'team_members': len(team),
            'utilization': 0,
            'pending': [dict(r._to_dict(), employee=r.employee_id.name) for r in pending],
        }

    @route('/kredily/timesheet/approve', type='json', auth='user')
    def timesheet_approve(self, ids=None, decision='approve', **kw):
        recs = request.env['kredily.timesheet.entry'].browse([int(i) for i in (ids or [])])
        recs = recs.filtered(lambda r: r.status == 'submitted')
        recs.write({'status': 'approved' if decision == 'approve' else 'rejected'})
        return {'success': True, 'count': len(recs)}

import base64
import calendar
import csv
import io
import json
import logging
import datetime
import re
import zipfile
from odoo import http, fields
from odoo.exceptions import UserError
from odoo.http import request
from odoo.tools import html2plaintext
from odoo.addons.kredily.models.kredily_salary_formula import standard_breakup, esi_wage_eligible, pf_ceiling_applies, breakup_kwargs, pay_base_days, cycle_dates, effective_on, PAYSLIP_FORMATS

_logger = logging.getLogger(__name__)


def _split_working_days(value):
    """Pay register stores working days as "paid/base" (e.g. "27/30")."""
    paid, _, base = (value or '').partition('/')
    try:
        paid_f = float(paid or 0)
    except ValueError:
        paid_f = 0.0
    try:
        base_f = float(base or paid_f)
    except ValueError:
        base_f = paid_f
    return paid_f, base_f


def _paid_days(value):
    return round(_split_working_days(value)[0], 1)


def _total_days(value):
    return round(_split_working_days(value)[1], 1)

IFSC_RE = re.compile(r'^[A-Z]{4}0[A-Z0-9]{6}$')
ACCOUNT_NUMBER_RE = re.compile(r'^\d{9,18}$')


class KredilyController(http.Controller):

    def _log_activity(self, request_type, count=1, status='completed'):
        """Record an entry for the dashboard Recent Activity feed."""
        try:
            request.env['payroll.audit.history'].sudo().create({
                'schedule_on': fields.Datetime.now(),
                'request_type': request_type,
                'status': status,
                'outcome_pass': count,
                'outcome_fail': 0,
                'actioned_by': request.env.user.name,
            })
        except Exception:
            _logger.exception('Failed to log recent activity: %s', request_type)

    @http.route('/kredily/dashboard/data', type='json', auth='user')
    def dashboard_data(self, period_start=None, refresh=True):
        result = request.env['kredily.payroll'].get_dashboard_data(period_start, refresh=refresh)
        _logger.info('[payroll-cycle] user=%s asked period_start=%r -> month_start=%s',
                        request.env.user.login, period_start, result.get('month_start'))
        return result

    @http.route('/kredily/ai/insight', type='json', auth='user')
    def ai_insight(self, metrics=None):
        if not request.env.user.has_group('base.group_system') and \
                not request.env.user.has_group('hr.group_hr_manager'):
            return {'error': 'forbidden'}
        allowed = ('total_employees', 'net_pay', 'missing_pan_count',
                   'pending_count', 'avg_presence_pct', 'attrition_pct')
        clean = {k: (metrics or {}).get(k) for k in allowed if k in (metrics or {})}
        return request.env['kredily.claude'].ceo_insight(clean)

    @staticmethod
    def _parse_hhmm(text, fmt):
        try:
            t = datetime.datetime.strptime((text or '').strip(), fmt)
            return t.hour * 60 + t.minute
        except (ValueError, TypeError):
            return None

    @http.route('/kredily/dashboard/compliance', type='json', auth='user')
    def dashboard_compliance(self):
        return self._compliance_data()

    def _compliance_data(self):
        """Compliance checked against real employee / payroll data, like the Kredily app."""
        env = request.env
        cfg = env['kredily.payroll.settings'].get_settings()
        employees = env['hr.employee'].search([('active', '=', True)])
        areas = []

        def add(area, status, checked, summary):
            areas.append({'area': area, 'status': status, 'checked': checked, 'summary': summary})

        # Latest payroll that actually has registers: used for gross / PF / PT amounts
        regs = env['kredily.pay.register']
        today = fields.Date.context_today(request.env.user)
        payroll = env['kredily.payroll'].search([('period_start', '<=', today)], order='period_start desc')
        for p in payroll:
            found = regs.search([('payroll_id', '=', p.id), ('employee_id', 'in', employees.ids)])
            if found:
                regs = found
                break
        else:
            regs = regs.browse()

        # PF: enrolled employees must carry a UAN (counted even if the setting is off)
        pf_emp = employees.filtered('kredily_pf_applicable')
        miss = len(pf_emp.filtered(lambda e: not e.kredily_uan))
        add('PF', 'violation' if miss else 'compliant', len(pf_emp),
            '%d PF-enrolled employees; %d missing a UAN.' % (len(pf_emp), miss))

        # PF wage ceiling: with the ceiling policy on, employee PF must not exceed 12% of 25,000
        if regs and cfg.get('pf_ceiling', True):
            over = len(regs.filtered(lambda r: (r.pf_employee or 0) > 3000.5))
            if over:
                add('PF wage ceiling', 'violation', len(regs),
                    '%d employees have PF above the wage ceiling.' % over)
            else:
                add('PF wage ceiling', 'compliant', len(regs),
                    'PF contributions are within the wage-ceiling policy.')
        else:
            add('PF wage ceiling', 'not_assessed', 0, 'No payroll register or ceiling policy to assess.')

        # ESI: covered employees must carry an ESI/IP number
        esi_emp = employees.filtered('kredily_esi_applicable')
        miss = len(esi_emp.filtered(lambda e: not e.kredily_esi_number))
        add('ESI', 'warning' if miss else 'compliant', len(esi_emp),
            '%d ESI-covered employees; %d missing an ESI/IP number.' % (len(esi_emp), miss))

        # ESI eligibility: employees under the wage limit must be covered
        if regs:
            gross_by_emp = {r.employee_id.id: (r.gross or 0) for r in regs}
            low = employees.filtered(lambda e: gross_by_emp.get(e.id) and esi_wage_eligible(gross_by_emp[e.id]))
            uncovered = len(low.filtered(lambda e: not e.kredily_esi_applicable))
            add('ESI eligibility', 'warning' if uncovered else 'compliant', len(low),
                '%d active employees with estimated monthly gross <= Rs 21,000 are not ESI-covered.' % uncovered)
        else:
            add('ESI eligibility', 'not_assessed', 0, 'ESI eligibility needs payroll gross to assess.')

        # PT: employees with PT applicable must have a PT amount
        pt_emp = employees.filtered('kredily_pt_applicable')
        if regs:
            zero = len(regs.filtered(lambda r: r.employee_id in pt_emp and not (r.pt or 0)))
            add('PT', 'warning' if zero else 'compliant', len(pt_emp),
                '%d employees with PT applicable; %d have a zero/blank PT amount.' % (len(pt_emp), zero))
        elif cfg.get('has_pt') and (cfg.get('pt_all_states') or cfg.get('pt_states') or cfg.get('pt_default_state')):
            add('PT', 'compliant', len(pt_emp), 'Professional tax is configured.')
        else:
            add('PT', 'warning', len(pt_emp), 'Professional tax is not fully configured.')

        # TDS: the company TAN is required; employee PANs are checked next
        tan = (env.company.kredily_company_tan or '').strip() if 'kredily_company_tan' in env.company._fields else ''
        no_pan = len(employees.filtered(lambda e: not e.kredily_pan_number))
        if not tan:
            add('TDS', 'violation', len(employees), 'Company TAN is missing')
        elif no_pan:
            add('TDS', 'warning', len(employees), '%d of %d employees are missing a PAN.' % (no_pan, len(employees)))
        else:
            add('TDS', 'compliant', len(employees), 'TAN and employee PANs are on file.')

        assessed = [a for a in areas if a['status'] != 'not_assessed']
        good = [a for a in assessed if a['status'] == 'compliant']
        bad = [a['area'] for a in assessed if a['status'] != 'compliant']
        return {
            'score': round(100 * len(good) / len(assessed)) if assessed else 0,
            'attention_areas': bad,
            'areas': areas,
        }

    @http.route('/kredily/dashboard/trends', type='json', auth='user')
    def dashboard_trends(self):
        return self._trend_data()

    def _trend_data(self):
        """6-month headcount (by joining/leaving dates) and payroll spend (completed runs only)."""
        env = request.env
        today = fields.Date.context_today(request.env.user)
        months = []
        for i in range(5, -1, -1):
            y, m = today.year, today.month - i
            while m < 1:
                m += 12
                y -= 1
            last = calendar.monthrange(y, m)[1]
            months.append({'year': y, 'month': m, 'label': datetime.date(y, m, 1).strftime('%b'),
                           'end': datetime.date(y, m, last)})
        emps = env['hr.employee'].with_context(active_test=False).search([])
        headcount = []
        for mo in months:
            n = 0
            for e in emps:
                joined = e.kredily_date_of_joining or (e.create_date and e.create_date.date())
                if not joined or joined > mo['end']:
                    continue
                left = e.departure_date if 'departure_date' in e._fields else False
                if left and left <= mo['end']:
                    continue
                if not e.active and not left:
                    continue  # archived with no recorded date: not counted as headcount
                n += 1
            headcount.append({'label': mo['label'], 'value': n})
        # One payroll query and one grouped sum for all six months (was 12 queries + full row loads).
        month_starts = [datetime.date(mo['year'], mo['month'], 1) for mo in months]
        done_runs = {}
        for p in env['kredily.payroll'].search([
                ('period_start', 'in', month_starts), ('state', '=', 'done')]):
            done_runs.setdefault(p.period_start, p)
        totals = {}
        if done_runs:
            for grp in env['kredily.pay.register'].read_group(
                    [('payroll_id', 'in', [p.id for p in done_runs.values()])],
                    ['net_pay:sum'], ['payroll_id']):
                if grp['payroll_id']:
                    totals[grp['payroll_id'][0]] = grp['net_pay'] or 0
        spend = []
        for mo, start in zip(months, month_starts):
            rec = done_runs.get(start)
            total = totals.get(rec.id, 0) if rec else 0
            spend.append({'label': mo['label'], 'value': total or 0})
        return {'headcount': headcount, 'payroll_spend': spend}

    def _last_cycle(self):
        """Latest payroll cycle (not in the future) in which payroll was actually processed."""
        env = request.env
        today = fields.Date.context_today(request.env.user)
        for p in env['kredily.payroll'].search([('period_start', '<=', today)], order='period_start desc'):
            regs = env['kredily.pay.register'].search([('payroll_id', '=', p.id), ('employee_id.active', '=', True)])
            if any(r.payroll_status == 'completed' for r in regs):
                return {'label': p.period_start.strftime('%B %Y'),
                        'net': int(sum(regs.mapped('net_pay'))), 'gross': int(sum(regs.mapped('gross'))),
                        'all_completed': all(r.payroll_status == 'completed' for r in regs)}
        return None

    @http.route('/kredily/dashboard/last_cycle', type='json', auth='user')
    def dashboard_last_cycle(self):
        return self._last_cycle() or {}

    @http.route('/kredily/dashboard/insight', type='json', auth='user')
    def dashboard_insight(self):
        """CEO insight computed live from current records, phrased like the Kredily app."""
        env = request.env
        today = fields.Date.context_today(request.env.user)
        parts = []

        def pct(cur, prev):
            return round(abs(cur - prev) * 100.0 / prev, 1) if prev else None

        trend = self._trend_data()
        hc = trend['headcount']
        if len(hc) >= 2:
            cur, prev = hc[-1]['value'], hc[-2]['value']
            change = pct(cur, prev)
            if cur > prev and change is not None:
                parts.append('Headcount grew %s%% this month.' % change)
            elif cur < prev and change is not None:
                parts.append('Headcount fell %s%% this month.' % change)
            else:
                parts.append('Headcount is steady at %d.' % cur)

        done = [x for x in trend['payroll_spend'] if x['value']]
        if len(done) >= 2:
            cur, prev = done[-1]['value'], done[-2]['value']
            change = pct(cur, prev)
            if change is not None:
                parts.append('Payroll %s %s%% vs %s.' % ('up' if cur >= prev else 'down', change, done[-2]['label']))
        else:
            cyc = self._last_cycle()
            if cyc and cyc['net']:
                parts.append(u'Net payroll for %s is \u20b9%s.' % (cyc['label'], '{:,}'.format(int(cyc['net']))))

        cutoff = today - datetime.timedelta(days=30)
        exits = env['hr.employee'].with_context(active_test=False).search_count([
            ('active', '=', False), ('departure_date', '>=', cutoff)])
        if exits:
            parts.append('Attrition risk: %d exit%s recorded in the last 30 days.' % (exits, '' if exits == 1 else 's'))

        comp = self._compliance_data()
        n = len(comp['attention_areas'])
        if n:
            # PF/ESI/TDS returns are due on the 15th (7th for TDS); point at the next 15th
            due = today.replace(day=15)
            if due < today:
                due = (today.replace(day=1) + datetime.timedelta(days=32)).replace(day=15)
            parts.append('%d compliance item%s need%s attention before %s.' % (
                n, '' if n == 1 else 's', 's' if n == 1 else '', due.strftime('%d %b')))
        else:
            parts.append('All assessed compliance areas are in order.')

        return {'text': ' '.join(parts), 'generated_at': fields.Datetime.now().isoformat()}

    @http.route('/kredily/dashboard/attendance_snapshot', type='json', auth='user')
    def dashboard_attendance_snapshot(self):
        env = request.env
        COLORS = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32',
                  '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5']

        def _emp_chip(emp):
            first = (emp.name or '?').strip().split(' ')[0]
            return {
                'id': emp.id,
                'name': emp.name,
                'initial': first[0].upper() if first else '?',
                'color': COLORS[emp.id % len(COLORS)],
            }

        today = fields.Date.context_today(request.env.user)
        start = fields.Datetime.to_datetime(today)
        end = start + datetime.timedelta(days=1)

        employees = env['hr.employee'].search([('active', '=', True)])
        default_rule = env['kredily.attendance.rule'].search([('is_default', '=', True)], limit=1)

        on_leave_apps = env['kredily.leave.application'].sudo().search([
            ('status', '=', 'approved'),
            ('start_date', '<=', today), ('end_date', '>=', today),
        ])
        on_leave_employees = on_leave_apps.mapped('employee_id').filtered(lambda e: e.id in employees.ids)

        attendances = env['hr.attendance'].search([
            ('employee_id', 'in', employees.ids),
            ('check_in', '>=', start), ('check_in', '<', end),
        ], order='check_in asc')
        first_check_in = {}
        for att in attendances:
            first_check_in.setdefault(att.employee_id.id, att.check_in)

        on_leave_ids = set(on_leave_employees.ids)
        late_employees = env['hr.employee']
        absent_employees = env['hr.employee']
        for emp in employees:
            if emp.id in on_leave_ids:
                continue
            check_in = first_check_in.get(emp.id)
            if not check_in:
                absent_employees |= emp
                continue
            rule = emp.kredily_attendance_rule_id or default_rule
            if not rule:
                continue
            expected_min = self._parse_hhmm(rule.in_time, '%I:%M %p')
            grace_min = self._parse_hhmm(rule.in_time_grace, '%H:%M') or 0
            if expected_min is None:
                continue
            local_dt = fields.Datetime.context_timestamp(emp, check_in)
            actual_min = local_dt.hour * 60 + local_dt.minute
            if actual_min > expected_min + grace_min:
                late_employees |= emp

        return {
            'total_employees': len(employees),
            'late_count': len(late_employees),
            'late_list': [_emp_chip(e) for e in late_employees[:6]],
            'on_leave_count': len(on_leave_employees),
            'on_leave_list': [_emp_chip(e) for e in on_leave_employees[:6]],
            'absent_count': len(absent_employees),
            'absent_list': [_emp_chip(e) for e in absent_employees[:6]],
        }

    # ── People > Verify ───────────────────────────────────────
    def _verify_columns(self):
        """(key, label, group, value getter, verified-flag field)."""
        def f(*names):
            def get(e):
                for n in names:
                    if n in e._fields and e[n]:
                        v = e[n]
                        return v.strftime('%d %b, %Y') if hasattr(v, 'strftime') else str(v)
                return ''
            return get
        return [
            ('email', 'Official email', 'Contact', f('work_email'), 'kredily_email_verified'),
            ('phone', 'Phone', 'Contact', f('mobile_phone', 'work_phone'), 'kredily_phone_verified'),
            ('dob', 'DOB', 'Identity', f('birthday'), 'kredily_dob_verified'),
            ('pan', 'PAN number', 'Identity', f('kredily_pan_number'), 'kredily_pan_verified'),
            ('perm', 'Permanent address', 'Address', f('private_street', 'kredily_permanent_address'), 'kredily_permanent_address_verified'),
            ('curr', 'Current address', 'Address', f('kredily_current_address'), 'kredily_current_address_verified'),
            ('pemail', 'Personal email', 'Personal', f('private_email'), 'kredily_personal_email_verified'),
            ('alt', 'Alternate phone', 'Personal', f('kredily_alternate_phone'), 'kredily_alternate_phone_verified'),
            ('gender', 'Gender', 'Personal', f('gender'), 'kredily_gender_verified'),
            ('blood', 'Blood group', 'Personal', f('kredily_blood_group'), 'kredily_blood_group_verified'),
            ('marital', 'Marital status', 'Personal', f('marital'), 'kredily_marital_status_verified'),
            ('edu', 'Education', 'Personal', f('certificate'), 'kredily_education_verified'),
            ('family', 'Family details', 'Personal', f('kredily_family_details'), 'kredily_family_details_verified'),
            ('emerg', 'Emergency contact', 'Personal', f('emergency_contact'), 'kredily_emergency_contact_verified'),
        ]

    @http.route('/kredily/people/verify', type='json', auth='user')
    def people_verify(self):
        cols = self._verify_columns()
        rows = []
        for e in request.env['hr.employee'].search([('active', '=', True)], order='name'):
            cells = {}
            for key, label, group, getter, flag in cols:
                value = getter(e)
                if not value:
                    status = 'incomplete'
                elif flag in e._fields and e[flag]:
                    status = 'verified'
                else:
                    status = 'pending'
                cells[key] = {'status': status, 'value': value}
            rows.append({'id': e.id, 'name': e.name, 'code': (e.barcode if 'barcode' in e._fields else '') or (e.registration_number if 'registration_number' in e._fields else '') or str(e.id),
                         'cells': cells})
        return {'columns': [{'key': c[0], 'label': c[1], 'group': c[2]} for c in cols], 'rows': rows}

    @http.route('/kredily/people/verify/mark', type='json', auth='user')
    def people_verify_mark(self, employee_ids=None):
        """Mark every filled-in, still-pending field of the selected employees as verified."""
        if not (request.env.user.has_group('hr.group_hr_manager') or request.env.user.has_group('base.group_system')):
            return {'error': 'forbidden'}
        cols = self._verify_columns()
        done = 0
        for e in request.env['hr.employee'].browse(employee_ids or []).exists():
            vals = {}
            for key, label, group, getter, flag in cols:
                if flag in e._fields and getter(e) and not e[flag]:
                    vals[flag] = True
            if vals:
                e.write(vals)
                done += len(vals)
        return {'verified_fields': done}

    @http.route('/kredily/people/overview', type='json', auth='user')
    def people_overview(self):
        env = request.env
        today = fields.Date.context_today(request.env.user)

        employees = env['hr.employee'].search([('active', '=', True)])
        total = len(employees)

        department_count = env['hr.department'].search_count([])
        location_count = env['hr.work.location'].search_count([])
        signed_in_count = len(employees.filtered(lambda e: bool(e.user_id)))

        cutoff_30 = today - datetime.timedelta(days=30)
        new_joiners_30d = len(employees.filtered(
            lambda e: e.create_date and e.create_date.date() >= cutoff_30))

        tenure_years = []
        for e in employees:
            if e.create_date:
                tenure_years.append((today - e.create_date.date()).days / 365.0)
        avg_tenure_years = round(sum(tenure_years) / len(tenure_years), 1) if tenure_years else 0.0

        female_count = len(employees.filtered(lambda e: e.gender == 'female'))
        male_count = len(employees.filtered(lambda e: e.gender == 'male'))
        other_count = total - female_count - male_count

        missing_pan = 0
        if 'pan_number' in env['kredily.pay.register']._fields:
            missing_pan_regs = env['kredily.pay.register'].search([
                ('employee_id', 'in', employees.ids), ('pan_number', '=', False),
            ])
            missing_pan = len(missing_pan_regs.mapped('employee_id'))

        draft_contracts = env['hr.contract'].search([
            ('employee_id', 'in', employees.ids), ('state', '=', 'draft'),
        ])
        prejoiner_emps = draft_contracts.mapped('employee_id')
        def _exit_date(e):
            return e.kredily_last_working_day or e.departure_date

        def _is_notice(e):
            exit_date = _exit_date(e)
            if exit_date:
                return exit_date >= today
            return e.kredily_resignation_status in ('pending', 'approved')

        def _joined_recently(e):
            joined = e.kredily_date_of_joining or (e.create_date.date() if e.create_date else None)
            return bool(joined) and cutoff_30 <= joined <= today

        notice_emps = employees.filtered(_is_notice)
        onboarding_emps = (employees - notice_emps).filtered(_joined_recently)
        active_emps = employees - onboarding_emps - notice_emps

        cutoff_90 = today - datetime.timedelta(days=90)

        def _exited_recently(e):
            exit_date = _exit_date(e)  # only a recorded exit date counts (matches the attrition KPI)
            return bool(exit_date) and cutoff_90 <= exit_date <= today

        exited_emps = env['hr.employee'].search([('active', '=', False)]).filtered(_exited_recently)

        prejoiners = len(prejoiner_emps)
        onboarding = len(onboarding_emps)
        notice = len(notice_emps)
        active_confirmed = len(active_emps)
        exited_90d = len(exited_emps)

        COLORS = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32',
                  '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5']

        def _lifecycle_chip(emp):
            first = (emp.name or '?').strip().split(' ')[0]
            return {
                'id': emp.id,
                'name': first,
                'has_photo': bool(emp.with_context(bin_size=True).image_1920),
                'initial': first[0].upper() if first else '?',
                'color': COLORS[emp.id % len(COLORS)],
                'role': emp.job_title or '',
            }

        dept_counts = {}
        for e in employees:
            name = e.department_id.name if e.department_id else 'Unassigned'
            dept_counts[name] = dept_counts.get(name, 0) + 1
        dept_breakdown = sorted(dept_counts.items(), key=lambda kv: kv[1], reverse=True)

        tenure_buckets = {'0-1y': 0, '1-3y': 0, '3-5y': 0, '5y+': 0}
        for y in tenure_years:
            if y < 1:
                tenure_buckets['0-1y'] += 1
            elif y < 3:
                tenure_buckets['1-3y'] += 1
            elif y < 5:
                tenure_buckets['3-5y'] += 1
            else:
                tenure_buckets['5y+'] += 1

        type_counts = {}
        for e in employees:
            label = dict(e._fields['employee_type'].selection).get(e.employee_type, 'Employee') if e.employee_type else 'Employee'
            type_counts[label] = type_counts.get(label, 0) + 1

        return {
            'total_employees': total,
            'department_count': department_count,
            'location_count': location_count,
            'signed_in_count': signed_in_count,
            'new_joiners_30d': new_joiners_30d,
            'avg_tenure_years': avg_tenure_years,
            'gender': {'female': female_count, 'male': male_count, 'other': other_count},
            'profile_gaps_count': missing_pan,
            'lifecycle': {
                'prejoiners': prejoiners, 'onboarding': onboarding,
                'active': active_confirmed, 'notice': notice, 'exited_90d': exited_90d,
                'prejoiners_list': [_lifecycle_chip(e) for e in prejoiner_emps[:10]],
                'onboarding_list': [_lifecycle_chip(e) for e in onboarding_emps[:10]],
                'active_list': [_lifecycle_chip(e) for e in active_emps[:10]],
                'notice_list': [_lifecycle_chip(e) for e in notice_emps[:10]],
                'exited_list': [_lifecycle_chip(e) for e in exited_emps[:10]],
            },
            'dept_breakdown': [{'name': n, 'count': c} for n, c in dept_breakdown],
            'tenure_breakdown': tenure_buckets,
            'employment_type_breakdown': [{'name': n, 'count': c} for n, c in type_counts.items()],
        }

    @http.route('/kredily/leave_v2/hub', type='json', auth='user')
    def leave_v2_hub(self):
        env = request.env
        today = fields.Date.context_today(request.env.user)
        Application = env['kredily.leave.application']

        all_apps = Application.search([])
        pending_apps = all_apps.filtered(lambda a: a.status == 'pending')
        approved_apps = all_apps.filtered(lambda a: a.status == 'approved')

        on_leave_today = approved_apps.filtered(
            lambda a: a.start_date and a.end_date and a.start_date <= today <= a.end_date)

        month_start = today.replace(day=1)
        approved_this_month = approved_apps.filtered(
            lambda a: a.start_date and month_start <= a.start_date <= today)

        rule_count = env['kredily.leave.rule.type'].search_count([])

        pending_sorted = pending_apps.sorted(key=lambda a: a.create_date or fields.Datetime.now(), reverse=True)
        pending_requests = [{
            'id': a.id,
            'employee_name': a.employee_id.name or '',
            'leave_type': a.leave_type,
            'start_date': a.start_date.strftime('%d %b') if a.start_date else '',
            'end_date': a.end_date.strftime('%d %b') if a.end_date else '',
            'total_days': a.total_days,
        } for a in pending_sorted[:5]]

        type_counts = {}
        for a in (pending_apps + approved_this_month):
            type_counts[a.leave_type] = type_counts.get(a.leave_type, 0) + 1
        hot_leave_types = [{'name': n, 'count': c} for n, c in
                            sorted(type_counts.items(), key=lambda kv: kv[1], reverse=True)][:5]

        quarter_start = today - datetime.timedelta(days=90)
        quarter_apps = all_apps.filtered(lambda a: a.start_date and a.start_date >= quarter_start)
        dept_counts = {}
        for a in quarter_apps:
            name = a.employee_id.department_id.name if a.employee_id.department_id else 'Unassigned'
            dept_counts[name] = dept_counts.get(name, 0) + 1
        dept_breakdown = [{'name': n, 'count': c} for n, c in
                           sorted(dept_counts.items(), key=lambda kv: kv[1], reverse=True)]

        leave_type_counts = {}
        for a in all_apps:
            leave_type_counts[a.leave_type] = leave_type_counts.get(a.leave_type, 0) + 1
        leave_type_distribution = [{'name': n, 'count': c} for n, c in
                                    sorted(leave_type_counts.items(), key=lambda kv: kv[1], reverse=True)]

        year = today.year
        monthly_counts = {m: 0 for m in range(1, 13)}
        for a in all_apps:
            if a.start_date and a.start_date.year == year:
                monthly_counts[a.start_date.month] += 1
        months_short = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
        monthly_volume = [{'month': months_short[m - 1], 'count': monthly_counts[m]} for m in range(1, 13)]

        return {
            'on_leave_today': len(on_leave_today),
            'pending_org_wide': len(pending_apps),
            'approved_this_month': len(approved_this_month),
            'total_requests': len(all_apps),
            'rule_count': rule_count,
            'cycle_range': '1 Apr → 31 Mar',
            'pending_requests': pending_requests,
            'hot_leave_types': hot_leave_types,
            'dept_breakdown': dept_breakdown,
            'leave_type_distribution': leave_type_distribution,
            'monthly_volume': monthly_volume,
        }

    @http.route('/kredily/leave_v2/approvals', type='json', auth='user')
    def leave_v2_approvals(self, search='', status_filter='pending', sort_by='create_date',
                            sort_dir='desc', page=1, per_page=25):
        Application = request.env['kredily.leave.application']
        domain = []
        if status_filter and status_filter != 'all':
            domain.append(('status', '=', status_filter))
        if search:
            domain.append(('employee_id.name', 'ilike', search))

        order_map = {
            'id': 'id', 'employee': 'employee_id', 'department': 'employee_id',
            'leave_type': 'leave_type', 'from': 'start_date', 'to': 'end_date',
            'days': 'total_days', 'status': 'status',
        }
        order_field = order_map.get(sort_by, 'create_date')
        order = '%s %s' % (order_field, 'asc' if sort_dir == 'asc' else 'desc')

        page = max(1, int(page))
        per_page = max(1, int(per_page))
        total = Application.search_count(domain)
        records = Application.search(domain, order=order, limit=per_page, offset=(page - 1) * per_page)
        status_labels = dict(Application._fields['status'].selection)

        rows = [{
            'id': a.id,
            'code': 'LV%04d' % a.id,
            'employee_name': a.employee_id.name or '',
            'department': a.employee_id.department_id.name or '-',
            'leave_type': a.leave_type,
            'start_date': a.start_date.strftime('%d %b %Y') if a.start_date else '',
            'end_date': a.end_date.strftime('%d %b %Y') if a.end_date else '',
            'total_days': a.total_days,
            'reason': a.reason or '-',
            'status': a.status,
            'status_label': status_labels.get(a.status, a.status),
            'actioned_by': a.actioned_by_id.name or '-',
        } for a in records]

        return {
            'rows': rows,
            'total': total,
            'page': page,
            'pages': max(1, -(-total // per_page)),
            'per_page': per_page,
        }

    @http.route('/kredily/leave_v2/decide', type='json', auth='user')
    def leave_v2_decide(self, application_id, decision):
        if decision not in ('approved', 'rejected'):
            return {'success': False, 'error': 'Invalid decision'}
        application = request.env['kredily.leave.application'].browse(int(application_id))
        if not application.exists():
            return {'success': False, 'error': 'Application not found'}
        error = application.action_decide(decision)
        return {'success': not error, 'error': error}

    @http.route('/kredily/leave_v2/approve_all', type='json', auth='user')
    def leave_v2_approve_all(self):
        approved, failed = 0, []
        for application in request.env['kredily.leave.application'].search([('status', '=', 'pending')]):
            if not application._can_be_actioned_by(request.env.user):
                continue
            error = application.action_decide('approved')
            if error:
                failed.append({'id': application.id, 'employee': application.employee_id.name, 'error': error})
            else:
                approved += 1
        return {'success': True, 'count': approved, 'failed': failed}

    # ── Onboarding: sheet reading, Kai assistant ─────────────────
    @staticmethod
    def _read_sheet(upload):
        """Read a .csv / .xlsx / .xls upload. Returns a list of dicts keyed by lower-cased header."""
        fname = (upload.filename or '').lower()
        data = upload.read()
        if fname.endswith('.csv'):
            matrix = list(csv.reader(io.StringIO(data.decode('utf-8-sig', errors='ignore'))))
        elif fname.endswith(('.xlsx', '.xls')):
            import xlrd
            sheet = xlrd.open_workbook(file_contents=data).sheet_by_index(0)
            matrix = []
            for i in range(sheet.nrows):
                matrix.append([
                    ('' if c in (None, '') else (str(int(c)) if isinstance(c, float) and c.is_integer() else str(c))).strip()
                    for c in sheet.row_values(i)])
        else:
            raise ValueError('Only .csv, .xlsx and .xls files are supported.')
        matrix = [r for r in matrix if any((c or '').strip() for c in r)]
        if not matrix:
            return []
        headers = [(h or '').strip().lower() for h in matrix[0]]
        return [{headers[i]: (row[i] if i < len(row) else '') for i in range(len(headers)) if headers[i]}
                for row in matrix[1:]]

    @staticmethod
    def _pick(row, *keys):
        for k in keys:
            v = (row.get(k) or '').strip()
            if v:
                return v
        return ''

    def _sheet_name(self, row):
        name = self._pick(row, 'name', 'employee name', 'full name', 'employee')
        if not name:
            name = ' '.join(x for x in (self._pick(row, 'first name', 'firstname'), self._pick(row, 'last name', 'lastname')) if x)
        return name

    @http.route('/kredily/onboarding/import_employees', type='http', auth='user', methods=['POST'], csrf=False)
    def onboarding_import_employees(self, **kwargs):
        upload = request.httprequest.files.get('file')
        result = {'created': 0, 'skipped': 0, 'errors': []}
        def respond():
            return request.make_response(json.dumps(result), headers=[('Content-Type', 'application/json')])
        if not upload or not upload.filename:
            result['errors'].append('No file received.')
            return respond()
        try:
            rows = self._read_sheet(upload)
        except ValueError as e:
            result['errors'].append(str(e))
            return respond()
        except Exception as e:
            _logger.exception('Onboarding sheet read failed')
            result['errors'].append('Could not read the file: %s' % str(e))
            return respond()
        if not rows or not any(self._sheet_name(r) for r in rows):
            result['errors'].append("The sheet needs a 'Name' column (or 'First Name' and 'Last Name').")
            return respond()
        try:
            # new hires may start inactive (pending approval), so look at inactive employees too
            Employee = request.env['hr.employee'].sudo().with_context(active_test=False)
            result['pending_approval'] = 0
            for row in rows:
                name = self._sheet_name(row)
                email = self._pick(row, 'email', 'official email id', 'official email', 'work email', 'work_email', 'email id')
                phone = self._pick(row, 'phone', 'mobile', 'contact number', 'phone number', 'mobile number', 'contact')
                if (not name or Employee.search([('name', '=ilike', name)], limit=1)
                        or self._employee_duplicate_messages(request.env, phone, email)):
                    result['skipped'] += 1
                    continue
                vals = {'name': name}
                if email:
                    vals['work_email'] = email
                if phone:
                    vals['mobile_phone'] = phone
                rec = Employee.create(vals)
                result['created'] += 1
                if not rec.active:
                    result['pending_approval'] += 1
        except Exception as e:
            _logger.exception('Onboarding import failed')
            result['errors'].append('Could not import the file: %s' % str(e))
        return respond()

    @http.route('/kredily/onboarding/salary_template', type='http', auth='user')
    def onboarding_salary_template(self, **kwargs):
        out = io.StringIO()
        w = csv.writer(out)
        w.writerow(['Employee ID', 'Employee Name', 'Monthly CTC', 'Basic', 'HRA', 'Special Allowance'])
        for e in request.env['hr.employee'].search([('active', '=', True)], order='name'):
            code = (e.barcode if 'barcode' in e._fields else '') or str(e.id)
            w.writerow([code, e.name, '', '', '', ''])
        return request.make_response(out.getvalue(), headers=[
            ('Content-Type', 'text/csv; charset=utf-8'),
            ('Content-Disposition', 'attachment; filename="kredily_salary_template.csv"')])

    @http.route('/kredily/onboarding/payroll_sheet', type='http', auth='user', methods=['POST'], csrf=False)
    def onboarding_payroll_sheet(self, **kwargs):
        """Preview only: match a payroll sheet to employees. Nothing is saved."""
        upload = request.httprequest.files.get('file')
        result = {'matched': 0, 'unmatched': [], 'rows': [], 'errors': []}
        def respond():
            return request.make_response(json.dumps(result), headers=[('Content-Type', 'application/json')])
        if not upload or not upload.filename:
            result['errors'].append('No file received.')
            return respond()
        try:
            rows = self._read_sheet(upload)
        except Exception as e:
            result['errors'].append(str(e))
            return respond()
        Employee = request.env['hr.employee']
        for row in rows:
            code = self._pick(row, 'employee id', 'id', 'emp id', 'employee code')
            name = self._sheet_name(row)
            emp = Employee
            if code and 'barcode' in Employee._fields:
                emp = Employee.search([('barcode', '=', code)], limit=1)
            if not emp and name:
                emp = Employee.search([('name', '=ilike', name)], limit=1)
            ctc = self._pick(row, 'monthly ctc', 'ctc', 'monthly salary', 'salary')
            if emp:
                result['matched'] += 1
                result['rows'].append({'name': emp.name, 'ctc': ctc})
            elif name or code:
                result['unmatched'].append(name or code)
        return respond()

    @staticmethod
    def _parse_people_text(text):
        """Rule-based parser for 'Add Sasi Kumar, sasi@acme.com' style messages."""
        text = re.sub(r'^\s*(please\s+)?(add|create|onboard|new employee)s?\b[:\s-]*', '', text or '', flags=re.I)
        chunks = [c for c in re.split(r'[;\n]+|\band\b(?=\s+[A-Z])', text) if c.strip()]
        people = []
        for chunk in chunks:
            email = (re.search(r'[\w.+-]+@[\w-]+(?:\.[\w-]+)+', chunk) or [None])[0] if re.search(r'@', chunk) else None
            phone = (re.search(r'(?<!\d)(\d{10})(?!\d)', chunk) or [None, None])[1] if re.search(r'\d{10}', chunk) else None
            rest = chunk
            for token in (email, phone):
                if token:
                    rest = rest.replace(token, ' ')
            name = re.sub(r'[,\|]+', ' ', rest)
            name = ' '.join(w for w in re.sub(r'[^A-Za-z .\'-]', ' ', name).split() if w)
            if not name:
                continue
            parts = name.split(' ', 1)
            people.append({'first': parts[0], 'last': parts[1] if len(parts) > 1 else '',
                           'email': email or '', 'phone': phone or '', 'department': '', 'designation': '', 'doj': ''})
        return people

    @http.route('/kredily/kai/status', type='json', auth='user')
    def kai_status(self):
        key = (request.env['ir.config_parameter'].sudo().get_param('kredily.anthropic_api_key') or '').strip()
        return {'ai_configured': bool(key), 'support_email': request.env.company.email or ''}

    # ── Kai: answers from the company's own records ───────────────
    def _setup_tasks(self):
        env = request.env
        data = env['kredily.payroll'].get_dashboard_data(refresh=False)
        total = data.get('total_employees') or 0
        missing_bank = data.get('missing_bank_count') or 0
        cfg = env['kredily.payroll.settings'].get_settings()
        n = lambda model: env[model].search_count([]) if model in env else 0
        devices, depts, desigs, locs = n('zk.device') + n('kredily.biometric.device'), n('hr.department'), n('hr.job'), n('hr.work.location')
        rules, hols, leaves = n('kredily.attendance.rule'), n('kredily.holiday'), n('kredily.leave.rule.type')
        pay_ok = bool(cfg.get('has_pf') and cfg.get('has_esi') and cfg.get('has_pt'))
        return [
            ('Connect biometric devices', devices > 0, 'KredSync is off' if not devices else '%d device(s) connected' % devices, 'attendance'),
            ('Add missing bank details', missing_bank == 0, '%d employees still need bank account information' % missing_bank, 'people'),
            ('Company profile and branding', bool(env.company.name), env.company.name or 'not set', 'journey'),
            ('Departments and designations', depts > 0 and desigs > 0, '%d departments, %d designations' % (depts, desigs), 'journey'),
            ('Work locations', locs > 0, '%d work locations' % locs, 'journey'),
            ('Import employee master', total > 0, 'All %d employees imported' % total, 'people'),
            ('Attendance rules', rules > 0, '%d attendance rules configured' % rules, 'attendance'),
            ('Holiday calendar', hols > 0, '%d holidays in the calendar' % hols, 'attendance'),
            ('Leave types', leaves > 0, '%d leave types set up' % leaves, 'leave'),
            ('Salary structures', pay_ok, 'configured' if pay_ok else 'PF, ESI and PT are not all configured', 'payroll'),
        ]

    def _kai_intents(self):
        """(regex, handler) pairs; each handler returns (text, actions)."""
        env = request.env

        def employees():
            n = env['hr.employee'].search_count([('active', '=', True)])
            return 'You have %d active employees.' % n, [{'label': 'Open employee directory', 'go': 'people'}]

        def setup():
            tasks = self._setup_tasks()
            done = [t for t in tasks if t[1]]
            left = [t for t in tasks if not t[1]]
            lines = ['Your setup is %d of %d tasks done.' % (len(done), len(tasks))]
            if left:
                lines.append("\nWhat's left:")
                lines += ['- %s: %s' % (t[0], t[2]) for t in left]
            if done:
                lines.append('\nAlready done:')
                lines += ['- %s' % t[2] for t in done]
            actions = [{'label': 'Open setup journey', 'go': 'journey'}]
            if left:
                actions.insert(0, {'label': 'Fix: ' + left[0][0], 'go': left[0][3]})
            return '\n'.join(lines), actions

        def attendance():
            s = self.dashboard_attendance_snapshot()
            names = lambda lst: ', '.join(x['name'] for x in lst[:6]) or 'none'
            return ('Today, %d of %d employees: %d absent (%s), %d late (%s), %d on leave (%s).' % (
                s['absent_count'], s['total_employees'], s['absent_count'], names(s['absent_list']),
                s['late_count'], names(s['late_list']), s['on_leave_count'], names(s['on_leave_list']))), \
                [{'label': 'Open attendance', 'go': 'attendance'}]

        def leave():
            n = env['kredily.leave.application'].search_count([('status', '=', 'pending')])
            return ('%d leave request(s) are waiting for approval.' % n if n else 'No leave requests are waiting for approval.'), \
                [{'label': 'Open leave approvals', 'go': 'leave'}]

        def payroll():
            cyc = self._last_cycle()
            data = env['kredily.payroll'].get_dashboard_data(refresh=False)
            lines = []
            if cyc:
                lines.append('Last processed cycle: %s, net payout ₹%s.' % (cyc['label'], '{:,}'.format(cyc['net'])))
            else:
                lines.append('No payroll cycle has been fully processed yet.')
            lines.append('Current cycle (%s): net ₹%s, %d entries pending.' % (
                data.get('period_label'), '{:,}'.format(int(data.get('net_pay') or 0)), data.get('pending_count') or 0))
            return '\n'.join(lines), [{'label': 'Open payroll', 'go': 'payroll'}]

        def compliance():
            c = self._compliance_data()
            lines = ['Compliance score: %d%%.' % c['score']]
            for a in c['areas']:
                if a['status'] not in ('compliant', 'not_assessed'):
                    lines.append('- %s: %s' % (a['area'], a['summary']))
            if len(lines) == 1:
                lines.append('All assessed areas are in order.')
            return '\n'.join(lines), [{'label': 'Open compliance', 'go': 'compliance'}]

        def hello():
            return ("Hi! I can tell you your employee count, setup status, who is absent today, pending leave, "
                    "payroll and compliance. You can also say \"Add Sasi Kumar, sasi@acme.com\"."), []

        return [
            (r"how many (employees|people|staff)|headcount|employee count|total employees|number of employees", employees),
            (r"setup|set up|what'?s left|whats left|left in|pending task|onboarding|remaining", setup),
            (r"absent|present today|late today|who is late|on leave today|attendance today|who.*(leave|absent)", attendance),
            (r"pending leave|leave request|leave approval|approvals?", leave),
            (r"payroll|net pay|salary cost|payslip", payroll),
            (r"compliance|\bpf\b|\besi\b|\btds\b|\bpan\b|\buan\b", compliance),
            (r"^\s*(hi|hello|hey|help)\b", hello),
        ]

    # ── Kai: "Talk to a human" = a Discuss chat with your Odoo admins ──────
    def _support_channel(self):
        env = request.env
        user = env.user
        Channel = env['discuss.channel'].sudo()
        name = 'Kai support: %s' % user.name
        channel = Channel.search([('name', '=', name)], limit=1)
        agents = env['res.users'].sudo().search([
            ('groups_id', 'in', env.ref('base.group_system').id), ('share', '=', False), ('id', '!=', user.id)])
        if not channel:
            partners = agents.mapped('partner_id') | user.partner_id
            channel = Channel.create({
                'name': name, 'channel_type': 'group',
                'channel_member_ids': [(0, 0, {'partner_id': pid}) for pid in partners.ids],
            })
        return channel, len(agents)

    @http.route('/kredily/kai/support/start', type='json', auth='user')
    def kai_support_start(self):
        channel, agents = self._support_channel()
        last = request.env['mail.message'].sudo().search(
            [('model', '=', 'discuss.channel'), ('res_id', '=', channel.id)], order='id desc', limit=1)
        return {'agents': agents, 'last_id': last.id or 0}

    @http.route('/kredily/kai/support/send', type='json', auth='user')
    def kai_support_send(self, message=''):
        message = (message or '').strip()
        if not message:
            return {'ok': False}
        channel, _agents = self._support_channel()
        msg = channel.message_post(
            body=message, message_type='comment', subtype_xmlid='mail.mt_comment',
            author_id=request.env.user.partner_id.id)
        return {'ok': True, 'id': msg.id}

    @http.route('/kredily/kai/support/poll', type='json', auth='user')
    def kai_support_poll(self, last_id=0):
        channel, _agents = self._support_channel()
        me = request.env.user.partner_id.id
        out, newest = [], int(last_id or 0)
        for m in request.env['mail.message'].sudo().search([
                ('model', '=', 'discuss.channel'), ('res_id', '=', channel.id), ('id', '>', int(last_id or 0))], order='id'):
            newest = max(newest, m.id)
            if m.author_id.id != me and m.message_type == 'comment':
                out.append({'id': m.id, 'author': m.author_id.name or 'Support', 'text': html2plaintext(m.body or '').strip()})
        return {'messages': out, 'last_id': newest}

    @staticmethod
    def _kai_faq(low):
        """General payroll / HR facts and how-tos that need no AI and no company data."""
        note = '\n\n(General information, check the current rules for your state or company.)'
        entries = [
            (r"(what is|explain|tell me about).*\b(pf|provident fund)\b|\bpf rate\b|pf contribution",
             "Provident Fund (PF): the employee contributes 12% of PF wages (basic + DA) and the employer matches 12% "
             "(8.33% goes to EPS, the rest to EPF, plus EDLI and admin charges). With the wage-ceiling policy, PF is "
             "calculated on at most ₹25,000 a month. Your payroll settings control this." + note, []),
            (r"(what is|explain|tell me about).*\besi\b|\besi rate\b|esi contribution",
             "ESI: the employee contributes 0.75% and the employer 3.25% of gross wages. It applies to employees "
             "earning up to ₹21,000 a month." + note, [{'label': 'Open compliance', 'go': 'compliance'}]),
            (r"professional tax|what is pt\b",
             "Professional tax is a state-level tax on salaried income, deducted monthly. Slabs and limits differ by state, "
             "so set your states in the payroll settings." + note, []),
            (r"gratuity",
             "Gratuity is payable after 5 years of continuous service: 15 days of last drawn basic (+DA) for each completed "
             "year, i.e. basic × 15 ÷ 26 × years of service, capped at ₹20 lakh." + note, []),
            (r"(what is|explain).*(tds|income tax)|how does tds work",
             "TDS on salary is deducted every month from the projected yearly tax of each employee under the chosen tax "
             "regime. It needs your company's TAN and each employee's PAN." + note,
             [{'label': 'Open compliance', 'go': 'compliance'}]),
            (r"how (do|can|to) .*(add|create|onboard).*(employee|people|staff)",
             "To add one person: go to People and click + Add Person. Enter First Name, Last Name, and an Email or "
             "Phone (one of the two is required). Click Next for optional details such as department, designation, "
             "manager and work location, then click Save.\n"
             "To add many: on People, click the upload icon (Import employees, CSV), or open Onboarding > AI Setup and "
             "upload an .xlsx or .csv file. The sheet needs a Name column, or First Name and Last Name. Email and "
             "Phone are optional. The import tells you how many were added and skipped. Anyone with the same name, "
             "phone or email as an existing employee is skipped.\n"
             "To add in chat: type, for example, \"Add Sasi Kumar, sasi@acme.com\". I will list them, then press Save "
             "Changes to save them.\n"
             "I will always show a card and wait for your confirmation before I change anything.",
             [{'label': 'Open People', 'go': 'people'}]),
            (r"how (do|can|to) .*run (the )?payroll",
             "Open Payroll, pick the cycle, then follow the steps: Pre-check, Inputs, Calculate, Approve and Disburse.",
             [{'label': 'Open payroll', 'go': 'payroll'}]),
        ]
        for pattern, text, actions in entries:
            if re.search(pattern, low):
                return {'reply': text, 'actions': actions}
        return None

    _KAI_MONTHS = {'jan': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'may': 5, 'jun': 6,
                   'jul': 7, 'aug': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dec': 12}

    def _kai_parse_dates(self, text):
        """Dates in the order written: 2026-12-10, 10-12-2026, 10/12/26, 10 Dec 2026, Dec 10."""
        today = fields.Date.context_today(request.env.user)
        found = []

        def add(pos, year, month, day):
            try:
                found.append((pos, datetime.date(int(year), int(month), int(day))))
            except (TypeError, ValueError):
                pass

        low = (text or '').lower()
        for m in re.finditer(r'\b(\d{4})-(\d{1,2})-(\d{1,2})\b', low):
            add(m.start(), m.group(1), m.group(2), m.group(3))
        for m in re.finditer(r'\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b', low):
            year = m.group(3)
            year = int(year) + 2000 if len(year) == 2 else int(year)
            add(m.start(), year, m.group(2), m.group(1))
        mon = r'(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*'
        for m in re.finditer(r'\b(\d{1,2})(?:st|nd|rd|th)?\s+%s\.?(?:\s+(\d{4}))?\b' % mon, low):
            add(m.start(), m.group(3) or today.year, self._KAI_MONTHS[m.group(2)], m.group(1))
        for m in re.finditer(r'\b%s\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b' % mon, low):
            add(m.start(), m.group(3) or today.year, self._KAI_MONTHS[m.group(1)], m.group(2))
        out = []
        for _pos, value in sorted(found, key=lambda t: t[0]):
            if value not in out:
                out.append(value)
        return out

    @staticmethod
    def _kai_hhmm(match):
        if not match:
            return ''
        hour, minute = int(match.group(1)), int(match.group(2))
        if hour > 23 or minute > 59:
            return None
        return '%02d:%02d' % (hour, minute)

    def _kai_leave_proposal(self, message, employee):
        env = request.env
        dates = self._kai_parse_dates(message)
        if not dates:
            return {'reply': 'Tell me the dates, for example "apply casual leave from 10-12-2026 to 12-12-2026".', 'actions': []}
        start, end = dates[0], dates[-1]
        if end < start:
            return {'reply': 'The end date is before the start date. Please check the dates.', 'actions': []}
        names = [r.name for r in env['kredily.leave.rule.type'].sudo().search([
            ('assigned_employee_ids', 'in', employee.id), ('disabled', '=', False)]) if r.name]
        low = message.lower()
        matched = [n for n in names if n.lower() in low]
        if matched:
            leave_type = matched[0]
        elif len(names) == 1:
            leave_type = names[0]
        else:
            return {'reply': 'Which leave type? Your options are: %s.' % (', '.join(names) or 'none assigned yet'),
                    'actions': []}
        Leave = env['kredily.leave.application'].sudo()
        rule = Leave._rule_type_for(employee, leave_type)
        days = Leave._count_days(rule, start, 'first_half', end, 'second_half')
        if days <= 0:
            return {'reply': 'Those dates have no leave days to count (weekends or holidays). Pick different dates.',
                    'actions': []}
        # Same checks the confirm step runs (balance, overlaps, limits), so the user hears it before confirming.
        error = Leave._validate(employee, rule, start, 'first_half', end, 'second_half', days)
        if error:
            return {'reply': error, 'actions': []}
        payload = {'kind': 'leave', 'leave_type': leave_type,
                   'start_date': start.isoformat(), 'end_date': end.isoformat()}
        text = 'I will apply %s from %s to %s (%g day%s). It goes to your manager for approval.' % (
            leave_type, start.strftime('%d %b %Y'), end.strftime('%d %b %Y'), days, '' if days == 1 else 's')
        return {'reply': text, 'actions': [{'label': 'Confirm & apply', 'confirm': {'payload': payload}}]}

    def _kai_regularise_proposal(self, message, employee):
        dates = self._kai_parse_dates(message)
        if not dates:
            return {'reply': 'Which attendance date? For example "regularise attendance for 10-12-2026 in 09:30 out 18:00".',
                    'actions': []}
        day = dates[0]
        low = message.lower()
        t_in = re.search(r'\bin\s*(?:time\s*)?(?:at\s*)?(\d{1,2})[:.](\d{2})\b', low)
        t_out = re.search(r'\bout\s*(?:time\s*)?(?:at\s*)?(\d{1,2})[:.](\d{2})\b', low)
        if not t_in and not t_out:
            return {'reply': 'Give the in time, the out time, or both, for example "in 09:30 out 18:00".', 'actions': []}
        in_time, out_time = self._kai_hhmm(t_in), self._kai_hhmm(t_out)
        if in_time is None or out_time is None:
            return {'reply': 'That time is not valid. Use 24-hour time, for example 09:30 or 18:00.', 'actions': []}
        limit_error = self._regularisation_limit_error(employee, [day])
        if limit_error:
            return {'reply': limit_error, 'actions': []}
        payload = {'kind': 'regularise', 'attendance_date': day.isoformat(), 'in': in_time, 'out': out_time}
        shown = ', '.join(filter(None, ['in %s' % in_time if in_time else '', 'out %s' % out_time if out_time else '']))
        text = 'I will send a regularisation request for %s (%s). Your manager will review it.' % (
            day.strftime('%d %b %Y'), shown)
        return {'reply': text, 'actions': [{'label': 'Confirm & send', 'confirm': {'payload': payload}}]}

    def _kai_payslip_answer(self, employee):
        regs = request.env['kredily.pay.register'].sudo().search([
            ('employee_id', '=', employee.id), ('payroll_status', '=', 'completed')])
        if not regs:
            return {'reply': 'No released payslip yet. Your payslip appears here once payroll for your month is completed.',
                    'actions': []}
        reg = regs.sorted(key=lambda r: r.payroll_id.period_start or datetime.date(1900, 1, 1), reverse=True)[0]
        reply = ('Your latest payslip is %s.\n- Gross: ₹%s\n- Net pay: ₹%s\n- Working days: %s' % (
            reg.payroll_id.name, '{:,.0f}'.format(reg.gross or 0), '{:,.0f}'.format(reg.net_pay or 0),
            reg.working_days or 0))
        return {'reply': reply, 'actions': [{'label': 'Open my profile', 'go': 'profile'}]}

    def _kai_attendance_history_answer(self):
        data = self.attendance_my_monthly_log()
        if data.get('error'):
            return {'reply': data['error'], 'actions': []}
        summary = data['summary']
        lines = ['This month so far: %d day(s) present.' % summary['present']]
        if summary['present']:
            lines[0] += ' Average %s per day.' % summary['avg_work']
        recent = [r for r in data['rows'] if r['status'] == 'Present'][:5]
        for r in recent:
            lines.append('- %s: in %s, out %s (%s)' % (r['date'], r['in_time'], r['out_time'], r['work_duration']))
        if not recent:
            lines.append('No attendance recorded this month yet.')
        return {'reply': '\n'.join(lines), 'actions': [{'label': 'Open attendance', 'go': 'attendance'}]}

    def _kai_leave_balance_answer(self, employee):
        env = request.env
        Ledger = env['kredily.leave.ledger'].sudo()
        rules = env['kredily.leave.rule.type'].sudo().search([
            ('assigned_employee_ids', 'in', employee.id), ('disabled', '=', False)], order='id asc')
        if not rules:
            return {'reply': 'No leave types are assigned to you yet.', 'actions': []}
        lines = ['Your leave balance:']
        for rule in rules:
            bal = Ledger.balance(employee, rule)
            lines.append('- %s: %g left of %g (used %g)' % (rule.name, bal['remaining'], bal['total'], bal['used']))
        return {'reply': '\n'.join(lines), 'actions': [{'label': 'Open my leave', 'go': 'leave'}]}

    def _kai_profile_proposal(self, message, employee):
        phone = re.search(r'\b(?:phone|mobile|contact number)\b[^\d]*(\d{10})\b', message, flags=re.I)
        if phone:
            number = phone.group(1)
            dup = self._employee_duplicate_messages(
                request.env, number, '', exclude_id=employee.id,
                phone_message='That mobile number is already used by another employee.', email_message='')
            if dup:
                return {'reply': ' '.join(dup), 'actions': []}
            payload = {'kind': 'profile_phone', 'mobile_phone': number}
            return {'reply': 'I will change your mobile number to %s. Confirm to save it.' % number,
                    'actions': [{'label': 'Confirm & save', 'confirm': {'payload': payload}}]}
        addr = re.search(r'\baddress\b\s*(?:to|as|:|is)?\s*(.+)$', message, flags=re.I)
        if addr:
            text = addr.group(1).strip().rstrip('.')
            pin = re.search(r'\b(\d{6})\b', text)
            if not pin:
                return {'reply': 'Please include the 6-digit pincode, for example "update my address to 12 MG Road, '
                                 'Bhopal, Madhya Pradesh 462001".', 'actions': []}
            text = (text[:pin.start()] + ' ' + text[pin.end():]).strip().rstrip(',').strip()
            parts = [p.strip() for p in text.split(',') if p.strip()]
            if len(parts) < 2:
                return {'reply': 'Please give the street, the city and the state, separated by commas, plus the pincode.',
                        'actions': []}
            if len(parts) >= 3:
                line1, city, state = ', '.join(parts[:-2]), parts[-2], parts[-1]
            else:
                line1, city, state = parts[0], parts[1], ''
            payload = {'kind': 'profile_address', 'line1': line1, 'city': city, 'state': state,
                       'pincode': pin.group(1)}
            shown = ', '.join(filter(None, [line1, city, state])) + ' - ' + pin.group(1)
            return {'reply': 'I will set your permanent address to: %s. Confirm to save it.' % shown,
                    'actions': [{'label': 'Confirm & save', 'confirm': {'payload': payload}}]}
        return {'reply': 'Tell me what to change, for example "update my address to 12 MG Road, Bhopal, Madhya Pradesh '
                         '462001" or "change my mobile to 9876543210".', 'actions': []}

    @http.route('/kredily/kai/confirm', type='json', auth='user')
    def kai_confirm(self, payload=None):
        """Runs an action the user confirmed in Kai. Always acts on the logged-in user's own employee record."""
        payload = payload or {}
        env = request.env
        employee = env.user.employee_id
        if not employee:
            return {'reply': 'No employee record is linked to your user, so I cannot act for you.'}
        kind = payload.get('kind')
        try:
            if kind == 'leave':
                leave_type = (payload.get('leave_type') or '').strip()
                start = fields.Date.to_date(payload.get('start_date'))
                end = fields.Date.to_date(payload.get('end_date'))
                if not start or not end:
                    return {'reply': 'The leave dates are missing. Please ask again.'}
                Leave = env['kredily.leave.application'].sudo()
                if not Leave._rule_type_for(employee, leave_type):
                    return {'reply': 'The leave type "%s" is not assigned to you.' % leave_type}
                res = Leave.apply({
                    'employee_id': employee.id, 'leave_type': leave_type,
                    'start_date': start, 'end_date': end,
                    'start_half': 'first_half', 'end_half': 'second_half',
                    'reason': 'Applied via Kai',
                })
                if not res.get('success'):
                    return {'reply': res.get('error') or 'The leave could not be applied.'}
                return {'reply': 'Leave applied: %s from %s to %s. It is pending with your manager.' % (
                    leave_type, start.strftime('%d %b %Y'), end.strftime('%d %b %Y'))}
            if kind == 'regularise':
                day = fields.Date.to_date(payload.get('attendance_date'))
                if not day:
                    return {'reply': 'The attendance date is missing. Please ask again.'}
                limit_error = self._regularisation_limit_error(employee, [day])
                if limit_error:
                    return {'reply': limit_error}
                in_time = payload.get('in') or ''
                out_time = payload.get('out') or ''
                if (in_time and not re.match(r'^\d{2}:\d{2}$', in_time)) or \
                        (out_time and not re.match(r'^\d{2}:\d{2}$', out_time)):
                    return {'reply': 'The times are not valid.'}
                env['kredily.regularisation.request'].create({
                    'employee_id': employee.id, 'attendance_date': day,
                    'requested_in_time': in_time, 'requested_out_time': out_time,
                    'reason': 'Requested via Kai',
                })
                return {'reply': 'Regularisation request sent for %s. Your manager will review it.' % day.strftime('%d %b %Y')}
            if kind == 'profile_phone':
                number = (payload.get('mobile_phone') or '').strip()
                if not re.match(r'^\d{10}$', number):
                    return {'reply': 'That mobile number is not valid.'}
                dup = self._employee_duplicate_messages(
                    env, number, '', exclude_id=employee.id,
                    phone_message='That mobile number is already used by another employee.', email_message='')
                if dup:
                    return {'reply': ' '.join(dup)}
                employee.sudo().write({'mobile_phone': number})
                return {'reply': 'Your mobile number is now %s.' % number}
            if kind == 'profile_address':
                line1 = (payload.get('line1') or '').strip()
                pincode = (payload.get('pincode') or '').strip()
                if not line1 or not re.match(r'^\d{6}$', pincode):
                    return {'reply': 'The address is incomplete. Please ask again with the pincode.'}
                employee.sudo().write({
                    'kredily_perm_address_line1': line1,
                    'kredily_perm_city': (payload.get('city') or '').strip() or False,
                    'kredily_perm_state': (payload.get('state') or '').strip() or False,
                    'kredily_perm_pincode': pincode,
                })
                return {'reply': 'Your permanent address has been updated.'}
        except (TypeError, ValueError):
            return {'reply': 'Something in that request was not valid. Please ask again.'}
        return {'reply': 'I could not tell what to confirm.'}

    # ── Kai live agent: Claude answers from the company's data and proposes actions ──
    _KAI_AGENT_MAX_STEPS = 5
    _KAI_SCREENS = ['people', 'attendance', 'leave', 'payroll', 'compliance', 'journey', 'profile']

    def _kai_is_admin(self):
        user = request.env.user
        return user.has_group('base.group_system') or user.has_group('hr.group_hr_manager')

    def _kai_agent_system(self):
        env = request.env
        today = fields.Date.context_today(env.user).strftime('%d %b %Y')
        role = 'an HR admin' if self._kai_is_admin() else 'an employee'
        return (
            "You are KAI, the assistant inside Kredily, the HR and payroll app of %s. You are talking to %s, "
            "who is %s. Today is %s.\n"
            "Rules:\n"
            "- Answer only from the results of your tools. Never invent names, numbers or dates. If a tool "
            "returns an error or no data, say so plainly.\n"
            "- You cannot change anything yourself. To apply leave, send an attendance regularisation, or change "
            "the user's mobile or address, call the matching propose_ tool. The app then shows the user a card "
            "to confirm. Tell the user what you proposed and that they must confirm it.\n"
            "- Dates you pass to tools are DD-MM-YYYY. Money is in rupees (₹) with Indian comma grouping.\n"
            "- Keep answers short and plain. Use short lists only when there are several items. No markdown tables.\n"
            "- Company-wide data is for HR admins only; if the tool says so, tell the user."
        ) % (env.company.name or 'your company', env.user.name or 'the user', role, today)

    def _kai_agent_tools(self):
        """Returns (tool schemas, handlers, collected_actions). Handlers run as the logged-in user."""
        env = request.env
        me = env.user.employee_id
        collected = []

        def admin_only(fn):
            def wrapped(args):
                if not self._kai_is_admin():
                    return {'error': 'Only HR admins can see company-wide data.'}
                return fn(args)
            return wrapped

        def headcount(args):
            return {'active_employees': env['hr.employee'].search_count([('active', '=', True)])}

        def attendance_today(args):
            s = self.dashboard_attendance_snapshot()
            names = lambda lst: [x['name'] for x in lst[:10]]
            return {'total_employees': s['total_employees'], 'absent_count': s['absent_count'],
                    'absent': names(s['absent_list']), 'late_count': s['late_count'], 'late': names(s['late_list']),
                    'on_leave_count': s['on_leave_count'], 'on_leave': names(s['on_leave_list'])}

        def pending_leave(args):
            return {'pending_leave_requests': env['kredily.leave.application'].search_count([('status', '=', 'pending')])}

        def payroll_summary(args):
            cyc = self._last_cycle()
            data = env['kredily.payroll'].get_dashboard_data(refresh=False)
            return {
                'last_completed_cycle': cyc and {'label': cyc['label'], 'net_pay': cyc['net']},
                'current_cycle': {'label': data.get('period_label'), 'net_pay': int(data.get('net_pay') or 0),
                                  'entries_pending': data.get('pending_count') or 0},
            }

        def compliance_status(args):
            c = self._compliance_data()
            return {'score_percent': c['score'],
                    'areas_needing_attention': [{'area': a['area'], 'status': a['status'], 'summary': a['summary']}
                                                for a in c['areas'] if a['status'] not in ('compliant', 'not_assessed')]}

        def setup_status(args):
            return {'tasks': [{'task': t[0], 'done': t[1], 'detail': t[2]} for t in self._setup_tasks()]}

        def find_employee(args):
            name = (args.get('name') or '').strip()
            if not name:
                return {'error': 'Give a name to search for.'}
            found = env['hr.employee'].search([('name', 'ilike', name)], limit=5)
            return {'matches': [{'name': e.name, 'department': e.department_id.name or '',
                                 'job_title': e.job_title or ''} for e in found]}

        def my_leave_balance(args):
            if not me:
                return {'error': 'No employee record is linked to your user.'}
            return {'text': self._kai_leave_balance_answer(me)['reply']}

        def my_latest_payslip(args):
            if not me:
                return {'error': 'No employee record is linked to your user.'}
            return {'text': self._kai_payslip_answer(me)['reply']}

        def my_attendance_this_month(args):
            return {'text': self._kai_attendance_history_answer()['reply']}

        def run_proposal(fn, build):
            def handler(args):
                if not me:
                    return {'error': 'No employee record is linked to your user, so I cannot make this change.'}
                res = fn(build(args), me)
                collected.extend(res.get('actions') or [])
                return {'result_for_user': res.get('reply')}
            return handler

        def open_screen(args):
            screen = args.get('screen')
            if screen not in self._KAI_SCREENS:
                return {'error': 'Unknown screen.'}
            collected.append({'label': 'Open ' + screen, 'go': screen})
            return {'result': 'Button added for the %s screen.' % screen}

        handlers = {
            'get_headcount': headcount,
            'get_attendance_today': admin_only(attendance_today),
            'get_pending_leave_requests': admin_only(pending_leave),
            'get_payroll_summary': admin_only(payroll_summary),
            'get_compliance_status': admin_only(compliance_status),
            'get_setup_status': admin_only(setup_status),
            'find_employee': find_employee,
            'get_my_leave_balance': my_leave_balance,
            'get_my_latest_payslip': my_latest_payslip,
            'get_my_attendance_this_month': my_attendance_this_month,
            'propose_leave': run_proposal(
                self._kai_leave_proposal,
                lambda a: 'apply %s leave from %s to %s' % (a.get('leave_type', ''), a.get('start_date', ''),
                                                             a.get('end_date', ''))),
            'propose_attendance_regularisation': run_proposal(
                self._kai_regularise_proposal,
                lambda a: 'regularise attendance for %s in %s out %s' % (
                    a.get('date', ''), a.get('in_time', ''), a.get('out_time', ''))),
            'propose_mobile_change': run_proposal(
                self._kai_profile_proposal, lambda a: 'change my mobile to %s' % a.get('mobile', '')),
            'propose_address_change': run_proposal(
                self._kai_profile_proposal, lambda a: 'update my address to %s' % a.get('address', '')),
            'open_screen': open_screen,
        }

        def obj(props, required=()):
            return {'type': 'object', 'properties': {k: {'type': 'string', 'description': d} for k, d in props.items()},
                    'required': list(required)}

        schemas = [
            {'name': 'get_headcount', 'description': 'Number of active employees in the company.',
             'input_schema': obj({})},
            {'name': 'get_attendance_today', 'description': 'Today: absent, late and on-leave employees (HR admins).',
             'input_schema': obj({})},
            {'name': 'get_pending_leave_requests', 'description': 'Leave requests waiting for approval (HR admins).',
             'input_schema': obj({})},
            {'name': 'get_payroll_summary', 'description': 'Last completed payroll cycle and the current cycle (HR admins).',
             'input_schema': obj({})},
            {'name': 'get_compliance_status', 'description': 'Compliance score and areas needing attention (HR admins).',
             'input_schema': obj({})},
            {'name': 'get_setup_status', 'description': 'Company setup tasks: which are done and what is left (HR admins).',
             'input_schema': obj({})},
            {'name': 'find_employee', 'description': 'Find employees by name (name, department, job title).',
             'input_schema': obj({'name': 'Full or partial name'}, ['name'])},
            {'name': 'get_my_leave_balance', 'description': 'The logged-in user\'s leave balances.',
             'input_schema': obj({})},
            {'name': 'get_my_latest_payslip', 'description': 'The logged-in user\'s latest released payslip summary.',
             'input_schema': obj({})},
            {'name': 'get_my_attendance_this_month', 'description': 'The logged-in user\'s attendance this month.',
             'input_schema': obj({})},
            {'name': 'propose_leave', 'description': 'Propose applying leave for the logged-in user. The user must confirm.',
             'input_schema': obj({'leave_type': 'Leave type name exactly as assigned to the user',
                                  'start_date': 'DD-MM-YYYY', 'end_date': 'DD-MM-YYYY'},
                                 ['leave_type', 'start_date', 'end_date'])},
            {'name': 'propose_attendance_regularisation',
             'description': 'Propose an attendance regularisation for the logged-in user. The user must confirm.',
             'input_schema': obj({'date': 'DD-MM-YYYY', 'in_time': 'HH:MM 24-hour, optional',
                                  'out_time': 'HH:MM 24-hour, optional'}, ['date'])},
            {'name': 'propose_mobile_change', 'description': 'Propose changing the logged-in user\'s mobile number.',
             'input_schema': obj({'mobile': '10-digit mobile number'}, ['mobile'])},
            {'name': 'propose_address_change',
             'description': 'Propose changing the logged-in user\'s permanent address. Must include the 6-digit pincode.',
             'input_schema': obj({'address': 'Street, city, state and pincode, comma separated'}, ['address'])},
            {'name': 'open_screen', 'description': 'Add a button that opens a screen in Kredily.',
             'input_schema': obj({'screen': 'One of: ' + ', '.join(self._KAI_SCREENS)}, ['screen'])},
        ]
        return schemas, handlers, collected

    def _kai_run_tool(self, handlers, name, args):
        handler = handlers.get(name)
        if not handler:
            return {'error': 'Unknown tool.'}
        try:
            return handler(args or {})
        except Exception as exc:
            _logger.exception('KAI tool %s failed', name)
            return {'error': 'That lookup failed: %s' % exc}

    @staticmethod
    def _kai_clean_history(history):
        """Keep the last turns as plain text, alternating user/assistant, starting with the user."""
        cleaned = []
        for item in (history or [])[-12:]:
            if not isinstance(item, dict):
                continue
            role, text = item.get('role'), (item.get('text') or '').strip()
            if role not in ('user', 'assistant') or not text:
                continue
            text = text[:2000]
            if cleaned and cleaned[-1]['role'] == role:
                cleaned[-1]['content'] += '\n' + text
            else:
                cleaned.append({'role': role, 'content': text})
        while cleaned and cleaned[0]['role'] != 'user':
            cleaned.pop(0)
        return cleaned

    @http.route('/kredily/kai/agent', type='json', auth='user')
    def kai_agent(self, message='', history=None):
        message = (message or '').strip()
        if not message:
            return {'reply': 'Ask me something, or use Quick Setup to add your people.', 'actions': []}
        claude = request.env['kredily.claude']
        if not claude._config()['key']:
            # No API key on this database: keep answering from the rule-based replies.
            return self.kai_chat(message=message)
        messages = self._kai_clean_history(history)
        if messages and messages[-1]['role'] == 'user':
            messages[-1]['content'] += '\n' + message
        else:
            messages.append({'role': 'user', 'content': message})
        schemas, handlers, collected = self._kai_agent_tools()
        system = self._kai_agent_system()
        reply_text = None
        for _ in range(self._KAI_AGENT_MAX_STEPS):
            data, err = claude.chat(system, messages, schemas)
            if err or not data:
                return self.kai_chat(message=message)
            blocks = data.get('content') or []
            messages.append({'role': 'assistant', 'content': blocks})
            if data.get('stop_reason') != 'tool_use':
                reply_text = ''.join(b.get('text', '') for b in blocks if b.get('type') == 'text').strip()
                break
            results = []
            for block in blocks:
                if block.get('type') == 'tool_use':
                    out = self._kai_run_tool(handlers, block.get('name'), block.get('input'))
                    results.append({'type': 'tool_result', 'tool_use_id': block.get('id'),
                                    'content': json.dumps(out, default=str)[:4000]})
            messages.append({'role': 'user', 'content': results})
        if not reply_text:
            reply_text = 'I could not finish that. Please try a shorter question.'
        return {'reply': reply_text, 'actions': collected}

    @http.route('/kredily/kai/chat', type='json', auth='user')
    def kai_chat(self, message=''):
        message = (message or '').strip()
        if not message:
            return {'reply': 'Ask me something, or use Quick Setup to add your people.'}
        if re.match(r'^\s*(please\s+)?(add|create|onboard)\b', message, flags=re.I):
            people = self._parse_people_text(message)
            if people:
                return {'reply': 'Added %d %s to the overview. Review them, then press Save Changes.'
                        % (len(people), 'person' if len(people) == 1 else 'people'), 'people': people}
        low = message.lower()
        if re.search(r'\b(apply|take|book|request)\s+(?:for\s+)?(?:(?:a|my)\s+)?(?:[a-z]+\s+){0,4}?leave\b', low):
            employee = request.env.user.employee_id
            if not employee:
                return {'reply': 'No employee record is linked to your user, so I cannot apply leave for you.'}
            return self._kai_leave_proposal(message, employee)
        if re.search(r'\bregulari[sz](e|ation)\b', low):
            employee = request.env.user.employee_id
            if not employee:
                return {'reply': 'No employee record is linked to your user, so I cannot regularise for you.'}
            return self._kai_regularise_proposal(message, employee)
        if re.search(r'\bleaves?\b.*\bbalance\b|\bbalance\b.*\bleaves?\b|\b(casual|sick|earned)\s+leaves?\b|how many (leaves?|leave days)', low):
            employee = request.env.user.employee_id
            if not employee:
                return {'reply': 'No employee record is linked to your user.'}
            return self._kai_leave_balance_answer(employee)
        if re.search(r'\b(update|change|set|edit)\b.*\b(address|phone|mobile|contact number)\b', low):
            employee = request.env.user.employee_id
            if not employee:
                return {'reply': 'No employee record is linked to your user, so I cannot update your profile.'}
            return self._kai_profile_proposal(message, employee)
        if re.search(r'\bpay\s?slip\b|\bsalary slip\b|\bmy salary\b|\blast salary\b', low):
            employee = request.env.user.employee_id
            if not employee:
                return {'reply': 'No employee record is linked to your user.'}
            return self._kai_payslip_answer(employee)
        if re.search(r'\bmy attendance\b|\battendance history\b|\bdays present\b|\bpresent days\b', low) and 'today' not in low:
            return self._kai_attendance_history_answer()
        nav = re.match(r"^\s*(please\s+)?(open|go to|take me to|show me|show)\s+(the\s+)?(.+)$", low)
        if nav:
            for pat, label, go in [
                    (r'employee|people|directory', 'the employee directory', 'people'),
                    (r'attendance', 'attendance', 'attendance'), (r'leave', 'leave', 'leave'),
                    (r'payroll|payslip', 'payroll', 'payroll'), (r'compliance', 'compliance', 'compliance'),
                    (r'setup|onboarding|journey', 'the setup journey', 'journey'), (r'profile', 'your profile', 'profile')]:
                if re.search(pat, nav.group(4)):
                    return {'reply': 'Opening %s.' % label,
                            'actions': [{'label': 'Open ' + label, 'go': go, 'auto': True}]}
        faq = self._kai_faq(low)
        if faq:
            return faq
        parts, actions = [], []
        for pattern, handler in self._kai_intents():
            if re.search(pattern, low):
                try:
                    text, acts = handler()
                except Exception:
                    _logger.exception('Kai intent failed')
                    continue
                parts.append(text)
                for a in acts:
                    if a not in actions:
                        actions.append(a)
        if parts:
            return {'reply': '\n\n'.join(parts), 'actions': actions[:3]}
        # Only Kredily topics: anything else gets a short scope reply (with or without AI)
        if not re.search(
                r"^\s*(hi|hello|hey|thanks|thank you|help)\b|kredily|employee|people|staff|team|leave|attendance|"
                r"present|absent|late|payroll|payslip|salary|salaries|\bpf\b|\besi\b|\bpt\b|tds|\btax\b|gratuity|"
                r"compliance|expense|claim|timesheet|holiday|letter|profile|setup|set up|onboard|\badd\b|insurance|"
                r"voucher|reward|performance|headcount|birthday|anniversary|pending|approve|shift|bonus|loan|hold|"
                r"cycle|invoice|company|policy", low):
            return {'reply': "I can only help with Kredily: employees, attendance, leave, payroll, compliance, "
                             "expenses and setup. Try asking about one of those.", 'actions': []}
        # Open-ended question: AI (if a key is set) with a snapshot of the company's numbers
        snapshot = {}
        try:
            data = request.env['kredily.payroll'].get_dashboard_data(refresh=False)
            tasks = self._setup_tasks()
            snapshot = {
                'employees': data.get('total_employees'),
                'setup_done': '%d/%d' % (len([t for t in tasks if t[1]]), len(tasks)),
                'setup_left': [t[0] for t in tasks if not t[1]],
                'compliance_score': self._compliance_data()['score'],
            }
        except Exception:
            _logger.exception('Kai snapshot failed')
        text, err = request.env['kredily.claude'].ask(
            "You are KAI, an HR and payroll assistant inside Kredily for an Indian company. "
            "Answer briefly in plain text. Use only the JSON snapshot for company figures; "
            "if the answer is not in it, say you don't have that data. Never invent numbers. "
            "Only answer questions about Kredily, HR, payroll, compliance and this company's data. "
            "For anything else, say you can only help with Kredily.",
            json.dumps({'question': message, 'snapshot': snapshot}, default=str), max_tokens=300)
        if text:
            return {'reply': text}
        if err == 'not_configured':
            return {'reply': "I can answer questions about your employee count, setup status, who is absent today, "
                             "pending leave, payroll and compliance from your own records. For other questions, "
                             "an admin needs to connect Kai's AI (system parameter kredily.anthropic_api_key). "
                             "You can also tell me who to add, e.g. \"Add Sasi Kumar, sasi@acme.com\"."}
        return {'reply': "I couldn't reach the AI service just now. Please try again in a moment."}

    @http.route('/kredily/kai/feedback', type='json', auth='user')
    def kai_feedback(self, rating='', question='', answer=''):
        """Thumbs up/down on a Kai answer, kept in Settings > Technical > Logging."""
        request.env['ir.logging'].sudo().create({
            'name': 'kredily.kai.feedback', 'type': 'server', 'level': 'INFO',
            'dbname': request.env.cr.dbname, 'path': 'kredily/kai', 'line': '0', 'func': 'feedback',
            'message': 'rating=%s | question=%s | answer=%s' % (rating, (question or '')[:300], (answer or '')[:600]),
        })
        return {'ok': True}

    @http.route('/kredily/onboarding/save_people', type='json', auth='user')
    def onboarding_save_people(self, rows=None):
        # new hires may start inactive (pending approval), so look at inactive employees too
        Employee = request.env['hr.employee'].with_context(active_test=False)
        created, skipped, pending = 0, 0, 0
        for r in rows or []:
            name = ' '.join(x for x in ((r.get('first') or '').strip(), (r.get('last') or '').strip()) if x)
            if (not name or Employee.search([('name', '=ilike', name)], limit=1)
                    or self._employee_duplicate_messages(request.env, (r.get('phone') or '').strip(), (r.get('email') or '').strip())):
                skipped += 1
                continue
            vals = {'name': name}
            if (r.get('email') or '').strip():
                vals['work_email'] = r['email'].strip()
            if (r.get('phone') or '').strip():
                vals['mobile_phone'] = r['phone'].strip()
            dept = (r.get('department') or '').strip()
            if dept:
                d = request.env['hr.department'].search([('name', '=ilike', dept)], limit=1)
                if d:
                    vals['department_id'] = d.id
            desig = (r.get('designation') or '').strip()
            if desig:
                j = request.env['hr.job'].search([('name', '=ilike', desig)], limit=1)
                if j:
                    vals['job_id'] = j.id
            doj = (r.get('doj') or '').strip()
            if doj and 'kredily_date_of_joining' in Employee._fields:
                try:
                    vals['kredily_date_of_joining'] = datetime.datetime.strptime(doj, '%Y-%m-%d').date()
                except ValueError:
                    pass
            rec = Employee.create(vals)
            created += 1
            if not rec.active:
                pending += 1
        return {'created': created, 'skipped': skipped, 'pending_approval': pending}

    @http.route('/kredily/onboarding/meta', type='json', auth='user')
    def onboarding_meta(self):
        """Setup prizes only apply to new signups (company created in the last 30 days)."""
        company = request.env.company
        created = company.create_date.date() if company.create_date else None
        today = fields.Date.context_today(request.env.user)
        return {'is_new_signup': bool(created and (today - created).days <= 30)}

    @http.route('/kredily/setup/payroll_settings/get', type='json', auth='user')
    def payroll_settings_get(self):
        return request.env['kredily.payroll.settings'].get_settings()

    @http.route('/kredily/setup/payroll_settings/save', type='json', auth='user')
    def payroll_settings_save(self, vals):
        Settings = request.env['kredily.payroll.settings']
        before = Settings.get_settings()
        result = Settings.save_settings(vals)
        self._log_activity('Update Payroll Settings')
        after = Settings.get_settings()
        Audit = request.env['kredily.compliance.audit.log']
        changed = lambda keys: any(before.get(k) != after.get(k) for k in keys)
        if changed(['pf_ceiling']):
            Audit.record('PF Wage Ceiling Change', 1)
        if changed(['has_pf', 'employee_contribution', 'pf_in_ctc', 'pf_edli_in_ctc', 'pf_effective_date']):
            Audit.record('PF Settings Change', 1)
        if changed(['has_esi', 'esi_in_ctc', 'esi_wage_based', 'esi_effective_date']):
            Audit.record('ESI Settings Change', 1)
        return result

    # ── Adhoc ──────────────────────────────────────────────────
    @http.route('/kredily/adhoc/list', type='json', auth='user')
    def adhoc_list(self, payroll_id):
        return request.env['kredily.adhoc'].get_adhoc_list(payroll_id)

    @http.route('/kredily/adhoc/create', type='json', auth='user')
    def adhoc_create(self, vals):
        result = request.env['kredily.adhoc'].create_adhoc(vals)
        self._log_activity('Create Adhoc Payment')
        return result

    @http.route('/kredily/adhoc/update', type='json', auth='user')
    def adhoc_update(self, record_id, vals):
        return request.env['kredily.adhoc'].update_adhoc(record_id, vals)

    @http.route('/kredily/adhoc/delete', type='json', auth='user')
    def adhoc_delete(self, record_id):
        return request.env['kredily.adhoc'].delete_adhoc(record_id)

    @http.route('/kredily/adhoc/copy_from_previous', type='json', auth='user')
    def adhoc_copy_from_previous(self, payroll_id):
        return request.env['kredily.adhoc'].copy_from_previous_month(payroll_id)

    # ── Holiday ────────────────────────────────────────────────
    @http.route('/kredily/holiday/list', type='json', auth='user')
    def holiday_list(self):
        return request.env['kredily.holiday'].get_holiday_list()

    @http.route('/kredily/holiday/my_location', type='json', auth='user')
    def holiday_my_location(self):
        emp = request.env.user.employee_id
        return emp.work_location_id.name if emp and emp.work_location_id else ''

    @http.route('/kredily/holiday/create', type='json', auth='user')
    def holiday_create(self, vals):
        result = request.env['kredily.holiday'].create_holiday(vals)
        self._log_activity('Create Holiday')
        return result

    @http.route('/kredily/holiday/update', type='json', auth='user')
    def holiday_update(self, record_id, vals):
        return request.env['kredily.holiday'].update_holiday(record_id, vals)

    @http.route('/kredily/holiday/delete', type='json', auth='user')
    def holiday_delete(self, record_id):
        return request.env['kredily.holiday'].delete_holiday(record_id)

    # ── Letter AI ──────────────────────────────────────────────
    @http.route('/kredily/letter/types', type='json', auth='user')
    def letter_types(self):
        return request.env['kredily.letter.template'].get_letter_types()

    @http.route('/kredily/letter/templates/list', type='json', auth='user')
    def letter_templates_list(self, letter_type=None):
        return request.env['kredily.letter.template'].get_templates(letter_type)

    @http.route('/kredily/letter/templates/create', type='json', auth='user')
    def letter_templates_create(self, vals):
        return request.env['kredily.letter.template'].create_template(vals)

    @http.route('/kredily/letter/templates/update', type='json', auth='user')
    def letter_templates_update(self, record_id, vals):
        return request.env['kredily.letter.template'].update_template(record_id, vals)

    @http.route('/kredily/letter/templates/delete', type='json', auth='user')
    def letter_templates_delete(self, record_id):
        return request.env['kredily.letter.template'].delete_template(record_id)

    @http.route('/kredily/letter/generate', type='json', auth='user')
    def letter_generate(self, vals):
        result = request.env['kredily.letter.request'].generate_letters(vals)
        self._log_activity('Generate Letter')
        return result

    @http.route('/kredily/letter/preview_pdf', type='json', auth='user')
    def letter_preview_pdf(self, body_html, employee_id=None):
        env = request.env
        employee = env['hr.employee'].browse(int(employee_id)) if employee_id else env['hr.employee']
        if not employee.exists():
            employee = env['hr.employee'].search([], limit=1)
        if not employee:
            return {'error': 'No employees exist to preview with.'}
        Request = env['kredily.letter.request']
        rendered = Request._render(body_html, employee)
        # A .new() record is in-memory only (never written to the DB) but
        # still resolves relations like employee_id/company_id normally, so
        # the existing PDF builder can be reused as-is for a pure preview.
        preview_rec = Request.new({'employee_id': employee.id})
        pdf_bytes = preview_rec._generate_pdf(rendered)
        return {'pdf_data': base64.b64encode(pdf_bytes).decode('ascii')}

    @staticmethod
    def _letter_type_choices(Req):
        sel = Req._fields['letter_type'].selection
        return sel(Req) if callable(sel) else sel

    @staticmethod
    def _letter_row(rec):
        d = rec._to_dict()
        d['reason'] = rec.reason or ''
        d['status'] = 'Released' if rec.released else 'Requested'
        return d

    @http.route('/kredily/letter/my_requests', type='json', auth='user')
    def letter_my_requests(self):
        employee = request.env.user.employee_id
        Req = request.env['kredily.letter.request'].sudo()
        types = [{'id': k, 'label': v} for k, v in self._letter_type_choices(Req)]
        if not employee:
            return {'rows': [], 'types': types}
        recs = Req.search([('employee_id', '=', employee.id)], order='id desc')
        return {'rows': [self._letter_row(r) for r in recs], 'types': types}

    @http.route('/kredily/letter/my_requests/create', type='json', auth='user')
    def letter_my_requests_create(self, letter_type, reason=''):
        employee = request.env.user.employee_id
        if not employee:
            return {'error': 'No employee record linked to this user.'}
        Req = request.env['kredily.letter.request'].sudo()
        valid = [k for k, _ in self._letter_type_choices(Req)]
        if letter_type not in valid:
            return {'error': 'Please choose a valid letter type.'}
        rec = Req.create({'employee_id': employee.id, 'letter_type': letter_type, 'reason': (reason or '').strip()})
        return {'ok': True, 'row': self._letter_row(rec)}

    @http.route('/kredily/letter/team_requests', type='json', auth='user')
    def letter_team_requests(self):
        employee = request.env.user.employee_id
        if not employee:
            return {'rows': []}
        team = request.env['hr.employee'].sudo().search([('parent_id', '=', employee.id)])
        recs = request.env['kredily.letter.request'].sudo().search([('employee_id', 'in', team.ids)], order='id desc')
        return {'rows': [self._letter_row(r) for r in recs]}

    @http.route('/kredily/letter/my_pdf', type='http', auth='user', methods=['GET'], csrf=False)
    def letter_my_pdf(self, record_id, **kwargs):
        me = request.env.user.employee_id
        rec = request.env['kredily.letter.request'].sudo().browse(int(record_id))
        if not rec.exists() or not rec.released or not rec.pdf_data:
            return request.make_response('Letter not available.', status=404)
        allowed = bool(me) and (rec.employee_id.id == me.id or rec.employee_id.parent_id.id == me.id)
        if not allowed:
            return request.make_response('Not allowed.', status=403)
        pdf_bytes = base64.b64decode(rec.pdf_data)
        filename = rec.pdf_filename or f'Letter_{rec.id}.pdf'
        return request.make_response(
            pdf_bytes,
            headers=[
                ('Content-Type', 'application/pdf'),
                ('Content-Disposition', f'attachment; filename="{filename}"'),
            ]
        )

    def _letter_team_scope(self, employee):
        # Direct reports first (same as before). If the user has none, fall back to
        # every active employee except themselves, the same way Letter Studio lets HR
        # pick any employee for a letter.
        Emp = request.env['hr.employee'].sudo()
        team = Emp.search([('parent_id', '=', employee.id)], order='name asc')
        if not team:
            team = Emp.search([('active', '=', True), ('id', '!=', employee.id)], order='name asc')
        return team

    @http.route('/kredily/letter/team_members', type='json', auth='user')
    def letter_team_members(self):
        employee = request.env.user.employee_id
        if not employee:
            return {'rows': []}
        team = self._letter_team_scope(employee)
        return {'rows': [{'id': e.id, 'name': e.name} for e in team]}

    @http.route('/kredily/letter/team_request/create', type='json', auth='user')
    def letter_team_request_create(self, member_id, letter_type, reason=''):
        employee = request.env.user.employee_id
        if not employee:
            return {'error': 'No employee record linked to this user.'}
        member = request.env['hr.employee'].sudo().browse(int(member_id)).exists()
        if not member or member not in self._letter_team_scope(employee):
            return {'error': 'You can only request letters for your team members.'}
        Req = request.env['kredily.letter.request'].sudo()
        valid = [k for k, _ in self._letter_type_choices(Req)]
        if letter_type not in valid:
            return {'error': 'Please choose a valid letter type.'}
        rec = Req.create({'employee_id': member.id, 'letter_type': letter_type, 'reason': (reason or '').strip()})
        return {'ok': True, 'row': self._letter_row(rec)}

    @http.route('/kredily/letter/requests/list', type='json', auth='user')
    def letter_requests_list(self):
        return request.env['kredily.letter.request'].get_letter_requests()

    @http.route('/kredily/letter/requests/delete', type='json', auth='user')
    def letter_requests_delete(self, record_id):
        return request.env['kredily.letter.request'].delete_letter_request(record_id)

    @http.route('/kredily/letter/requests/release', type='json', auth='user')
    def letter_requests_release(self, record_id):
        return request.env['kredily.letter.request'].release_letter_request(record_id)

    @http.route('/kredily/letter/pdf', type='http', auth='user', methods=['GET'], csrf=False)
    def letter_pdf(self, record_id, inline=None, **kwargs):
        rec = request.env['kredily.letter.request'].browse(int(record_id))
        if not rec.exists() or not rec.pdf_data:
            return request.make_response('Letter not available.', status=404)
        pdf_bytes = base64.b64decode(rec.pdf_data)
        filename = rec.pdf_filename or f'Letter_{rec.id}.pdf'
        disposition = 'inline' if inline else 'attachment'
        return request.make_response(
            pdf_bytes,
            headers=[
                ('Content-Type', 'application/pdf'),
                ('Content-Disposition', f'{disposition}; filename="{filename}"'),
            ]
        )

    @http.route('/kredily/variable/list', type='json', auth='user')
    def variable_list(self, payroll_id):
        return []

    # ── Attendance / Leave / Overtime ──────────────────────────
    @staticmethod
    def _haversine_m(lat1, lon1, lat2, lon2):
        import math
        p1, p2 = math.radians(lat1), math.radians(lat2)
        dp, dl = p2 - p1, math.radians(lon2 - lon1)
        a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
        return 6371000 * 2 * math.asin(math.sqrt(a))

    def _clock_requirements(self, employee):
        """What the employee's attendance rule asks for when clocking in/out."""
        rule = employee.kredily_attendance_rule_id
        if not rule:
            return {'ask_selfie': True, 'geo_required': False}
        loc = rule.geo_location_id
        return {
            'ask_selfie': bool(rule.selfie_attendance_enabled),
            'geo_required': bool(rule.geo_fencing_enabled and loc and (loc.latitude or loc.longitude)),
        }

    def _clock_rule_error(self, employee, photo=None, latitude=None, longitude=None):
        """Return a message when the clock action breaks the employee's attendance rule, else None."""
        import ipaddress
        rule = employee.kredily_attendance_rule_id
        if not rule:
            return None
        if rule.clock_device == 'mobile' and not rule.web_clock_enabled:
            return 'Web clock is not enabled in your attendance rule. Please use the mobile app.'
        if rule.selfie_attendance_enabled and not photo:
            return 'A selfie is required to clock in or out under your attendance rule.'
        if rule.ip_restriction_enabled:
            entries = [e.strip() for e in re.split(r'[\s,;]+', rule.allowed_ips or '') if e.strip()]
            if entries:
                try:
                    client = ipaddress.ip_address(request.httprequest.remote_addr or '')
                except ValueError:
                    return 'Could not verify your IP address.'
                allowed = False
                for entry in entries:
                    try:
                        if client in ipaddress.ip_network(entry, strict=False):
                            allowed = True
                            break
                    except ValueError:
                        continue
                if not allowed:
                    return 'You can only clock in or out from an approved office network.'
        if rule.geo_fencing_enabled and rule.geo_location_id:
            loc = rule.geo_location_id
            if loc.latitude or loc.longitude:
                try:
                    lat, lng = float(latitude), float(longitude)
                except (TypeError, ValueError):
                    return 'Location access is required to clock in or out under your attendance rule.'
                radius = rule.attendance_radius or 50
                dist = self._haversine_m(lat, lng, loc.latitude, loc.longitude)
                if dist > radius:
                    return 'You are %d m from %s. You must be within %d m to clock in or out.' % (round(dist), loc.name, radius)
        return None

    def _office_hours_label(self, employee=None):
        """'10:30 AM – 07:00 PM' from the employee's attendance rule (else the first rule)."""
        rule = employee.kredily_attendance_rule_id if employee else False
        if not rule:
            rule = request.env['kredily.attendance.rule'].search([], order='id', limit=1)
        if rule and rule.in_time and rule.out_time:
            return '%s \u2013 %s' % (rule.in_time, rule.out_time)
        return ''

    # After clocking in, the employee can only clock out once this many seconds have passed
    # (the original Kredily starts a 1-minute timer on clock-in).
    CLOCK_OUT_LOCK_SECONDS = 60

    def _clock_lock_left(self, open_att):
        """Seconds still to wait before this open attendance can be clocked out (0 = free)."""
        if not open_att:
            return 0
        elapsed = (fields.Datetime.now() - open_att.check_in).total_seconds()
        return max(0, int(self.CLOCK_OUT_LOCK_SECONDS - elapsed + 0.999))

    @http.route('/kredily/attendance/clock_status', type='json', auth='user')
    def attendance_clock_status(self):
        employee = request.env.user.employee_id
        office_hours = self._office_hours_label(employee)
        if not employee:
            return {'error': 'No employee record linked to this user.', 'office_hours': office_hours}
        open_att = request.env['hr.attendance'].search([
            ('employee_id', '=', employee.id), ('check_out', '=', False),
        ], limit=1)
        requirements = self._clock_requirements(employee)
        if open_att:
            return {'checked_in': True, 'check_in_iso': open_att.check_in.isoformat() + 'Z',
                    'requirements': requirements, 'office_hours': office_hours,
                    'lock_seconds': self._clock_lock_left(open_att)}
        return {'checked_in': False, 'check_in_iso': None, 'requirements': requirements,
                'office_hours': office_hours}

    @http.route('/kredily/attendance/clock_toggle', type='json', auth='user')
    def attendance_clock_toggle(self, photo=None, latitude=None, longitude=None):
        employee = request.env.user.employee_id
        if not employee:
            return {'error': 'No employee record linked to this user.'}
        rule_error = self._clock_rule_error(employee, photo, latitude, longitude)
        if rule_error:
            return {'error': rule_error}
        Attendance = request.env['hr.attendance']
        open_att = Attendance.search([
            ('employee_id', '=', employee.id), ('check_out', '=', False),
        ], limit=1)
        if open_att:
            lock_left = self._clock_lock_left(open_att)
            if lock_left:
                return {'error': 'You can clock out after 1 minute. Please wait %d more second%s.' % (
                    lock_left, '' if lock_left == 1 else 's'), 'lock_seconds': lock_left}
            vals = {'check_out': fields.Datetime.now()}
            if photo:
                vals['kredily_check_out_selfie'] = photo
            open_att.write(vals)
            return {'checked_in': False, 'time': fields.Datetime.context_timestamp(open_att, open_att.check_out).strftime('%I:%M %p')}
        vals = {'employee_id': employee.id, 'check_in': fields.Datetime.now()}
        if photo:
            vals['kredily_check_in_selfie'] = photo
        new_att = Attendance.create(vals)
        return {
            'checked_in': True,
            'time': fields.Datetime.context_timestamp(new_att, new_att.check_in).strftime('%I:%M %p'),
            'check_in_iso': new_att.check_in.isoformat() + 'Z',
            'lock_seconds': self.CLOCK_OUT_LOCK_SECONDS,
        }

    @http.route('/kredily/attendance/my_daily_log', type='json', auth='user')
    def attendance_my_daily_log(self, date=None):
        employee = request.env.user.employee_id
        if not employee:
            return {'error': 'No employee record linked to this user.'}
        day = fields.Date.from_string(date) if date else fields.Date.context_today(request.env.user)
        start = fields.Datetime.to_datetime(day)
        end = start + datetime.timedelta(days=1)
        atts = request.env['hr.attendance'].search([
            ('employee_id', '=', employee.id),
            ('check_in', '>=', start), ('check_in', '<', end),
        ], order='check_in asc')
        rows = []
        total_seconds = 0.0
        for att in atts:
            ci = fields.Datetime.context_timestamp(att, att.check_in)
            rows.append({'time': ci.strftime('%I:%M %p'), 'type': 'IN', 'has_selfie': bool(att.kredily_check_in_selfie)})
            if att.check_out:
                co = fields.Datetime.context_timestamp(att, att.check_out)
                rows.append({'time': co.strftime('%I:%M %p'), 'type': 'OUT', 'has_selfie': bool(att.kredily_check_out_selfie)})
                total_seconds += (att.check_out - att.check_in).total_seconds()
            else:
                total_seconds += (fields.Datetime.now() - att.check_in).total_seconds()
        h, m = int(total_seconds // 3600), int((total_seconds % 3600) // 60)
        return {
            'rows': rows,
            'first_punch': rows[0]['time'] if rows else None,
            'last_punch': rows[-1]['time'] if len(rows) > 1 else None,
            'work_duration': ('%dh %02dm' % (h, m)) if rows else None,
            'anomalies': 0,
        }

    @http.route('/kredily/attendance/my_monthly_log', type='json', auth='user')
    def attendance_my_monthly_log(self, date_from=None, date_to=None):
        employee = request.env.user.employee_id
        if not employee:
            return {'error': 'No employee record linked to this user.'}
        today = fields.Date.context_today(request.env.user)
        d_from = fields.Date.from_string(date_from) if date_from else today.replace(day=1)
        d_to = fields.Date.from_string(date_to) if date_to else today
        rows = []
        present_count = 0
        total_seconds = 0.0
        cur = d_to
        while cur >= d_from:
            start = fields.Datetime.to_datetime(cur)
            end = start + datetime.timedelta(days=1)
            atts = request.env['hr.attendance'].search([
                ('employee_id', '=', employee.id),
                ('check_in', '>=', start), ('check_in', '<', end),
            ], order='check_in asc')
            if atts:
                first, last = atts[0], atts[-1]
                day_seconds = sum(
                    ((a.check_out or fields.Datetime.now()) - a.check_in).total_seconds() for a in atts
                )
                total_seconds += day_seconds
                present_count += 1
                h, m = int(day_seconds // 3600), int((day_seconds % 3600) // 60)
                rows.append({
                    'date': cur.strftime('%-d %b'), 'iso': cur.isoformat(),
                    'status': 'Present',
                    'in_time': fields.Datetime.context_timestamp(first, first.check_in).strftime('%I:%M %p'),
                    'out_time': fields.Datetime.context_timestamp(last, last.check_out).strftime('%I:%M %p') if last.check_out else '—',
                    'work_duration': '%dh %02dm' % (h, m),
                    'overtime_duration': '—',
                    'break_duration': '—',
                })
            else:
                rows.append({
                    'date': cur.strftime('%-d %b'), 'iso': cur.isoformat(), 'status': 'NA', 'in_time': '—', 'out_time': '—',
                    'work_duration': '—', 'overtime_duration': '—', 'break_duration': '—',
                })
            cur -= datetime.timedelta(days=1)
        avg_seconds = (total_seconds / present_count) if present_count else 0
        avg_h, avg_m = int(avg_seconds // 3600), int((avg_seconds % 3600) // 60)
        return {
            'rows': rows,
            'summary': {
                'present': present_count,
                'anomalies': 0,
                'avg_work': ('%dh %02dm' % (avg_h, avg_m)) if present_count else '—',
                'leave_off': 0,
            },
        }

    @http.route('/kredily/attendance/my_rule', type='json', auth='user')
    def attendance_my_rule(self):
        employee = request.env.user.employee_id
        if not employee:
            return {'error': 'No employee record linked to this user.'}
        rule = employee.kredily_attendance_rule_id
        if not rule:
            rule = request.env['kredily.attendance.rule'].search([('is_default', '=', True)], limit=1)
        if not rule:
            return {'rule': None}
        return {
            'rule': dict(rule._to_dict(), **{
                'web_clock': rule.clock_device in ('web', 'both'),
                'selfie_capture': rule.selfie_attendance_enabled,
                'geo_fencing': rule.geo_fencing_enabled,
                'ip_restriction': rule.ip_restriction_enabled,
                'klocky_auto_clock': rule.auto_clock_in_out_enabled,
                'kredeye_face_ai': rule.kredeye_enabled,
                'kredsync_both': rule.clock_device == 'both',
                'assigned_by_default': not bool(employee.kredily_attendance_rule_id),
            }),
        }

    @http.route('/kredily/attendance/command_center', type='json', auth='user')
    def attendance_command_center(self, search='', status_filter=''):
        env = request.env
        today = fields.Date.context_today(env.user)
        start = fields.Datetime.to_datetime(today)
        end = start + datetime.timedelta(days=1)

        employees = env['hr.employee'].search([])
        total_employees = len(employees)

        on_leave_emp_ids = set(env['kredily.leave.application'].search([
            ('status', '=', 'approved'),
            ('start_date', '<=', today), ('end_date', '>=', today),
        ]).mapped('employee_id.id'))

        default_rule = env['kredily.attendance.rule'].search([('is_default', '=', True)], limit=1)

        present_count = late_count = on_leave_count = 0
        team_rows = []
        location_buckets = {}
        colors = ['#6d3fe0', '#0ea5a5', '#e08a00', '#dc2626', '#16a34a', '#2563eb']

        for idx, emp in enumerate(employees):
            rule = emp.kredily_attendance_rule_id or default_rule
            loc_name = rule.geo_location_id.name if (rule and rule.geo_location_id) else 'Remote / WFH'
            bucket = location_buckets.setdefault(loc_name, {'assigned': 0, 'present': 0})
            bucket['assigned'] += 1

            atts = env['hr.attendance'].search([
                ('employee_id', '=', emp.id),
                ('check_in', '>=', start), ('check_in', '<', end),
            ], order='check_in asc', limit=1)

            if emp.id in on_leave_emp_ids:
                status = 'On Leave'
                on_leave_count += 1
            elif atts:
                present_count += 1
                bucket['present'] += 1
                is_late = False
                if rule and rule.in_time:
                    try:
                        first_local = fields.Datetime.context_timestamp(emp, atts.check_in)
                        rule_dt = datetime.datetime.strptime(rule.in_time.strip(), '%I:%M %p').time()
                        is_late = first_local.time() > rule_dt
                    except ValueError:
                        is_late = False
                if is_late:
                    late_count += 1
                    status = 'Late'
                else:
                    status = 'Present'
            else:
                status = 'Absent'

            initials = ''.join([p[0] for p in (emp.name or '').split(' ') if p])[:2].upper()
            team_rows.append({
                'id': emp.id, 'name': emp.name, 'initials': initials,
                'status': status, 'avatar_color': colors[idx % len(colors)],
            })

        absent_count = total_employees - present_count - on_leave_count
        pending_reg_count = env['kredily.regularisation.request'].search_count([('status', '=', 'pending')])

        if search:
            s = search.lower()
            team_rows = [r for r in team_rows if s in r['name'].lower()]
        if status_filter:
            team_rows = [r for r in team_rows if r['status'] == status_filter]

        locations = [{
            'name': name,
            'assigned': b['assigned'],
            'present': b['present'],
        } for name, b in location_buckets.items()]

        return {
            'total_employees': total_employees,
            'present_count': present_count,
            'late_count': late_count,
            'on_leave_count': on_leave_count,
            'absent_count': max(0, absent_count),
            'anomalies_count': late_count,
            'presence_pct': round((present_count / total_employees) * 100) if total_employees else 0,
            'anomaly_pct': round((late_count / total_employees) * 100) if total_employees else 0,
            'pending_regularisation_count': pending_reg_count,
            'team': team_rows,
            'locations': locations,
            'now_label': fields.Datetime.context_timestamp(env.user, fields.Datetime.now()).strftime('%I:%M %p'),
            'date_label': today.strftime('%A, %d %B %Y'),
        }

    @http.route('/kredily/attendance/send_reminder', type='json', auth='user')
    def attendance_send_reminder(self):
        """Notify active employees who have not checked in yet today (and are not on leave)."""
        env = request.env
        today = fields.Date.context_today(env.user)
        start = fields.Datetime.to_datetime(today)
        end = start + datetime.timedelta(days=1)
        employees = env['hr.employee'].search([('active', '=', True), ('user_id', '!=', False)])
        on_leave_ids = set(env['kredily.leave.application'].search([
            ('status', '=', 'approved'),
            ('start_date', '<=', today), ('end_date', '>=', today),
        ]).mapped('employee_id').ids)
        checked_in_ids = set(env['hr.attendance'].search([
            ('employee_id', 'in', employees.ids),
            ('check_in', '>=', start), ('check_in', '<', end),
        ]).mapped('employee_id').ids)
        pending = employees.filtered(lambda e: e.id not in on_leave_ids and e.id not in checked_in_ids)
        partners = pending.mapped('user_id.partner_id')
        if partners:
            env['mail.thread'].sudo().message_notify(
                partner_ids=partners.ids,
                subject='Attendance reminder',
                body='<p>You have not marked your attendance today. Please clock in.</p>',
                author_id=env.user.partner_id.id,
            )
        return {'success': True, 'count': len(partners)}

    @http.route('/kredily/attendance/logs_daily', type='json', auth='user')
    def attendance_logs_daily(self, date=None, search='', page=1, per_page=25, status_filter='', department='', sort_by='', sort_dir='asc', designation='', name_filter=''):
        env = request.env
        day = fields.Date.from_string(date) if date else fields.Date.context_today(env.user)
        start = fields.Datetime.to_datetime(day)
        end = start + datetime.timedelta(days=1)

        on_leave_emp_ids = set(env['kredily.leave.application'].search([
            ('status', '=', 'approved'),
            ('start_date', '<=', day), ('end_date', '>=', day),
        ]).mapped('employee_id.id'))

        default_rule = env['kredily.attendance.rule'].search([('is_default', '=', True)], limit=1)

        domain = []
        if search:
            domain = [('name', 'ilike', search)]
        if department:
            domain.append(('department_id.name', '=', department))
        if designation:
            domain.append(('job_id.name', '=', designation))
        if name_filter:
            domain.append(('name', 'ilike', name_filter))
        sort_dir = 'desc' if sort_dir == 'desc' else 'asc'
        orm_sorts = {'code': 'kredily_employee_code', 'name': 'name', 'department': 'department_id'}
        computed_sorts = ('in_time', 'out_time', 'work_hours', 'status')
        order = ('%s %s, id asc' % (orm_sorts[sort_by], sort_dir)) if sort_by in orm_sorts else 'name asc'
        all_employees = env['hr.employee'].search(domain, order=order)
        page, per_page = max(1, int(page)), int(per_page)
        needs_all = bool(status_filter) or sort_by in computed_sorts
        if needs_all:
            employees = all_employees
        else:
            total = len(all_employees)
            employees = all_employees[(page - 1) * per_page: page * per_page]

        colors = ['#6d3fe0', '#0ea5a5', '#e08a00', '#dc2626', '#16a34a', '#2563eb']
        rows = []
        for idx, emp in enumerate(employees):
            rule = emp.kredily_attendance_rule_id or default_rule
            seconds = 0
            atts = env['hr.attendance'].search([
                ('employee_id', '=', emp.id),
                ('check_in', '>=', start), ('check_in', '<', end),
            ], order='check_in asc')

            if emp.id in on_leave_emp_ids:
                status, in_time, out_time, work_hours = 'Leave', '—', '—', '—'
            elif atts:
                first, last = atts[0], atts[-1]
                seconds = sum(((a.check_out or fields.Datetime.now()) - a.check_in).total_seconds() for a in atts)
                h, m = int(seconds // 3600), int((seconds % 3600) // 60)
                work_hours = '%dh %02dm' % (h, m)
                in_time = fields.Datetime.context_timestamp(first, first.check_in).strftime('%I:%M %p')
                out_time = fields.Datetime.context_timestamp(last, last.check_out).strftime('%I:%M %p') if last.check_out else '—'
                status = 'Present'
                if rule and rule.in_time:
                    try:
                        rule_dt = datetime.datetime.strptime(rule.in_time.strip(), '%I:%M %p').time()
                        first_local = fields.Datetime.context_timestamp(first, first.check_in)
                        if first_local.time() > rule_dt:
                            status = 'Late'
                    except ValueError:
                        pass
            else:
                status, in_time, out_time, work_hours = 'Absent', '—', '—', '—'

            initials = ''.join([p[0] for p in (emp.name or '').split(' ') if p])[:2].upper()
            rows.append({
                'id': emp.id, 'code': emp._payroll_id(str(emp.id)),
                'name': emp.name, 'initials': initials, 'avatar_color': colors[idx % len(colors)],
                'department': emp.department_id.name if emp.department_id else '',
                'in_time': in_time, 'out_time': out_time, 'work_hours': work_hours, 'status': status,
                '_secs': int(seconds) if atts and emp.id not in on_leave_emp_ids else -1,
            })

        if needs_all:
            if status_filter:
                rows = [r for r in rows if r['status'] == status_filter]
            if sort_by in computed_sorts:
                keys = {
                    'in_time': lambda r: (r['in_time'] == '\u2014', datetime.datetime.strptime(r['in_time'], '%I:%M %p').time() if r['in_time'] != '\u2014' else datetime.time(0)),
                    'out_time': lambda r: (r['out_time'] == '\u2014', datetime.datetime.strptime(r['out_time'], '%I:%M %p').time() if r['out_time'] != '\u2014' else datetime.time(0)),
                    'work_hours': lambda r: r['_secs'],
                    'status': lambda r: r['status'],
                }
                rows.sort(key=keys[sort_by], reverse=(sort_dir == 'desc'))
            total = len(rows)
            rows = rows[(page - 1) * per_page: page * per_page]
        for r in rows:
            r.pop('_secs', None)

        departments = sorted(set(env['hr.department'].search([]).mapped('name')))
        return {
            'rows': rows, 'total': total, 'page': page, 'per_page': per_page,
            'date_label': day.strftime('%d-%b-%Y'),
            'departments': departments,
            'designations': sorted(set(env['hr.job'].search([]).mapped('name'))),
        }

    @http.route('/kredily/attendance/logs_monthly', type='json', auth='user')
    def attendance_logs_monthly(self, month=None, year=None, search=''):
        env = request.env
        today = fields.Date.context_today(env.user)
        year = int(year) if year else today.year
        month = int(month) if month else today.month
        start = datetime.date(year, month, 1)
        next_start = datetime.date(year + 1, 1, 1) if month == 12 else datetime.date(year, month + 1, 1)
        days_in_month = (next_start - start).days
        is_current_month = (year, month) == (today.year, today.month)
        last_day = ((today - start).days + 1) if is_current_month else days_in_month
        last_day = max(0, min(last_day, days_in_month))

        domain = []
        if search:
            domain = [('name', 'ilike', search)]
        employees = env['hr.employee'].search(domain, order='name asc')

        month_end_dt = fields.Datetime.to_datetime(start + datetime.timedelta(days=last_day))
        month_atts = env['hr.attendance'].search([
            ('check_in', '>=', fields.Datetime.to_datetime(start)), ('check_in', '<', month_end_dt),
        ])
        atts_by_emp_day = {}
        for a in month_atts:
            key = (a.employee_id.id, fields.Datetime.context_timestamp(a.employee_id, a.check_in).date())
            atts_by_emp_day.setdefault(key, []).append(a)

        leaves = env['kredily.leave.application'].search([
            ('status', '=', 'approved'), ('start_date', '<', next_start), ('end_date', '>=', start),
        ])
        leaves_by_emp = {}
        for l in leaves:
            leaves_by_emp.setdefault(l.employee_id.id, []).append(l)

        grouped = env['hr.attendance'].read_group([], ['employee_id'], ['employee_id'])
        has_history_emp_ids = {g['employee_id'][0] for g in grouped if g['employee_id']}

        rows = []
        for idx, emp in enumerate(employees):
            emp_leaves = leaves_by_emp.get(emp.id, [])
            day_codes = []
            for day_num in range(1, days_in_month + 1):
                if day_num > last_day:
                    day_codes.append('')
                    continue
                cur = start + datetime.timedelta(days=day_num - 1)
                atts = atts_by_emp_day.get((emp.id, cur), [])
                if atts:
                    seconds = sum(((a.check_out or fields.Datetime.now()) - a.check_in).total_seconds() for a in atts)
                    hrs = seconds / 3600.0
                    code = 'HL' if hrs < 4 else 'P'
                elif any(l.start_date <= cur <= l.end_date for l in emp_leaves):
                    code = 'L'
                elif cur.weekday() == 6:
                    code = 'WO'
                elif emp.id not in has_history_emp_ids:
                    code = 'NA'
                else:
                    code = 'A'
                day_codes.append(code)
            initials = ''.join([p[0] for p in (emp.name or '').split(' ') if p])[:2].upper()
            rows.append({
                'id': emp.id, 'emp_code': emp._payroll_id(str(emp.id)),
                'name': emp.name, 'initials': initials, 'avatar_idx': idx % 7,
                'day_codes': day_codes,
            })

        return {
            'rows': rows,
            'days': list(range(1, days_in_month + 1)),
            'month_label': start.strftime('%B %Y'),
        }

    @http.route('/kredily/attendance/regularisation_queue', type='json', auth='user')
    def attendance_regularisation_queue(self, search='', status='open', month=None, year=None):
        env = request.env
        today = fields.Date.context_today(env.user)
        year = int(year) if year else today.year
        month = int(month) if month else today.month
        start = datetime.date(year, month, 1)
        next_start = datetime.date(year + 1, 1, 1) if month == 12 else datetime.date(year, month + 1, 1)
        end = next_start - datetime.timedelta(days=1)

        domain = [('attendance_date', '>=', start), ('attendance_date', '<=', end)]
        domain += [('status', '=', 'pending')] if status != 'resolved' else [('status', 'in', ['approved', 'rejected'])]
        if search:
            domain.append(('employee_id.name', 'ilike', search))

        reqs = env['kredily.regularisation.request'].search(domain, order='request_date desc')

        colors = ['#6d3fe0', '#0ea5a5', '#e08a00', '#dc2626', '#16a34a', '#2563eb']
        rows = []
        for idx, r in enumerate(reqs):
            emp = r.employee_id
            initials = ''.join([p[0] for p in (emp.name or '').split(' ') if p])[:2].upper()
            status_label = dict(r._fields['status'].selection).get(r.status, r.status)
            rows.append({
                'id': r.id,
                'employee_name': emp.name,
                'initials': initials,
                'avatar_color': colors[idx % len(colors)],
                'department': emp.department_id.name if emp.department_id else '',
                'attendance_date': r.attendance_date.strftime('%d %b %Y') if r.attendance_date else '',
                'requested_in_time': r.requested_in_time or '',
                'requested_out_time': r.requested_out_time or '',
                'reason': r.reason or '',
                'status': status_label,
                'raw_status': r.status,
            })

        return {
            'rows': rows,
            'total': len(rows),
            'month_label': start.strftime('%B %Y'),
        }

    @http.route('/kredily/attendance/regularisation_queue/bulk_approve', type='json', auth='user')
    def attendance_regularisation_bulk_approve(self, ids):
        reqs = request.env['kredily.regularisation.request'].browse(ids or [])
        reqs.write({'status': 'approved'})
        return {'success': True}

    @http.route('/kredily/attendance/regularisation_queue/action', type='json', auth='user')
    def attendance_regularisation_action(self, id, action):
        req = request.env['kredily.regularisation.request'].browse(int(id))
        if not req.exists():
            return {'success': False, 'error': 'Request not found.'}
        req.write({'status': 'approved' if action == 'approve' else 'rejected'})
        return {'success': True}

    @http.route('/kredily/attendance/analytics', type='json', auth='user')
    def attendance_analytics(self):
        env = request.env
        today = fields.Date.context_today(env.user)
        employees = env['hr.employee'].search([])
        total_employees = len(employees)
        default_rule = env['kredily.attendance.rule'].search([('is_default', '=', True)], limit=1)

        def rule_in_time(emp):
            rule = emp.kredily_attendance_rule_id or default_rule
            if rule and rule.in_time:
                try:
                    return datetime.datetime.strptime(rule.in_time.strip(), '%I:%M %p').time()
                except ValueError:
                    return None
            return None

        # 30-day presence trend
        presence_trend = []
        start_30 = today - datetime.timedelta(days=29)
        cur = start_30
        while cur <= today:
            start = fields.Datetime.to_datetime(cur)
            end = start + datetime.timedelta(days=1)
            present_ids = set(env['hr.attendance'].search([
                ('check_in', '>=', start), ('check_in', '<', end),
            ]).mapped('employee_id.id'))
            pct = round((len(present_ids) / total_employees) * 100) if total_employees else 0
            presence_trend.append({'date': cur.strftime('%d %b'), 'pct': pct})
            cur += datetime.timedelta(days=1)

        # Department punctuality (last 30 days)
        start_dt = fields.Datetime.to_datetime(start_30)
        end_dt = fields.Datetime.to_datetime(today) + datetime.timedelta(days=1)
        atts = env['hr.attendance'].search([('check_in', '>=', start_dt), ('check_in', '<', end_dt)], order='check_in asc')
        first_seen = {}
        for a in atts:
            key = (a.employee_id.id, fields.Datetime.context_timestamp(a.employee_id, a.check_in).date())
            if key not in first_seen:
                first_seen[key] = a.check_in
        dept_stats = {}
        for (emp_id, _day), check_in in first_seen.items():
            emp = env['hr.employee'].browse(emp_id)
            dept_name = emp.department_id.name if emp.department_id else 'Unassigned'
            bucket = dept_stats.setdefault(dept_name, {'on_time': 0, 'total': 0})
            bucket['total'] += 1
            rt = rule_in_time(emp)
            if not rt or fields.Datetime.context_timestamp(emp, check_in).time() <= rt:
                bucket['on_time'] += 1
        department_punctuality = sorted([
            {'name': name, 'pct': round((b['on_time'] / b['total']) * 100) if b['total'] else 0}
            for name, b in dept_stats.items()
        ], key=lambda d: -d['pct'])

        # Late-arrival heatmap: last 12 weeks, weekdays only
        heatmap = []
        late_counts = {}
        start_84 = today - datetime.timedelta(days=83)
        cur = start_84
        while cur <= today:
            if cur.weekday() < 5:
                start_d = fields.Datetime.to_datetime(cur)
                end_d = start_d + datetime.timedelta(days=1)
                day_atts = env['hr.attendance'].search([('check_in', '>=', start_d), ('check_in', '<', end_d)], order='check_in asc')
                first_by_emp = {}
                for a in day_atts:
                    first_by_emp.setdefault(a.employee_id.id, a)
                late = 0
                for a in first_by_emp.values():
                    rt = rule_in_time(a.employee_id)
                    if rt and fields.Datetime.context_timestamp(a.employee_id, a.check_in).time() > rt:
                        late += 1
                late_counts[cur] = late
            cur += datetime.timedelta(days=1)
        max_late = max(late_counts.values()) if late_counts else 0
        for d, cnt in late_counts.items():
            if cnt == 0 or not max_late:
                level = 0
            else:
                ratio = cnt / max_late
                level = 1 if ratio <= 0.25 else (2 if ratio <= 0.5 else (3 if ratio <= 0.75 else 4))
            heatmap.append({'date': d.strftime('%d %b'), 'weekday': d.weekday(), 'count': cnt, 'level': level})

        # Workforce insights (current month)
        month_start = today.replace(day=1)
        m_start = fields.Datetime.to_datetime(month_start)
        m_end = fields.Datetime.to_datetime(today) + datetime.timedelta(days=1)
        month_atts = env['hr.attendance'].search([('check_in', '>=', m_start), ('check_in', '<', m_end)])
        days_elapsed = (today - month_start).days + 1
        by_emp_day = {}
        for a in month_atts:
            key = (a.employee_id.id, fields.Datetime.context_timestamp(a.employee_id, a.check_in).date())
            by_emp_day.setdefault(key, []).append(a)
        avg_presence_pct = round((len(by_emp_day) / (total_employees * days_elapsed)) * 100) if total_employees and days_elapsed else 0

        total_seconds = 0.0
        overtime_seconds = 0.0
        for records in by_emp_day.values():
            secs = sum(((r.check_out or fields.Datetime.now()) - r.check_in).total_seconds() for r in records)
            total_seconds += secs
            if secs > 8 * 3600:
                overtime_seconds += secs - 8 * 3600
        avg_work_seconds = (total_seconds / len(by_emp_day)) if by_emp_day else 0
        avg_h, avg_m = int(avg_work_seconds // 3600), int((avg_work_seconds % 3600) // 60)

        reg_month = env['kredily.regularisation.request'].search([
            ('request_date', '>=', m_start), ('request_date', '<', m_end),
        ])
        resolved = len(reg_month.filtered(lambda r: r.status in ('approved', 'rejected')))
        anomalies_resolved_pct = round((resolved / len(reg_month)) * 100) if reg_month else 0

        return {
            'presence_trend': presence_trend,
            'department_punctuality': department_punctuality,
            'late_heatmap': heatmap,
            'workforce_insights': {
                'avg_presence_pct': avg_presence_pct,
                'avg_work_hours': '%02d:%02d' % (avg_h, avg_m),
                'overtime_total_hours': round(overtime_seconds / 3600),
                'anomalies_resolved_pct': anomalies_resolved_pct,
            },
            'month_label': today.strftime('%B %Y'),
        }

    # Biometric devices: the real ZKTeco devices (zk.device) that feed attendance are shown here,
    # so Kredily no longer keeps its own empty device list.
    @staticmethod
    def _zk_device_dict(d):
        label = dict(d._fields['state'].selection).get(d.state, d.state)
        raw = d.state if d.state in ('draft', 'connected', 'disconnected') else 'disconnected'
        last = fields.Datetime.context_timestamp(d, d.last_connection) if d.last_connection else False
        return {
            'id': d.id, 'name': d.name, 'serial_number': d.serial_number or '',
            'location': d.location or '', 'status': label, 'raw_status': raw,
            'last_connection': last.strftime('%d %b %Y, %I:%M %p') if last else '',
            'records': d.total_records_received or 0,
        }

    @http.route('/kredily/attendance/devices/list', type='json', auth='user')
    def attendance_devices_list(self):
        devices = request.env['zk.device'].search([], order='name')
        return {'devices': [self._zk_device_dict(d) for d in devices]}

    @http.route('/kredily/attendance/devices/add', type='json', auth='user')
    def attendance_devices_add(self, name, serial_number, location=''):
        if not (name or '').strip() or not (serial_number or '').strip():
            return {'success': False, 'error': 'Device name and serial number are required.'}
        Device = request.env['zk.device'].sudo()
        if Device.with_context(active_test=False).search_count([('serial_number', '=', serial_number.strip())]):
            return {'success': False, 'error': 'A device with this serial number already exists.'}
        device = Device.create({
            'name': name.strip(), 'serial_number': serial_number.strip(), 'location': (location or '').strip(),
        })
        return {'success': True, 'device': self._zk_device_dict(device)}

    @http.route('/kredily/attendance/devices/delete', type='json', auth='user')
    def attendance_devices_delete(self, device_id):
        # Archive, never delete: attendance records and the device's command history point at it.
        device = request.env['zk.device'].sudo().browse(int(device_id))
        if device.exists():
            device.active = False
        return {'success': True}

    @http.route('/kredily/attendance/biometric_logs', type='json', auth='user')
    def attendance_biometric_logs(self, date=None):
        env = request.env
        day = fields.Date.from_string(date) if date else fields.Date.context_today(env.user)
        rows = [l._to_dict() for l in env['kredily.biometric.audit.log'].search(
            [('log_date', '=', day)], order='attempt_time desc')]
        # One line per real device: punches it delivered that day and when it last connected.
        start = fields.Datetime.to_datetime(day)
        end = start + datetime.timedelta(days=1)
        Att = env['hr.attendance'].sudo()
        for d in env['zk.device'].search([]):
            n_in = Att.search_count([('zk_device_id', '=', d.id), ('check_in', '>=', start), ('check_in', '<', end)])
            n_out = Att.search_count([('zk_device_id', '=', d.id), ('check_out', '>=', start), ('check_out', '<', end)])
            if not (n_in or n_out):
                continue
            last = fields.Datetime.context_timestamp(d, d.last_connection) if d.last_connection else False
            rows.append({
                'id': -d.id, 'serial_number': d.serial_number or '',
                'log_date': day.strftime('%d-%b-%Y'), 'log_date_iso': day.isoformat(),
                'attempt_time': last.strftime('%I:%M %p') if last else '',
                'attempt_iso': last.isoformat() if last else '',
                'fetch_time': last.strftime('%I:%M %p') if last else '',
                'total_punches': n_in + n_out, 'status': 'Success', 'raw_status': 'success', 'failure_reason': '',
            })
        return {'rows': rows, 'date_label': day.strftime('%d-%b-%Y')}

    @http.route('/kredily/attendance/my_hub_summary', type='json', auth='user')
    def attendance_my_hub_summary(self):
        env = request.env
        employee = env.user.employee_id
        if not employee:
            return {'error': 'No employee record linked to this user.'}

        today = fields.Date.context_today(env.user)
        month_start = today.replace(day=1)
        week_start = today - datetime.timedelta(days=today.weekday())

        def day_hours(day):
            start = fields.Datetime.to_datetime(day)
            end = start + datetime.timedelta(days=1)
            atts = env['hr.attendance'].search([
                ('employee_id', '=', employee.id),
                ('check_in', '>=', start), ('check_in', '<', end),
            ], order='check_in asc')
            if not atts:
                return None
            seconds = sum(((a.check_out or fields.Datetime.now()) - a.check_in).total_seconds() for a in atts)
            return seconds / 3600.0, atts[0].check_in

        rule = employee.kredily_attendance_rule_id or env['kredily.attendance.rule'].search([('is_default', '=', True)], limit=1)
        rule_in_time = rule.in_time if rule else None
        half_day_threshold = 4.0
        try:
            if rule and rule.half_day_hours:
                h, m = rule.half_day_hours.split(':')
                half_day_threshold = int(h) + int(m) / 60.0
        except (ValueError, AttributeError):
            pass

        present_days = 0
        half_days = 0
        month_total_hours = 0.0
        week_total_hours = 0.0
        on_time_count = 0
        working_days_elapsed = 0

        cur = month_start
        while cur <= today:
            if cur.weekday() < 5:
                working_days_elapsed += 1
            result = day_hours(cur)
            if result:
                hrs, first_checkin = result
                present_days += 1
                month_total_hours += hrs
                if hrs < half_day_threshold:
                    half_days += 1
                if cur >= week_start:
                    week_total_hours += hrs
                if rule_in_time:
                    try:
                        ci_local = fields.Datetime.context_timestamp(employee, first_checkin)
                        rule_dt = datetime.datetime.strptime(rule_in_time.strip(), '%I:%M %p').time()
                        if ci_local.time() <= rule_dt:
                            on_time_count += 1
                    except ValueError:
                        pass
            cur += datetime.timedelta(days=1)

        absent_days = max(0, working_days_elapsed - present_days)
        avg_day_hours = (month_total_hours / present_days) if present_days else 0
        punctuality_pct = round((on_time_count / present_days) * 100) if present_days else 0

        def fmt_hm(hours):
            h = int(hours)
            m = int(round((hours - h) * 60))
            return '%dh %02dm' % (h, m)

        return {
            'present_days': present_days,
            'this_week_hours': fmt_hm(week_total_hours) if week_total_hours else '--',
            'avg_day_hours': fmt_hm(avg_day_hours) if present_days else '--',
            'punctuality_pct': punctuality_pct,
            'half_day_count': half_days,
            'absent_count': absent_days,
            'total_hours_month': fmt_hm(month_total_hours) if month_total_hours else '--',
            'rule_name': rule.name if rule else '—',
            'rule_in_out': ('%s to %s' % (rule.in_time, rule.out_time)) if rule and rule.in_time and rule.out_time else '—',
        }

    @http.route('/kredily/attendance/my_requests', type='json', auth='user')
    def attendance_my_requests(self):
        employee = request.env.user.employee_id
        if not employee:
            return {'rows': []}
        reqs = request.env['kredily.regularisation.request'].search([('employee_id', '=', employee.id)])
        return {'rows': [r._to_dict() for r in reqs]}

    def _regularisation_limit_error(self, employee, dates):
        """Enforce the back-dated and per-month regularisation limits from Attendance Settings."""
        settings = self._att_settings_read()
        today = fields.Date.context_today(request.env.user)
        days_limit = str(settings.get('backdatedARDays') or '')
        if settings.get('limitBackdatedAR') and days_limit.isdigit():
            for d in dates:
                if (today - d).days > int(days_limit):
                    return 'Regularisation is only allowed for the last %s day(s); %s is older.' % (days_limit, d.strftime('%d %b %Y'))
        month_limit = str(settings.get('arPerMonthLimit') or '')
        if settings.get('limitARPerMonth') and month_limit.isdigit():
            by_month = {}
            for d in dates:
                by_month.setdefault((d.year, d.month), []).append(d)
            for (year, month), month_dates in by_month.items():
                first = datetime.date(year, month, 1)
                nxt = (first.replace(day=28) + datetime.timedelta(days=4)).replace(day=1)
                existing = request.env['kredily.regularisation.request'].search_count([
                    ('employee_id', '=', employee.id), ('status', '!=', 'rejected'),
                    ('attendance_date', '>=', first), ('attendance_date', '<', nxt),
                ])
                if existing + len(month_dates) > int(month_limit):
                    return 'Only %s regularisation request(s) are allowed per month. %s already has %d and you are adding %d.' % (
                        month_limit, first.strftime('%b %Y'), existing, len(month_dates))
        return None

    @http.route('/kredily/attendance/my_requests/bulk_add', type='json', auth='user')
    def attendance_my_requests_bulk_add(self, dates, reason='', requested_in_time='', requested_out_time=''):
        """Raise regularisation requests for several days at once (Monthly Log > Bulk Approval)."""
        employee = request.env.user.employee_id
        if not employee:
            return {'success': False, 'error': 'No employee record linked to this user.'}
        today = fields.Date.context_today(request.env.user)
        wanted, skipped = [], []
        for raw in dates or []:
            try:
                d = fields.Date.from_string(raw)
            except (TypeError, ValueError):
                skipped.append({'date': str(raw), 'reason': 'Invalid date'})
                continue
            if d > today:
                skipped.append({'date': raw, 'reason': 'Future date'})
            elif d not in wanted:
                wanted.append(d)
        if len(wanted) > 31:
            return {'success': False, 'error': 'You can regularise at most 31 days at once.'}
        Req = request.env['kredily.regularisation.request']
        eligible = []
        for d in wanted:
            if Req.search_count([('employee_id', '=', employee.id), ('attendance_date', '=', d),
                                 ('status', 'in', ('pending', 'approved'))]):
                skipped.append({'date': d.isoformat(), 'reason': 'A request already exists'})
                continue
            start = fields.Datetime.to_datetime(d)
            complete = request.env['hr.attendance'].search_count([
                ('employee_id', '=', employee.id), ('check_in', '>=', start),
                ('check_in', '<', start + datetime.timedelta(days=1)), ('check_out', '!=', False),
            ])
            if complete:
                skipped.append({'date': d.isoformat(), 'reason': 'Attendance is already complete'})
                continue
            eligible.append(d)
        error = self._regularisation_limit_error(employee, eligible)
        if error:
            return {'success': False, 'error': error}
        rule = employee.kredily_attendance_rule_id or request.env['kredily.attendance.rule'].search(
            [('is_default', '=', True)], limit=1)
        in_time = (requested_in_time or '').strip() or (rule.in_time if rule else '')
        out_time = (requested_out_time or '').strip() or (rule.out_time if rule else '')
        created = Req
        for d in eligible:
            created |= Req.create({
                'employee_id': employee.id, 'attendance_date': d,
                'requested_in_time': in_time, 'requested_out_time': out_time,
                'reason': (reason or '').strip()[:250],
            })
        return {'success': True, 'created': len(created), 'skipped': skipped}

    @http.route('/kredily/attendance/my_requests/add', type='json', auth='user')
    def attendance_my_requests_add(self, vals):
        employee = request.env.user.employee_id
        if not employee:
            return {'success': False, 'error': 'No employee record linked to this user.'}
        if not vals.get('attendance_date'):
            return {'success': False, 'error': 'Please select the attendance date to regularise.'}
        try:
            limit_error = self._regularisation_limit_error(employee, [fields.Date.from_string(vals.get('attendance_date'))])
        except (TypeError, ValueError):
            return {'success': False, 'error': 'Invalid attendance date.'}
        if limit_error:
            return {'success': False, 'error': limit_error}
        req = request.env['kredily.regularisation.request'].create({
            'employee_id': employee.id,
            'attendance_date': vals.get('attendance_date'),
            'requested_in_time': vals.get('requested_in_time') or '',
            'requested_out_time': vals.get('requested_out_time') or '',
            'reason': vals.get('reason') or '',
        })
        return {'success': True, 'record': req._to_dict()}

    @http.route('/kredily/attendance/my_insights', type='json', auth='user')
    def attendance_my_insights(self):
        env = request.env
        employee = env.user.employee_id
        if not employee:
            return {'error': 'No employee record linked to this user.'}

        today = fields.Date.context_today(env.user)
        rule = employee.kredily_attendance_rule_id or env['kredily.attendance.rule'].search([('is_default', '=', True)], limit=1)
        rule_in_time = rule.in_time if rule else None
        rule_dt = None
        if rule_in_time:
            try:
                rule_dt = datetime.datetime.strptime(rule_in_time.strip(), '%I:%M %p').time()
            except ValueError:
                rule_dt = None

        def day_stats(day):
            start = fields.Datetime.to_datetime(day)
            end = start + datetime.timedelta(days=1)
            atts = env['hr.attendance'].search([
                ('employee_id', '=', employee.id),
                ('check_in', '>=', start), ('check_in', '<', end),
            ], order='check_in asc')
            if not atts:
                return None
            seconds = sum(((a.check_out or fields.Datetime.now()) - a.check_in).total_seconds() for a in atts)
            first_local = fields.Datetime.context_timestamp(employee, atts[0].check_in)
            on_time = bool(rule_dt) and first_local.time() <= rule_dt
            return {'hours': seconds / 3600.0, 'check_in_time': first_local, 'on_time': on_time}

        trend = []
        heatmap = []
        on_time_count = 0
        late_count = 0
        present_count = 0
        total_hours = 0.0
        checkin_minutes_sum = 0
        checkin_count = 0

        for i in range(83, -1, -1):
            d = today - datetime.timedelta(days=i)
            stats = day_stats(d)
            is_weekend = d.weekday() >= 5
            if i < 30:
                trend.append({'date': d.strftime('%d %b %Y'), 'hours': round(stats['hours'], 2) if stats else 0})
            if not is_weekend:
                if stats:
                    present_count += 1
                    total_hours += stats['hours']
                    checkin_minutes_sum += stats['check_in_time'].hour * 60 + stats['check_in_time'].minute
                    checkin_count += 1
                    if stats['on_time']:
                        on_time_count += 1
                        level = 'ontime'
                    else:
                        late_count += 1
                        level = 'late'
                else:
                    level = 'none'
                heatmap.append({'date': d.strftime('%d %b %Y'), 'level': level})

        punctuality_pct = round((on_time_count / present_count) * 100) if present_count else 0
        avg_work_hours = (total_hours / present_count) if present_count else 0
        avg_h, avg_m = int(avg_work_hours), int(round((avg_work_hours - int(avg_work_hours)) * 60))
        avg_checkin = ''
        if checkin_count:
            avg_min = checkin_minutes_sum // checkin_count
            avg_checkin = '%d:%02d %s' % (
                (avg_min // 60) % 12 or 12, avg_min % 60, 'AM' if (avg_min // 60) < 12 else 'PM')

        return {
            'punctuality_pct': punctuality_pct,
            'on_time_count': on_time_count,
            'late_count': late_count,
            'avg_checkin': avg_checkin or '—',
            'avg_work_hours': ('%02d:%02d' % (avg_h, avg_m)) if present_count else '—',
            'department_rank': None,
            'trend': trend,
            'heatmap': heatmap,
        }

    @http.route('/kredily/attendance/list', type='json', auth='user')
    def attendance_list(self, payroll_id, page=1, per_page=50, search=''):
        return request.env['kredily.attendance.entry'].get_list(
            payroll_id, page=page, per_page=per_page, search=search)

    @http.route('/kredily/attendance/update', type='json', auth='user')
    def attendance_update(self, record_id, total_lop):
        return request.env['kredily.attendance.entry'].update_entry(record_id, total_lop)

    @http.route('/kredily/leave/list', type='json', auth='user')
    def leave_list(self, payroll_id, page=1, per_page=50, search=''):
        return request.env['kredily.leave.entry'].get_list(
            payroll_id, page=page, per_page=per_page, search=search)

    @http.route('/kredily/overtime/list', type='json', auth='user')
    def overtime_list(self, payroll_id, page=1, per_page=50, search=''):
        return request.env['kredily.overtime.entry'].get_list(
            payroll_id, page=page, per_page=per_page, search=search)

    @http.route('/kredily/overtime/update', type='json', auth='user')
    def overtime_update(self, record_id, overtime_pay):
        return request.env['kredily.overtime.entry'].update_entry(record_id, overtime_pay)

    # ── Pay Register ───────────────────────────────────────────
    @http.route('/kredily/pay_register/list', type='json', auth='user')
    def pay_register_list(self, payroll_id, page=1, per_page=100, search='', status_filter='', department=''):
        return request.env['kredily.pay.register'].get_list(
            payroll_id, page=page, per_page=per_page, search=search,
            status_filter=status_filter, department=department)

    @http.route('/kredily/pay_register/import_lop', type='json', auth='user')
    def pay_register_import_lop(self, payroll_id, rows=None):
        return request.env['kredily.pay.register'].import_lop(payroll_id, rows or [])

    @http.route('/kredily/pay_register/update_lop', type='json', auth='user')
    def pay_register_update_lop(self, record_id, lop):
        return request.env['kredily.pay.register'].update_lop(record_id, lop)

    @http.route('/kredily/pay_register/run', type='json', auth='user')
    def pay_register_run(self, payroll_id, record_ids=None):
        result = request.env['kredily.pay.register'].run_payroll(payroll_id, record_ids=record_ids)
        self._log_activity('Run Payroll')
        return result

    @http.route('/kredily/pay_register/revert', type='json', auth='user')
    def pay_register_revert(self, payroll_id):
        return request.env['kredily.pay.register'].revert_payroll(payroll_id)

    COMPLIANCE_AUDIT_LABELS = {
        'pf_challan': 'PF Challan Download',
        'esi_challan': 'ESI Challan Download',
        'tds_24q': 'TDS 24Q Export',
    }

    @http.route('/kredily/compliance/download', type='http', auth='user', methods=['GET'], csrf=False)
    def compliance_download(self, kind, payroll_id, **kwargs):
        env = request.env
        plain = [('Content-Type', 'text/plain; charset=utf-8')]
        try:
            payroll_id = int(payroll_id)
        except (TypeError, ValueError):
            return request.make_response('Select a payroll month first.', status=400, headers=plain)
        try:
            filename, content, count = env['kredily.pay.register'].build_compliance_file(kind, payroll_id)
        except UserError as e:
            return request.make_response(e.args[0], status=400, headers=plain)
        env['kredily.compliance.audit.log'].record(self.COMPLIANCE_AUDIT_LABELS[kind], count)
        return request.make_response(content, headers=[
            ('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
            ('Content-Disposition', 'attachment; filename="%s"' % filename),
        ])

    COMPLIANCE_FILE_LABELS = {
        'pf_challan': 'PF Excel Export',
        'esi_challan': 'ESI Excel Export',
        'tds_24q': 'TDS 24Q Excel Export',
    }

    @http.route('/kredily/compliance/queue_export', type='json', auth='user')
    def compliance_queue_export(self, kind, payroll_id):
        """Generate a Filings & Challans file and park it in File Manager."""
        env = request.env
        if kind not in self.COMPLIANCE_FILE_LABELS:
            return {'success': False, 'error': 'Unknown compliance file.'}
        try:
            filename, content, count = env['kredily.pay.register'].build_compliance_file(kind, int(payroll_id))
        except UserError as e:
            return {'success': False, 'error': e.args[0]}
        payroll = env['kredily.payroll'].browse(int(payroll_id))
        env['kredily.export.file'].create({
            'request_type': '%s - %s' % (self.COMPLIANCE_FILE_LABELS[kind], payroll.period_start.strftime('%b %Y')),
            'format': 'XLSX',
            'size_kb': len(content) / 1024.0,
            'status': 'success',
            'file': base64.b64encode(content),
            'file_filename': filename,
            'requested_by': env.user.id,
        })
        env['kredily.compliance.audit.log'].record(self.COMPLIANCE_AUDIT_LABELS[kind], count)
        return {'success': True}

    @http.route('/kredily/filemanager/download', type='http', auth='user', methods=['GET'], csrf=False)
    def filemanager_download(self, id, **kwargs):
        rec = request.env['kredily.export.file'].browse(int(id))
        if not rec.exists() or rec.requested_by != request.env.user or not rec.file:
            return request.make_response('File not available.', status=404)
        return request.make_response(base64.b64decode(rec.file), headers=[
            ('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
            ('Content-Disposition', 'attachment; filename="%s"' % (rec.file_filename or 'export.xlsx')),
        ])

    @http.route('/kredily/jv_output/list', type='json', auth='user')
    def jv_output_list(self, payroll_id):
        return request.env['kredily.pay.register'].get_jv_output(payroll_id)

    @http.route('/kredily/pay_register/payslip_pdf', type='http', auth='user', methods=['GET'], csrf=False)
    def pay_register_payslip_pdf(self, record_id, **kwargs):
        rec = request.env['kredily.pay.register'].browse(int(record_id))
        if not rec.exists():
            return request.make_response('Payslip not available for this employee.', status=404)
        fmt = kwargs.get('format') if kwargs.get('format') in PAYSLIP_FORMATS else None
        pdf_bytes = rec._payslip_pdf(fmt)
        safe_name = re.sub(r'[^A-Za-z0-9_-]+', '_', rec.employee_name or 'employee')
        filename = f'Payslip_{safe_name}_{rec.entry_id or rec.id}.pdf'
        # inline=1 lets the dashboard show the PDF in its viewer ("View"); default downloads it.
        disposition = 'inline' if kwargs.get('inline') else 'attachment'
        return request.make_response(
            pdf_bytes,
            headers=[
                ('Content-Type', 'application/pdf'),
                ('Content-Disposition', f'{disposition}; filename="{filename}"'),
            ]
        )

    @http.route('/kredily/pay_register/payslip_bulk_pdf', type='http', auth='user', methods=['GET'], csrf=False)
    def pay_register_payslip_bulk_pdf(self, payroll_id, record_ids='', **kwargs):
        Register = request.env['kredily.pay.register']
        if record_ids:
            ids = [int(x) for x in record_ids.split(',') if x.strip().isdigit()]
            recs = Register.browse(ids).filtered(lambda r: r.payroll_status == 'completed')
        else:
            recs = Register.search([('payroll_id', '=', int(payroll_id)), ('payroll_status', '=', 'completed')])
        if not recs:
            return request.make_response('No payslips available to download.', status=404)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zf:
            for rec in recs:
                safe_name = re.sub(r'[^A-Za-z0-9_-]+', '_', rec.employee_name or 'employee')
                zf.writestr(f'Payslip_{safe_name}_{rec.entry_id or rec.id}.pdf', rec._payslip_pdf())
        return request.make_response(
            buf.getvalue(),
            headers=[
                ('Content-Type', 'application/zip'),
                ('Content-Disposition', 'attachment; filename="Payslips.zip"'),
            ]
        )

    # ── Payout ─────────────────────────────────────────────────
    @http.route('/kredily/payout/list', type='json', auth='user')
    def payout_list(self, payroll_id, page=1, per_page=20, search='', payment_mode=''):
        return request.env['kredily.pay.register'].get_payout_list(
            payroll_id, page=page, per_page=per_page, search=search, payment_mode=payment_mode)

    @http.route('/kredily/payout/update_status', type='json', auth='user')
    def payout_update_status(self, record_id, new_status, transaction_ref='', reason=''):
        return request.env['kredily.pay.register'].update_payout_status(
            record_id, new_status, transaction_ref=transaction_ref, reason=reason)

    @http.route('/kredily/leave', type='json', auth='user')
    def leave_data(self, **kwargs):
        return {}

    # ── Arrears ────────────────────────────────────────────────
    @http.route('/kredily/arrear/list', type='json', auth='user')
    def arrear_list(self, payroll_id, arrear_type):
        return request.env['kredily.arrear'].get_list(payroll_id, arrear_type)

    @http.route('/kredily/arrear/create', type='json', auth='user')
    def arrear_create(self, payroll_id, vals):
        res = request.env['kredily.arrear'].create_arrear(payroll_id, vals)
        if res.get('row'):
            self._log_activity('Create Arrear')
        return res

    @http.route('/kredily/arrear/delete', type='json', auth='user')
    def arrear_delete(self, record_id):
        return request.env['kredily.arrear'].delete_arrear(record_id)

    # ── Salary Revision ────────────────────────────────────────
    @http.route('/kredily/salary_revision/list', type='json', auth='user')
    def salary_revision_list(self, payroll_id, page=1, per_page=20, search=''):
        return request.env['kredily.salary.revision'].get_list(
            payroll_id, page=page, per_page=per_page, search=search)

    # ── Declarations ───────────────────────────────────────────
    @http.route('/kredily/declaration/form12bb', type='json', auth='user')
    def declaration_form12bb(self, financial_year, search=''):
        return request.env['kredily.declaration'].form12bb_rows(financial_year, search)

    @http.route('/kredily/declaration/list', type='json', auth='user')
    def declaration_list(self, financial_year, page=1, per_page=20, search=''):
        return request.env['kredily.declaration'].get_list(
            financial_year, page=page, per_page=per_page, search=search)

    @http.route('/kredily/declaration/set_status', type='json', auth='user')
    def declaration_set_status(self, decl_id, status):
        return request.env['kredily.declaration'].set_status(decl_id, status)

    # ── Compliance ─────────────────────────────────────────────
    @http.route('/kredily/compliance/audit_log/list', type='json', auth='user')
    def compliance_audit_log_list(self, page=1, per_page=25, search=''):
        return request.env['kredily.compliance.audit.log'].get_list(
            page=page, per_page=per_page, search=search)

    # ── Tax Override ───────────────────────────────────────────
    @http.route('/kredily/tax_override/list', type='json', auth='user')
    def tax_override_list(self, payroll_id, tab='income_tax', page=1, per_page=20, search=''):
        return request.env['kredily.tax.override'].get_list(
            payroll_id, tab=tab, page=page, per_page=per_page, search=search)

    @http.route('/kredily/tax_override/create', type='json', auth='user')
    def tax_override_create(self, payroll_id, employee_id, tab='income_tax', amount=0.0, amount_ytd=0.0):
        result = request.env['kredily.tax.override'].create_entry(
            payroll_id, employee_id, tab=tab, amount=amount, amount_ytd=amount_ytd)
        self._log_activity('Create Tax Override')
        return result

    @http.route('/kredily/tax_override/employees/search', type='json', auth='user')
    def tax_override_employees_search(self, query='', limit=15):
        domain = [('active', '=', True)]
        if query:
            domain += ['|', '|',
                ('name', 'ilike', query),
                ('kredily_employee_code', 'ilike', query),
                ('department_id.name', 'ilike', query)]
        employees = request.env['hr.employee'].search(domain, limit=limit, order='name asc')
        return [{
            'id': e.id,
            'name': e.name,
            'emp_code': e._payroll_id(),
            'department': e.department_id.name or '',
        } for e in employees]

    @http.route('/kredily/tax_override/update', type='json', auth='user')
    def tax_override_update(self, record_id, amount, amount_ytd):
        return request.env['kredily.tax.override'].update_entry(record_id, amount, amount_ytd)

    @http.route('/kredily/tax_override/save', type='json', auth='user')
    def tax_override_save(self, payroll_id, employee_id, tab='income_tax', amount=None):
        result = request.env['kredily.tax.override'].save_amount(
            payroll_id, employee_id, tab=tab, amount=amount)
        self._log_activity('Update Tax Override')
        return result

    @http.route('/kredily/tax_override/delete', type='json', auth='user')
    def tax_override_delete(self, record_id):
        return request.env['kredily.tax.override'].delete_entry(record_id)

    @http.route('/kredily/tax_override/copy_from_previous', type='json', auth='user')
    def tax_override_copy(self, payroll_id, tab='income_tax'):
        return request.env['kredily.tax.override'].copy_from_previous(payroll_id, tab)

    # ── Wage Based Inputs ──────────────────────────────────────
    @http.route('/kredily/wage_input/list', type='json', auth='user')
    def wage_input_list(self, payroll_id, tab='hourly_wage', page=1, per_page=20, search=''):
        return request.env['kredily.wage.input'].get_list(
            payroll_id, tab=tab, page=page, per_page=per_page, search=search)

    @http.route('/kredily/wage_input/update', type='json', auth='user')
    def wage_input_update(self, record_id, wage_amount, hours_or_days, overtime_amount, overtime_hours):
        return request.env['kredily.wage.input'].update_entry(
            record_id, wage_amount, hours_or_days, overtime_amount, overtime_hours)

    @http.route('/kredily/wage_input/delete', type='json', auth='user')
    def wage_input_delete(self, record_id):
        return request.env['kredily.wage.input'].delete_entry(record_id)

    @http.route('/kredily/wage_input/copy_from_previous', type='json', auth='user')
    def wage_input_copy(self, payroll_id, tab='hourly_wage'):
        return request.env['kredily.wage.input'].copy_from_previous(payroll_id, tab)

    @http.route('/kredily/wage_input/import', type='json', auth='user')
    def wage_input_import(self, payroll_id, tab='hourly_wage', rows=None):
        return request.env['kredily.wage.input'].import_rows(payroll_id, tab, rows or [])

    # ── Salary On Hold ─────────────────────────────────────────
    @http.route('/kredily/salary_hold/list', type='json', auth='user')
    def salary_hold_list(self, payroll_id, page=1, per_page=20, search=''):
        return request.env['kredily.salary.hold'].get_list(
            payroll_id, page=page, per_page=per_page, search=search)

    @http.route('/kredily/salary_hold/create', type='json', auth='user')
    def salary_hold_create(self, payroll_id, employee_id, employee_name, pay_action, start_period=''):
        result = request.env['kredily.salary.hold'].create_entry(
            payroll_id, employee_id, employee_name, pay_action, start_period)
        self._log_activity('Create Salary Hold')
        return result

    @http.route('/kredily/salary_hold/delete', type='json', auth='user')
    def salary_hold_delete(self, record_id):
        return request.env['kredily.salary.hold'].delete_entry(record_id)

    @http.route('/kredily/salary_hold/update', type='json', auth='user')
    def salary_hold_update(self, record_id, pay_action):
        return request.env['kredily.salary.hold'].update_pay_action(record_id, pay_action)

    # ── Employee Search (autocomplete) ─────────────────────────
    @http.route('/kredily/employees/search', type='json', auth='user')
    def employees_search(self, query='', limit=15):
        domain = [('active', '=', True)]
        if query:
            domain.append(('name', 'ilike', query))
        employees = request.env['hr.employee'].search(domain, limit=limit, order='name asc')
        return [{'id': e.id, 'name': e.name} for e in employees]

    # ── Salary on Hold: Employee Search (excludes employees whose payroll
    # for this period is already completed) ────────────────────────────
    @http.route('/kredily/salary_hold/employees/search', type='json', auth='user')
    def salary_hold_employees_search(self, payroll_id=None, query='', limit=15):
        domain = [('active', '=', True)]
        if query:
            domain.append(('name', 'ilike', query))
        if payroll_id:
            completed_emp_ids = request.env['kredily.pay.register'].search([
                ('payroll_id', '=', int(payroll_id)),
                ('payroll_status', '=', 'completed'),
            ]).mapped('employee_id').ids
            if completed_emp_ids:
                domain.append(('id', 'not in', completed_emp_ids))
        employees = request.env['hr.employee'].search(domain, limit=limit, order='name asc')
        return [{'id': e.id, 'name': e.name} for e in employees]

    # ── Adhoc Component Settings ───────────────────────────────

    @http.route('/kredily/adhoc_comp/list', type='json', auth='user')
    def adhoc_comp_list(self):
        return request.env['kredily.salary.rule'].get_adhoc_comp_list()

    @http.route('/kredily/adhoc_comp/create', type='json', auth='user')
    def adhoc_comp_create(self, vals):
        result = request.env['kredily.salary.rule'].create_adhoc_comp(vals)
        self._log_activity('Create Adhoc Component')
        return result

    @http.route('/kredily/adhoc_comp/update', type='json', auth='user')
    def adhoc_comp_update(self, rule_id, vals):
        return request.env['kredily.salary.rule'].update_adhoc_comp(rule_id, vals)

    @http.route('/kredily/adhoc_comp/delete', type='json', auth='user')
    def adhoc_comp_delete(self, rule_id):
        return request.env['kredily.salary.rule'].delete_adhoc_comp(rule_id)

    # ── Variable Component Settings ────────────────────────────

    @http.route('/kredily/variable_comp/list', type='json', auth='user')
    def variable_comp_list(self, search=''):
        return request.env['kredily.salary.rule'].get_variable_list(search=search)

    @http.route('/kredily/variable_comp/create', type='json', auth='user')
    def variable_comp_create(self, vals):
        result = request.env['kredily.salary.rule'].create_variable(vals)
        self._log_activity('Create Variable Component')
        return result

    @http.route('/kredily/variable_comp/update', type='json', auth='user')
    def variable_comp_update(self, rule_id, vals):
        return request.env['kredily.salary.rule'].update_variable(rule_id, vals)

    @http.route('/kredily/variable_comp/delete', type='json', auth='user')
    def variable_comp_delete(self, rule_id):
        return request.env['kredily.salary.rule'].delete_variable(rule_id)

    @http.route('/kredily/variable_comp/toggle', type='json', auth='user')
    def variable_comp_toggle(self, rule_id):
        return request.env['kredily.salary.rule'].toggle_variable(rule_id)

    # ── Component Settings ─────────────────────────────────────

    @http.route('/kredily/component/list', type='json', auth='user')
    def component_list(self, search=''):
        return request.env['kredily.salary.rule'].get_recurring_list(search=search)

    @http.route('/kredily/component/create', type='json', auth='user')
    def component_create(self, vals):
        result = request.env['kredily.salary.rule'].create_recurring(vals)
        self._log_activity('Create Salary Component')
        return result

    @http.route('/kredily/component/update', type='json', auth='user')
    def component_update(self, rule_id, vals):
        return request.env['kredily.salary.rule'].update_recurring(rule_id, vals)

    @http.route('/kredily/component/delete', type='json', auth='user')
    def component_delete(self, rule_id):
        return request.env['kredily.salary.rule'].delete_recurring(rule_id)

    @http.route('/kredily/component/toggle', type='json', auth='user')
    def component_toggle(self, rule_id):
        return request.env['kredily.salary.rule'].toggle_recurring(rule_id)

    # ── Payout Settings ────────────────────────────────────────

    @http.route('/kredily/payout_settings/employees', type='json', auth='user')
    def payout_settings_employees(self, search=''):
        return request.env['hr.employee'].get_payout_employee_list(search=search)

    @http.route('/kredily/payout_settings/update', type='json', auth='user')
    def payout_settings_update(self, emp_id, vals):
        return request.env['hr.employee'].update_payout_employee(emp_id, vals)

    # ── Assign Structure ───────────────────────────────────────
    @http.route('/kredily/assign_structure/list', type='json', auth='user')
    def assign_structure_list(self, page=1, per_page=100, search='', annual=True,
                              department_id=None, structure_id=None):
        import math
        env = request.env
        domain = [('active', '=', True)]
        if search:
            domain += ['|', '|',
                       ('name', 'ilike', search),
                       ('kredily_employee_code', 'ilike', search),
                       ('barcode', 'ilike', search)]
        if department_id:
            domain.append(('department_id', '=', int(department_id)))
        if structure_id:
            # Only employees whose *current* (latest) contract uses this structure.
            emp_ids = set()
            for c in env['hr.contract'].search([
                    ('kredily_struct_id', '=', int(structure_id)),
                    ('state', 'not in', ['cancel'])]):
                latest = env['hr.contract'].search(
                    [('employee_id', '=', c.employee_id.id), ('state', 'not in', ['cancel'])],
                    order='date_start desc', limit=1)
                if latest.kredily_struct_id.id == int(structure_id):
                    emp_ids.add(c.employee_id.id)
            domain.append(('id', 'in', list(emp_ids)))
        total = env['hr.employee'].search_count(domain)
        offset = (max(1, int(page)) - 1) * int(per_page)
        employees = env['hr.employee'].search(
            domain, limit=int(per_page), offset=offset, order='name asc')

        COLORS = [
            '#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32',
            '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5',
        ]
        STRUCT_COLORS = ['#1565c0', '#00897b', '#7b1fa2', '#e65100', '#2e7d32']

        settings = env['kredily.payroll.settings'].get_settings()
        allow_override = settings.get('allow_individual_pf_esi_override', True)

        # Salary View columns. Amounts come from the company formula
        # (models/kredily_salary_formula.py) - the same one Run Payroll uses.
        # 'ABC' is not part of the formula and stays blank.
        component_names = ['Overtime', 'Basic', 'HRA', 'ABC', 'ESI Employer', 'PF Employer',
                           'Special Allowances', 'PF Employee', 'ESI Employee',
                           'Gross Salary', 'Net Salary']
        rows = []
        for emp in employees:
            contract = env['hr.contract'].search(
                [('employee_id', '=', emp.id), ('state', 'not in', ['cancel'])],
                order='date_start desc', limit=1)

            monthly = float(contract.wage) if contract and contract.wage else 0.0
            scale = 12 if annual else 1
            ctc = round(monthly * scale)

            struct = None
            if contract:
                for fname in ('kredily_struct_id',):
                    try:
                        s = getattr(contract, fname, None)
                        # structure_type_id is a different model (no salary rules) - skip it.
                        if s and s.id and s._name == 'kredily.payroll.structure':
                            struct = s
                            break
                    except Exception:
                        pass

            struct_name = struct.name if struct else ''
            struct_color = STRUCT_COLORS[struct.id % len(STRUCT_COLORS)] if struct else '#1565c0'

            pf_has = settings.get('has_pf', True)
            if allow_override and (not emp.kredily_pf_applicable or emp.kredily_pf_override):
                pf_has = False
            esi_has = bool(settings.get('has_esi', True) and esi_wage_eligible(monthly))
            if allow_override and (not emp.kredily_esi_applicable or emp.kredily_esi_override):
                esi_has = False

            b = standard_breakup(monthly, pf_applicable=pf_has, esi_applicable=esi_has,
                                 **breakup_kwargs(settings, emp))
            f = {k: round(v * scale) for k, v in b.items() if k != 'ctc'}
            basic, hra, special = f['basic'], f['hra'], f['special_allowance']
            employee_pf, pf_emp = f['pf_employee'], f['pf_employer']
            employee_esi, esi_emp = f['esi_employee'], f['esi_employer']
            dummy_overtime = 0

            comps = {
                'Overtime': dummy_overtime,
                'Basic': basic,
                'HRA': hra,
                'ABC': None,
                'ESI Employer': esi_emp,
                'PF Employer': pf_emp,
                'Special Allowances': special,
                'PF Employee': employee_pf,
                'ESI Employee': employee_esi,
                'Gross Salary': f['gross'],
                'Net Salary': f['net'],
            }

            parts = emp.name.strip().split()
            initials = (parts[0][0] + (parts[-1][0] if len(parts) > 1 else '')).upper()

            rows.append({
                'id': emp.id,
                'entry_id': emp._payroll_id(),
                'emp_code': emp._payroll_id(),
                'name': emp.name,
                'avatar': initials,
                'avatar_color': COLORS[emp.id % len(COLORS)],
                'location': (emp.work_location_id.name
                             if getattr(emp, 'work_location_id', None)
                             and emp.work_location_id else ''),
                'department': emp.department_id.name if emp.department_id else '',
                'designation': (emp.job_id.name
                                if getattr(emp, 'job_id', None) and emp.job_id else ''),
                'structure_id': struct.id if struct else False,
                'structure_name': struct_name,
                'structure_initial': struct_name[0].upper() if struct_name else '',
                'structure_color': struct_color,
                'effective_date': contract.date_start.strftime('%Y-%m-%d') if contract and contract.date_start else '',
                'rules_applied': [struct_name] if struct_name else [],
                'ctc': ctc,
                'overtime': dummy_overtime,
                'basic': basic,
                'hra': hra,
                'travel': None,
                'medical': None,
                'esi_employer': esi_emp,
                'pf_employer': pf_emp,
                'employee_pf': employee_pf,
                'employee_esi': employee_esi,
                'special': special,
                'medical_allowance': None,
                'hostel_allowance': None,
                'petrol_allowance': None,
                'comps': comps,
            })

        pages = max(1, math.ceil(total / int(per_page))) if per_page else 1
        departments = [{'id': d.id, 'name': d.name}
                       for d in env['hr.department'].search([], order='name asc')]
        return {'rows': rows, 'total': total, 'page': int(page), 'pages': pages,
                'components': component_names, 'departments': departments}

    def _build_pf_esi_row(self, emp):
        env = request.env
        COLORS = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32',
                  '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5']

        settings = env['kredily.payroll.settings'].get_settings()
        allow_override = settings.get('allow_individual_pf_esi_override', True)

        pf_has = settings.get('has_pf', True)
        if allow_override and (not emp.kredily_pf_applicable or emp.kredily_pf_override):
            pf_has = False

        contract = env['hr.contract'].search(
            [('employee_id', '=', emp.id), ('state', 'not in', ['cancel'])],
            order='date_start desc', limit=1)
        monthly = float(contract.wage) if contract and contract.wage else 0.0

        esi_has = bool(settings.get('has_esi', True) and esi_wage_eligible(monthly))
        if allow_override and (not emp.kredily_esi_applicable or emp.kredily_esi_override):
            esi_has = False
        parts_ = standard_breakup(monthly, pf_applicable=pf_has, esi_applicable=esi_has,
                                  **breakup_kwargs(settings, emp))
        pf_monthly = round(parts_['pf_employer'])
        esi_employee = round(parts_['esi_employee'])
        esi_employer = round(parts_['esi_employer'])

        parts = emp.name.strip().split()
        initials = (parts[0][0] + (parts[-1][0] if len(parts) > 1 else '')).upper() if parts else 'U'

        joined_date = emp.kredily_pf_date_joined or getattr(emp, 'kredily_date_of_joining', False)

        return {
            'id': emp.id,
            'emp_code': emp._payroll_id(),
            'name': emp.name.upper(),
            'initials': initials,
            'color': COLORS[emp.id % len(COLORS)],
            'pfApplicable': emp.kredily_pf_applicable,
            'pfNumber': emp.kredily_pf_number or '',
            'pfDateJoined': joined_date.isoformat() if joined_date else '',
            'uan': emp.kredily_uan or '',
            'epsNum': emp.kredily_eps_number or '',
            'pfOverride': emp.kredily_pf_override,
            'pfEmployer': pf_monthly,
            'pfEmployee': pf_monthly,
            'vpf': emp.kredily_vpf or 0,
            'includeEdliInCtc': emp.kredily_edli_admin_charges,
            'esiApplicable': emp.kredily_esi_applicable,
            'esiNumber': emp.kredily_esi_number or '',
            'esiOverride': emp.kredily_esi_override,
            'esiEmployee': esi_employee,
            'esiEmployer': esi_employer,
            'indivPfEffDate': emp.kredily_pf_eff_date.isoformat() if emp.kredily_pf_eff_date else '',
            'indivPfOverride': emp.kredily_pf_override,
            'indivPfEmployee': emp.kredily_pf_employee_note or '',
            'indivPfEmployer': emp.kredily_pf_employer_note or '',
            'indivExcludePfFromCTC': emp.kredily_exclude_pf_from_ctc,
            'indivStatutoryMinimum': emp.kredily_statutory_minimum,
            'indivEdliAdminCharges': emp.kredily_edli_admin_charges,
            'indivEsiEffDate': emp.kredily_esi_eff_date.isoformat() if emp.kredily_esi_eff_date else '',
            'indivEsiOverride': emp.kredily_esi_override,
            'indivEsiEmployee': emp.kredily_esi_employee_note or '.0075 * Gross',
            'indivEsiEmployer': emp.kredily_esi_employer_note or '.0325 * Gross',
        }

    @http.route('/kredily/pf_esi_overview/list', type='json', auth='user')
    def pf_esi_overview_list(self):
        env = request.env
        employees = env['hr.employee'].search([('active', '=', True)], order='name asc')
        return {'rows': [self._build_pf_esi_row(emp) for emp in employees]}

    @http.route('/kredily/pf_esi_overview/update_individual', type='json', auth='user')
    def pf_esi_overview_update_individual(self, employee_id, vals):
        env = request.env
        emp = env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return False

        # Strict mode: with "Allow individual override" off, the company settings are final.
        if not env['kredily.payroll.settings'].get_settings().get('allow_individual_pf_esi_override', True):
            return False

        field_map = {
            'pfApplicable': 'kredily_pf_applicable',
            'pfNumber': 'kredily_pf_number',
            'pfDateJoined': 'kredily_pf_date_joined',
            'uan': 'kredily_uan',
            'epsNum': 'kredily_eps_number',
            'vpf': 'kredily_vpf',
            'pfEffDate': 'kredily_pf_eff_date',
            'pfOverride': 'kredily_pf_override',
            'pfEmployeeNote': 'kredily_pf_employee_note',
            'pfEmployerNote': 'kredily_pf_employer_note',
            'excludePfFromCTC': 'kredily_exclude_pf_from_ctc',
            'statutoryMinimum': 'kredily_statutory_minimum',
            'edliAdminCharges': 'kredily_edli_admin_charges',
            'esiApplicable': 'kredily_esi_applicable',
            'esiNumber': 'kredily_esi_number',
            'esiEffDate': 'kredily_esi_eff_date',
            'esiOverride': 'kredily_esi_override',
            'esiEmployeeNote': 'kredily_esi_employee_note',
            'esiEmployerNote': 'kredily_esi_employer_note',
        }
        write_vals = {}
        for key, field_name in field_map.items():
            if key not in vals:
                continue
            value = vals[key]
            if field_name in ('kredily_pf_date_joined', 'kredily_pf_eff_date', 'kredily_esi_eff_date'):
                value = value or False
            write_vals[field_name] = value
        emp.write(write_vals)
        touched = set(write_vals)
        pf_touched = any(k.startswith('kredily_pf') or k in ('kredily_uan', 'kredily_eps_number', 'kredily_vpf',
                                                              'kredily_exclude_pf_from_ctc', 'kredily_statutory_minimum',
                                                              'kredily_edli_admin_charges') for k in touched)
        esi_touched = any(k.startswith('kredily_esi') for k in touched)
        Audit = env['kredily.compliance.audit.log']
        if pf_touched:
            Audit.record('PF Employee Update', 1)
        if esi_touched:
            Audit.record('ESI Employee Update', 1)

        return self._build_pf_esi_row(emp)

    @http.route('/kredily/payslip/preview', type='http', auth='user', methods=['GET'], csrf=False)
    def payslip_format_preview(self, format='1', **kwargs):
        """Sample payslip in design `format`, built from a real pay register row."""
        env = request.env
        if format not in PAYSLIP_FORMATS:
            return request.make_response('Unknown payslip format.', status=400)
        rec = env['kredily.pay.register'].search(
            [('employee_id.active', '=', True)], order='payroll_status desc, id desc', limit=1)
        if not rec:
            return request.make_response('No pay register data to preview.', status=404)
        return request.make_response(rec._payslip_pdf(format), headers=[
            ('Content-Type', 'application/pdf'),
            ('Content-Disposition', 'inline; filename="payslip_format_%s.pdf"' % format)])

    @http.route('/kredily/payout/bank_file', type='http', auth='user', methods=['GET'], csrf=False)
    def payout_bank_file(self, payroll_id, **kwargs):
        name, data, count, skipped = request.env['kredily.pay.register'].build_bank_file(int(payroll_id))
        if not count:
            return request.make_response(
                'No unpaid, completed salaries with bank details to export.', status=404)
        request.env['kredily.compliance.audit.log'].record('Bank Payment File', count)
        return request.make_response(data, headers=[
            ('Content-Type', 'text/csv'),
            ('Content-Disposition', 'attachment; filename="%s"' % name),
            ('X-Kredily-Skipped', str(skipped))])

    # ── Bank Integration ───────────────────────────────────────
    def _bank_call(self, fn, *args, **kwargs):
        try:
            return {'success': True, 'data': fn(*args, **kwargs)}
        except UserError as e:
            return {'success': False, 'error': str(e.args[0] if e.args else e)}

    @http.route('/kredily/bank/config', type='json', auth='user')
    def bank_config(self):
        return request.env['kredily.bank.account'].get_config()

    @http.route('/kredily/bank/save', type='json', auth='user')
    def bank_save(self, provider, vals):
        return self._bank_call(request.env['kredily.bank.account'].save_config, provider, vals)

    @http.route('/kredily/bank/enable', type='json', auth='user')
    def bank_enable(self, provider, enabled):
        return self._bank_call(request.env['kredily.bank.account'].set_enabled, provider, enabled)

    @http.route('/kredily/bank/refresh', type='json', auth='user')
    def bank_refresh(self, provider):
        return self._bank_call(request.env['kredily.bank.account'].refresh_status, provider)

    @http.route('/kredily/bank/add_funds', type='json', auth='user')
    def bank_add_funds(self, amount, note=''):
        return self._bank_call(request.env['kredily.bank.account'].add_funds, amount, note)

    @http.route('/kredily/bank/statement', type='json', auth='user')
    def bank_statement(self, provider, search='', limit=20, offset=0):
        return request.env['kredily.bank.account'].statement(provider, search, limit, offset)

    # ── Declarations (employee side) ───────────────────────────
    @http.route('/kredily/my_pay/declaration', type='json', auth='user')
    def my_pay_declaration(self):
        emp = request.env.user.employee_id
        if not emp:
            return {'found': False}
        return dict(request.env['kredily.declaration'].employee_view(emp), found=True)

    @http.route('/kredily/my_pay/declaration/save', type='json', auth='user')
    def my_pay_declaration_save(self, regime, items):
        emp = request.env.user.employee_id
        if not emp:
            return {'success': False, 'error': 'No employee profile is linked to your user.'}
        try:
            data = request.env['kredily.declaration'].employee_submit(emp, regime, items)
        except UserError as e:
            return {'success': False, 'error': str(e.args[0] if e.args else e)}
        return {'success': True, 'data': data}

    # ── Professional Tax ───────────────────────────────────────
    # ── Bulk imports (CSV / XLSX) ──────────────────────────────
    @staticmethod
    def _read_upload_table(upload):
        """Rows of an uploaded .csv or .xlsx as dicts keyed by lower-cased header."""
        import xml.etree.ElementTree as ET
        import zipfile
        name = (upload.filename or '').lower()
        data = upload.read()
        if name.endswith('.csv'):
            reader = csv.DictReader(io.StringIO(data.decode('utf-8-sig', errors='ignore')))
            return [{(k or '').strip().lower(): (v or '').strip() for k, v in r.items()} for r in reader]
        if not name.endswith('.xlsx'):
            raise UserError('Upload a .csv or .xlsx file.')
        ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            shared = []
            if 'xl/sharedStrings.xml' in z.namelist():
                for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', ns):
                    shared.append(''.join(t.text or '' for t in si.iter('{%s}t' % ns['m'])))
            sheet = ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
        table = []
        for row in sheet.iter('{%s}row' % ns['m']):
            cells = {}
            for c in row.findall('m:c', ns):
                col = ''.join(ch for ch in c.get('r') if ch.isalpha())
                v = c.find('m:v', ns)
                inline = c.find('m:is', ns)
                if c.get('t') == 's' and v is not None:
                    text = shared[int(v.text)]
                elif inline is not None:
                    text = ''.join(t.text or '' for t in inline.iter('{%s}t' % ns['m']))
                else:
                    text = v.text if v is not None else ''
                cells[col] = (text or '').strip()
            table.append(cells)
        if not table:
            return []
        header = {col: (txt or '').strip().lower() for col, txt in table[0].items()}
        return [{h: r.get(col, '') for col, h in header.items() if h} for r in table[1:]]

    def _import_response(self, runner):
        upload = request.httprequest.files.get('file')
        if not upload or not upload.filename:
            result = {'updated': 0, 'errors': ['No file received.']}
        else:
            try:
                result = runner(self._read_upload_table(upload))
            except UserError as e:
                result = {'updated': 0, 'errors': [str(e.args[0] if e.args else e)]}
            except Exception as e:  # malformed workbook etc.
                _logger.exception('Bulk import failed')
                result = {'updated': 0, 'errors': ['Could not read the file: %s' % e]}
        return request.make_response(json.dumps(result), headers=[('Content-Type', 'application/json')])

    @http.route('/kredily/import/pt', type='http', auth='user', methods=['POST'], csrf=False)
    def import_pt(self, **kwargs):
        env = request.env
        return self._import_response(lambda rows: env['hr.employee'].import_pt_rows(rows))

    @http.route('/kredily/import/payout', type='http', auth='user', methods=['POST'], csrf=False)
    def import_payout(self, **kwargs):
        env = request.env
        return self._import_response(lambda rows: env['hr.employee'].import_payout_rows(rows))

    # ── Form 16 ────────────────────────────────────────────────
    @http.route('/kredily/form16/list', type='json', auth='user')
    def form16_list(self, fy, search=''):
        return request.env['kredily.form16'].list_rows(fy, search)

    @http.route('/kredily/form16/generate', type='json', auth='user')
    def form16_generate(self, fy):
        return self._bank_call(request.env['kredily.form16'].generate, fy)

    @http.route('/kredily/form16/release', type='json', auth='user')
    def form16_release(self, fy):
        return self._bank_call(request.env['kredily.form16'].release, fy)

    @http.route('/kredily/form16/download', type='http', auth='user', methods=['GET'], csrf=False)
    def form16_download(self, record_id, **kwargs):
        rec = request.env['kredily.form16'].sudo().browse(int(record_id))
        user = request.env.user
        is_admin = user.has_group('base.group_system') or user.has_group('hr.group_hr_manager')
        own = rec.employee_id == user.employee_id and rec.released_on
        if not rec.exists() or not rec.pdf or not (is_admin or own):
            return request.make_response('Form 16 not available.', status=404)
        name = re.sub(r'[^A-Za-z0-9_-]+', '_', rec.employee_id.name or 'employee')
        return request.make_response(base64.b64decode(rec.pdf), headers=[
            ('Content-Type', 'application/pdf'),
            ('Content-Disposition', 'attachment; filename="Form16_%s_%s.pdf"' % (name, rec.financial_year))])

    @http.route('/kredily/my_pay/form16', type='json', auth='user')
    def my_pay_form16(self):
        emp = request.env.user.employee_id
        return request.env['kredily.form16'].my_forms(emp) if emp else []

    @http.route('/kredily/attendance/rules/resend_reminder', type='json', auth='user')
    def attendance_rules_resend_reminder(self):
        """Nudge every active employee to review their attendance rule (a note on
        their employee record, which also notifies followers)."""
        if not (request.env.user.has_group('base.group_system') or request.env.user.has_group('hr.group_hr_manager')):
            return {'success': False, 'error': 'Only HR can send reminders.'}
        employees = request.env['hr.employee'].search([('active', '=', True)])
        for emp in employees:
            emp.message_post(body='Reminder: please review the attendance rule assigned to you.',
                             message_type='comment', subtype_xmlid='mail.mt_note')
        request.env['kredily.compliance.audit.log'].record('Attendance Rule Reminder', len(employees))
        return {'success': True, 'count': len(employees)}

    @http.route('/kredily/pt/config', type='json', auth='user')
    def pt_config(self, state=''):
        Slab = request.env['kredily.pt.slab']
        return {'states': Slab.states(), 'slabs': Slab.slabs_for(state) if state else []}

    @http.route('/kredily/pt/slab_update', type='json', auth='user')
    def pt_slab_update(self, slab_id, amount, feb_amount=0):
        if not request.env.user.has_group('base.group_system'):
            return {'success': False, 'error': 'Only administrators can change PT slabs.'}
        slab = request.env['kredily.pt.slab'].sudo().browse(int(slab_id))
        if not slab.exists():
            return {'success': False, 'error': 'Slab not found.'}
        try:
            slab.write({'amount': max(float(amount), 0.0), 'feb_amount': max(float(feb_amount or 0), 0.0)})
        except (TypeError, ValueError):
            return {'success': False, 'error': 'Enter valid amounts.'}
        return {'success': True}

    @http.route('/kredily/pt_overview/update', type='json', auth='user')
    def pt_overview_update(self, employee_id, applicable=True, state=''):
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found.'}
        states = request.env['kredily.pt.slab'].states()
        state = (state or '').strip()
        if state and state.lower() not in {x.lower() for x in states}:
            return {'success': False, 'error': 'No PT slabs are defined for "%s".' % state}
        vals = {'kredily_pt_applicable': bool(applicable)}
        if state or state == '':
            vals['kredily_pt_state'] = state or False
        emp.write(vals)
        request.env['kredily.compliance.audit.log'].record('PT Employee Update', 1)
        return {'success': True}

    @http.route('/kredily/pt_overview/list', type='json', auth='user')
    def pt_overview_list(self):
        env = request.env
        employees = env['hr.employee'].search([('active', '=', True)], order='name asc')

        COLORS = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32',
                  '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5']

        settings = env['kredily.payroll.settings'].get_settings()
        has_pt = settings.get('has_pt', False)
        today = datetime.date.today()
        pt_live = has_pt and effective_on(settings, 'pt_effective_date', today.replace(day=1))
        Register = env['kredily.pay.register']
        latest_gross = {}
        for reg in Register.search([('employee_id', 'in', employees.ids)], order='id'):
            if reg.payroll_id.period_start:
                latest_gross[reg.employee_id.id] = (reg.payroll_id.period_start, reg.gross)

        rows = []
        for emp in employees:
            parts = emp.name.strip().split()
            initials = (parts[0][0] + (parts[-1][0] if len(parts) > 1 else '')).upper() if parts else 'U'

            work_location = emp.work_location_id if getattr(emp, 'work_location_id', None) else False
            pt_state = emp._kredily_pt_state(settings) or ''
            applicable, amount = False, 0
            if pt_live and emp.kredily_pt_applicable and pt_state:
                in_scope = settings.get('pt_all_states', True) or pt_state.lower() in {
                    x.lower() for x in settings.get('pt_states') or []}
                if in_scope:
                    applicable = True
                    gross = (latest_gross.get(emp.id) or (None, 0))[1]
                    amount = env['kredily.pt.slab'].monthly_pt(
                        pt_state, gross, month=today.month, gender=emp.gender)

            rows.append({
                'id': emp.id,
                'emp_code': emp._payroll_id(),
                'name': emp.name.upper(),
                'initials': initials,
                'color': COLORS[emp.id % len(COLORS)],
                'workLocation': work_location.name if work_location else '',
                'ptApplicable': applicable,
                'ptEmployeeFlag': bool(emp.kredily_pt_applicable),
                'ptState': pt_state,
                'ptStateOverride': emp.kredily_pt_state or '',
                'ptAmount': amount,
            })

        return {'rows': rows}

    @http.route('/kredily/assign_structure/structures', type='json', auth='user')
    def assign_structure_structures(self):
        try:
            structs = request.env['kredily.payroll.structure'].search([], order='name asc')
            return [{'id': s.id, 'name': s.name} for s in structs]
        except Exception:
            return []

    @http.route('/kredily/assign_structure/update', type='json', auth='user')
    def assign_structure_update(self, employee_id, wage=None, effective_date=None, **kwargs):
        try:
            emp_id = int(employee_id)
            contract = request.env['hr.contract'].search(
                [('employee_id', '=', emp_id),
                 ('state', 'not in', ['cancel'])],
                order='date_start desc', limit=1)
            start_date = fields.Date.from_string(effective_date) if effective_date else datetime.date.today()
            if wage is not None:
                wage_val = float(wage)
                if contract:
                    vals = {'wage': wage_val}
                    if effective_date:
                        vals['date_start'] = start_date
                    contract.write(vals)
                else:
                    emp = request.env['hr.employee'].browse(emp_id)
                    calendar = emp.resource_calendar_id or request.env.company.resource_calendar_id
                    request.env['hr.contract'].create({
                        'name': 'Contract - {}'.format(emp.name),
                        'employee_id': emp_id,
                        'wage': wage_val,
                        'state': 'open',
                        'date_start': start_date,
                        'resource_calendar_id': calendar.id if calendar else False,
                    })
            elif effective_date and contract:
                contract.write({'date_start': start_date})
            self._log_activity('Revise Salary')
            return {'success': True}
        except Exception as e:
            _logger.exception('Error revising salary for employee %s', employee_id)
            return {'success': False, 'error': str(e)}

    @http.route('/kredily/assign_structure/unassign', type='json', auth='user')
    def assign_structure_unassign(self, employee_id):
        try:
            contract = request.env['hr.contract'].search(
                [('employee_id', '=', int(employee_id)),
                 ('state', 'not in', ['cancel'])],
                order='date_start desc', limit=1)
            if contract:
                contract.write({'kredily_struct_id': False})
            self._log_activity('Unassign Salary Structure')
            return {'success': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    def _check_structure_assignment(self, contract, structure):
        """Return a list of reason codes ('ctc_zero', 'negative_special_allowance')
        that block assigning `structure` to `contract`. Delegates the actual
        rule math to kredily.payroll.structure.kredily_compute_rules (shared with
        Pay Register's real computation), so this reflects exactly what the
        structure would produce for this employee's CTC."""
        reasons = []
        if not contract.wage:
            reasons.append('ctc_zero')
            return reasons

        for rule_res in structure.kredily_compute_rules(contract.wage, employee=contract.employee_id):
            if 'special' in (rule_res['name'] or '').lower() and rule_res['amount'] < 0:
                reasons.append('negative_special_allowance')
                break

        return reasons

    @http.route('/kredily/assign_structure/assign', type='json', auth='user')
    def assign_structure_assign(self, employee_ids, structure_id, effective_date=None):
        passed = []
        failed = []
        blocked_reasons = set()
        try:
            structure = request.env['kredily.payroll.structure'].browse(int(structure_id))
            for emp_id in employee_ids:
                emp = request.env['hr.employee'].browse(int(emp_id))
                emp_name = emp.name or f'Employee {emp_id}'
                contract = request.env['hr.contract'].search(
                    [('employee_id', '=', int(emp_id)),
                     ('state', 'not in', ['cancel'])],
                    order='date_start desc', limit=1)
                if not contract:
                    contract = request.env['hr.contract'].create({
                        'name': f'Contract - {emp_name}',
                        'employee_id': emp.id,
                        'company_id': (emp.company_id.id or request.env.company.id),
                        'resource_calendar_id': (emp.resource_calendar_id.id
                                                  or request.env.company.resource_calendar_id.id),
                        'wage': 0,
                        'date_start': fields.Date.context_today(request.env['hr.contract']),
                        'state': 'open',
                    })

                if not structure.exists():
                    failed.append(emp_name)
                    continue

                reasons = self._check_structure_assignment(contract, structure)
                if reasons:
                    blocked_reasons.update(reasons)
                    failed.append(emp_name)
                    continue

                contract.write({'kredily_struct_id': structure.id})
                passed.append(emp_name)
            request.env['payroll.audit.history'].sudo().create({
                'schedule_on': fields.Datetime.now(),
                'request_type': 'Assign Salary Structure',
                'status': 'completed' if not failed else ('failed' if not passed else 'completed'),
                'outcome_pass': len(passed),
                'outcome_fail': len(failed),
                'actioned_by': request.env.user.name,
            })
            if passed or failed:
                request.env['kredily.compliance.audit.log'].record(
                    'Assign Salary Structure', len(passed) or len(failed),
                    status='completed' if passed else 'failed')
            result = {'success': True, 'passed': passed, 'failed': failed}
            if blocked_reasons:
                result['blocked_reasons'] = sorted(blocked_reasons)
            return result
        except Exception as e:
            return {'success': False, 'error': str(e), 'passed': passed, 'failed': failed}

    # ── Audit History List ───────────────────────────────────────
    @http.route('/kredily/audit/list', type='json', auth='user')
    def audit_list(self):
        records = request.env['payroll.audit.history'].sudo().search([], order='schedule_on desc', limit=200)
        rows = []
        for rec in records:
            rows.append({
                'id': rec.id,
                'scheduleOn': rec.schedule_on.strftime('%B %d, %Y, %I:%M %p') if rec.schedule_on else '',
                'requestType': rec.request_type,
                'status': rec.status,
                'pass': rec.outcome_pass,
                'fail': rec.outcome_fail,
                'actionedBy': rec.actioned_by or '',
                'isLink': False,
            })
        return {'rows': rows}

    # ── Audit History Download ─────────────────────────────────
    @http.route('/kredily/audit/download', type='http', auth='user', methods=['GET'], csrf=False)
    def audit_download(self, request_type='Calculate Monthly Salary.', actioned_by='', schedule_on='', **kwargs):
        try:
            import xlsxwriter
        except ImportError:
            return request.make_response('xlsxwriter not available', status=500)

        output = io.BytesIO()
        workbook = xlsxwriter.Workbook(output, {'in_memory': True})
        worksheet = workbook.add_worksheet('Sheet')

        # Column widths to match screenshot
        worksheet.set_column(0, 0, 14)
        worksheet.set_column(1, 1, 18)
        worksheet.set_column(2, 2, 28)
        worksheet.set_column(3, 3, 12)
        worksheet.set_column(4, 4, 38)

        # Row height
        worksheet.set_row(0, 30)
        worksheet.set_row(1, 20)

        # Blue header format (matching screenshot)
        hdr = workbook.add_format({
            'bold': True,
            'bg_color': '#00B0F0',
            'font_color': '#000000',
            'align': 'center',
            'valign': 'vcenter',
            'border': 1,
            'font_size': 11,
        })
        # Data cell format
        cell = workbook.add_format({
            'align': 'center',
            'valign': 'vcenter',
            'border': 1,
            'font_size': 11,
        })

        # Headers
        for col, h in enumerate(['Employee ID', 'Employee Name', 'Request Type', 'Status', 'Details']):
            worksheet.write(0, col, h, hdr)

        # Details text per request type
        details_map = {
            'Calculate Monthly Salary.': 'Monthly Salary is being calculated.',
            'Employee Update': 'Employee records have been updated.',
        }
        details = details_map.get(request_type, request_type + ' processed successfully.')

        worksheet.write(1, 0, '-', cell)
        worksheet.write(1, 1, '-', cell)
        worksheet.write(1, 2, request_type, cell)
        worksheet.write(1, 3, 'Success', cell)
        worksheet.write(1, 4, details, cell)

        workbook.close()
        output.seek(0)

        safe_name = request_type.lower().replace(' ', '_').rstrip('.')
        filename = f'{safe_name}_result.xlsx'

        return request.make_response(
            output.read(),
            headers=[
                ('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
                ('Content-Disposition', f'attachment; filename="{filename}"'),
            ]
        )


    @http.route('/kredily/payroll/insights', type='json', auth='user')
    def payroll_insights(self, months=6):
        return request.env['kredily.pay.register'].payroll_insights(months)

    @http.route('/kredily/f24q/overview', type='json', auth='user')
    def f24q_overview(self, fy):
        return self._bank_call(request.env['kredily.tds.challan'].overview, fy)

    @http.route('/kredily/f24q/challan/add', type='json', auth='user')
    def f24q_challan_add(self, vals):
        return self._bank_call(request.env['kredily.tds.challan'].add_challan, vals)

    @http.route('/kredily/f24q/challan/delete', type='json', auth='user')
    def f24q_challan_delete(self, challan_id):
        return self._bank_call(request.env['kredily.tds.challan'].delete_challan, challan_id)

    # ── Challan Export ─────────────────────────────────────────
    @http.route('/kredily/challan/export', type='http', auth='user', methods=['GET'], csrf=False)
    def challan_export(self, quarter='q4', financial_year='2026-2027', **kwargs):
        import xlsxwriter
        output = io.BytesIO()
        workbook = xlsxwriter.Workbook(output, {'in_memory': True})
        worksheet = workbook.add_worksheet('Sheet')

        headers = [
            'Payroll Month', 'Challan Serial No.', 'Total Challan Amount',
            'TDS', 'Health and Education Cess', 'Surcharge', 'Interest',
            'Others', 'Late Fee', 'BSR Code', 'Voucher Date',
            'Bank Name', 'Cheque No.', 'Payment Date', 'Bank Challan No.',
            'Minor Head of Challan',
        ]

        hdr_fmt = workbook.add_format({
            'bold': True, 'bg_color': '#00B0F0', 'font_color': '#000000',
            'align': 'center', 'valign': 'vcenter', 'border': 1, 'font_size': 10,
        })

        worksheet.set_row(0, 22)
        for col, h in enumerate(headers):
            worksheet.set_column(col, col, max(len(h) + 4, 16))
            worksheet.write(0, col, h, hdr_fmt)

        for r_idx, data_row in enumerate(request.env['kredily.tds.challan'].export_rows(financial_year, quarter), start=1):
            for c_idx, val in enumerate(data_row):
                worksheet.write(r_idx, c_idx, val)

        workbook.close()
        output.seek(0)

        q_num = quarter.replace('q', '')
        filename = f'challan_quarter_{q_num}.xlsx'
        return request.make_response(output.read(), headers=[
            ('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
            ('Content-Disposition', f'attachment; filename="{filename}"'),
        ])

    # ── Salary Structures (Dashboard) ──────────────────────────
    @http.route('/kredily/salary_structure/list', type='json', auth='user')
    def salary_structure_list(self):
        env = request.env
        structures = env['kredily.payroll.structure'].search([])
        
        default_struct_id = int(env['ir.config_parameter'].sudo().get_param('kredily.default_struct_id', 0))
        if not default_struct_id and structures:
            default_struct_id = structures[0].id
            
        emp_sets = {}
        for c in env['hr.contract'].search([('kredily_struct_id', 'in', structures.ids), ('state', 'not in', ['cancel'])]):
            if c.employee_id:
                emp_sets.setdefault(c.kredily_struct_id.id, set()).add(c.employee_id.id)
        emp_count_by_struct = {k: len(v) for k, v in emp_sets.items()}
        rows = []
        for s in structures:
            emp_count = emp_count_by_struct.get(s.id, 0)
            
            earnings = []
            deductions = []
            
            for rule in s.rule_ids:
                is_ded = (rule.category_id.code == 'DED' or 
                          rule.category_id.code == 'COMP' or 
                          rule.is_employer_contribution or 
                          'deduction' in rule.name.lower() or 
                          'pf' in rule.name.lower() or 
                          'esi' in rule.name.lower() or 
                          'tax' in rule.name.lower())
                
                calc_text = 'System Calculated'
                if rule.amount_select == 'fix':
                    calc_text = str(rule.amount_fix)
                elif rule.amount_select == 'percentage':
                    base_name = rule.amount_percentage_base or 'BASIC'
                    calc_text = f"{base_name} * {rule.amount_percentage / 100.0}"
                elif rule.amount_python_compute:
                    calc_text = rule.amount_python_compute.strip().replace('\n', ' ')
                    if 'contract.wage' in calc_text:
                        calc_text = 'CTC * 0.45' if '0.45' in calc_text else 'System Calculated'
                if rule.name.strip().lower() == 'basic':
                    default_pct = env['kredily.payroll.settings'].get_settings().get('basic_pct') or 45.0
                    calc_text = '%g%% OF CTC' % (s.kredily_basic_pct or default_pct)

                # Friendly labels for the reserved default-template rules,
                # instead of raw python formula text or the generic fallback.
                reserved_calc_labels = {
                    'hra': '0',
                    'special allowances': 'Balancing Amount of CTC',
                    'pf employer': 'System Calculated',
                    'esi employer': 'System Calculated',
                }
                if rule.name.lower() in reserved_calc_labels:
                    calc_text = reserved_calc_labels[rule.name.lower()]

                rule_data = {
                    'name': rule.name,
                    'calc': calc_text
                }
                
                if is_ded:
                    deductions.append(rule_data)
                else:
                    earnings.append(rule_data)
                    
            is_system = bool(env['ir.model.data'].search_count([
                ('model', '=', 'kredily.payroll.structure'), ('res_id', '=', s.id),
            ]))
            rows.append({
                'id': s.id,
                'name': s.name,
                'description': s.note or '',
                'employees': emp_count,
                'isDefault': (s.id == default_struct_id),
                'isSystem': is_system,
                'earnings': earnings,
                'deductions': deductions
            })
            
        return {'structures': rows}

    @http.route('/kredily/salary_structure/create', type='json', auth='user')
    def salary_structure_create(self, name, type):
        try:
            env = request.env
            parent = env.ref('kredily.structure_base', False)
            existing_count = env['kredily.payroll.structure'].search_count([])
            code = f'KSTRUCT_{existing_count + 1}'
            struct = env['kredily.payroll.structure'].create({
                'name': f"{name}_{existing_count + 1}",
                'code': code,
                'parent_id': parent.id if parent else False,
            })

            # Seed the new structure with the standard default template
            # (Basic / HRA / Special Allowances / Overtime earnings,
            # PF Employer / ESI Employer deductions) so it opens matching
            # the Sample Salary Structure layout, ready to edit.
            default_earnings = [
                {'name': 'Basic', 'calc': '0'},
                {'name': 'HRA', 'calc': '0'},
                {'name': 'Special Allowances', 'calc': 'Balancing Amount of CTC'},
                {'name': 'Overtime', 'calc': '0'},
            ]
            default_deductions = [
                {'name': 'PF Employer', 'calc': 'System Calculated'},
                {'name': 'ESI Employer', 'calc': 'System Calculated'},
            ]
            rule_ids = []
            for earn in default_earnings:
                rule_ids.append(self._get_or_create_salary_rule(env, earn['name'], earn['calc'], is_ded=False))
            for ded in default_deductions:
                rule_ids.append(self._get_or_create_salary_rule(env, ded['name'], ded['calc'], is_ded=True))
            struct.write({'rule_ids': [(6, 0, rule_ids)]})

            return {'success': True, 'id': struct.id}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    def _get_or_create_salary_rule(self, env, r_name, r_calc, is_ded):
        """Find-or-create an kredily.salary.rule matching a Kredily earning/deduction row.
        Shared by structure create (default template) and structure save (manual edits)
        so both paths produce identically-behaving rules."""
        basic_cat = env['kredily.salary.rule.category'].search([('code', '=', 'BASIC')], limit=1)
        alw_cat = env['kredily.salary.rule.category'].search([('code', '=', 'ALW')], limit=1)
        ded_cat = env['kredily.salary.rule.category'].search([('code', '=', 'DED')], limit=1)
        comp_cat = env['kredily.salary.rule.category'].search([('code', '=', 'COMP')], limit=1)
        if not comp_cat:
            comp_cat = ded_cat

        code = r_name.strip().upper().replace(' ', '_')
        category = alw_cat
        is_employer = False
        amount_select = 'fix'
        amount_fix = 0.0
        python_code = ''

        name_lower = r_name.lower()

        if name_lower == 'basic':
            category = basic_cat
            amount_select = 'code'
            python_code = 'result = contract.wage * 0.45'
        elif name_lower == 'hra':
            category = alw_cat
            amount_select = 'code'
            python_code = 'result = 0.0'
        elif 'special' in name_lower:
            category = alw_cat
            amount_select = 'code'
            python_code = (
                'esi = contract.wage * 0.0325 if contract.wage <= 21000 else 0.0\n'
                'result = contract.wage - (contract.wage * 0.45 * 1.12 + esi)'
            )
        elif name_lower == 'pf employer':
            category = comp_cat
            is_employer = True
            amount_select = 'code'
            python_code = 'result = round(categories.BASIC * 0.12)'
        elif name_lower == 'esi employer':
            category = comp_cat
            is_employer = True
            amount_select = 'code'
            python_code = 'result = round(contract.wage * 0.0325) if contract.wage <= 21000 else 0.0'
        elif name_lower == 'pf employee':
            category = ded_cat
            amount_select = 'code'
            python_code = 'result = -round(categories.BASIC * 0.12)'
        elif name_lower == 'esi employee':
            category = ded_cat
            amount_select = 'code'
            python_code = 'result = -round(contract.wage * 0.0075) if contract.wage <= 21000 else 0.0'
        elif 'professional tax' in name_lower or name_lower == 'pt':
            category = ded_cat
            amount_select = 'code'
            python_code = 'result = -200'
        elif 'income tax' in name_lower or name_lower == 'tds':
            category = ded_cat
            amount_select = 'code'
            python_code = 'result = -inputs.TDS.amount if inputs.TDS else 0.0'
        elif 'advance' in name_lower:
            category = ded_cat
            amount_select = 'code'
            python_code = 'result = -inputs.SADV.amount if inputs.SADV else 0.0'
        elif name_lower == 'overtime':
            category = alw_cat
            amount_select = 'fix'
            amount_fix = 0.0
        else:
            if is_ded:
                category = ded_cat
            else:
                category = alw_cat

            try:
                amount_fix = float(r_calc)
                amount_select = 'fix'
            except ValueError:
                amount_select = 'code'
                formula = r_calc.upper()
                for word in ['BASIC', 'HRA', 'CTC', 'GROSS']:
                    if word in formula:
                        if word == 'CTC':
                            formula = formula.replace('CTC', 'contract.wage')
                        else:
                            formula = formula.replace(word, f'categories.{word}')
                python_code = f'result = {formula}'

        rule = env['kredily.salary.rule'].search([('name', '=', r_name)], limit=1)
        if not rule:
            rule = env['kredily.salary.rule'].search([('code', '=', code)], limit=1)

        vals = {
            'name': r_name,
            'code': code,
            'category_id': category.id if category else basic_cat.id,
            'is_employer_contribution': is_employer,
            'amount_select': amount_select,
        }
        if amount_select == 'fix':
            vals['amount_fix'] = amount_fix
        else:
            vals['amount_python_compute'] = python_code

        if rule and rule.is_recurring_comp and r_calc.strip() in ('', '0', '0.0'):
            # A component already has its own monthly amount (Components tab):
            # a structure row left at the default 0 must not wipe it.
            vals.pop('amount_fix', None)
            vals.pop('amount_select', None)
            vals.pop('amount_python_compute', None)
            vals.pop('category_id', None)
        if rule:
            rule.write(vals)
        else:
            rule = env['kredily.salary.rule'].create(vals)

        return rule.id

    @http.route('/kredily/salary_structure/delete', type='json', auth='user')
    def salary_structure_delete(self, structure_id):
        try:
            env = request.env
            struct = env['kredily.payroll.structure'].browse(int(structure_id))
            if struct.exists():
                struct.unlink()
            return {'success': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    @http.route('/kredily/salary_structure/set_default', type='json', auth='user')
    def salary_structure_set_default(self, structure_id):
        try:
            env = request.env
            env['ir.config_parameter'].sudo().set_param('kredily.default_struct_id', str(structure_id))
            return {'success': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    @staticmethod
    def _parse_basic_pct(calc):
        """'50% of CTC' / 'CTC * 0.5' / '50' -> 50.0; None when it is not a usable percentage."""
        import re as _re
        text = (calc or '').strip().lower()
        m = _re.search(r'(\d+(?:\.\d+)?)\s*%', text)
        if m:
            pct = float(m.group(1))
        else:
            m = _re.search(r'ctc\s*\*\s*(\d*\.?\d+)', text)
            if m:
                pct = float(m.group(1)) * 100.0
            else:
                try:
                    pct = float(text)
                except ValueError:
                    return None
        return pct if 0 < pct <= 100 else None

    @http.route('/kredily/salary_structure/save', type='json', auth='user')
    def salary_structure_save(self, structure_id, name, description, earnings, deductions):
        try:
            env = request.env
            struct = env['kredily.payroll.structure'].browse(int(structure_id))
            if not struct.exists():
                return {'success': False, 'error': 'Structure not found'}
                
            struct.write({
                'name': name,
                'note': description
            })

            # Basic % of CTC lives on the structure itself (the Basic salary
            # rule is shared by every structure, so it cannot hold it).
            for earn in earnings:
                if (earn.get('name') or '').strip().lower() == 'basic':
                    pct = self._parse_basic_pct(earn.get('calc'))
                    if pct is not None:
                        struct.kredily_basic_pct = pct
                    break

            rule_ids = []
            for earn in earnings:
                rule_ids.append(self._get_or_create_salary_rule(env, earn['name'], earn['calc'], is_ded=False))
            for ded in deductions:
                rule_ids.append(self._get_or_create_salary_rule(env, ded['name'], ded['calc'], is_ded=True))

            struct.write({
                'rule_ids': [(6, 0, rule_ids)]
            })

            return {'success': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    # ── Directory ──────────────────────────────────────────────
    @http.route('/kredily/directory/data', type='json', auth='user')
    def directory_data(self, search='', filters=None, page=1, per_page=10, sort_by='id', sort_dir='asc', **kwargs):
        env = request.env
        domain = []
        if filters and filters.get('include_inactive'):
            # Archived employees are hidden from searches by default.
            env = env(context=dict(env.context, active_test=False))

        if search:
            domain.append('|')
            domain.append('|')
            domain.append(('name', 'ilike', search))
            domain.append(('work_email', 'ilike', search))
            domain.append(('job_id.name', 'ilike', search))
            if search.strip().isdigit():
                # A number is the ID shown on screen (running serial of active employees).
                ids = env['hr.employee']._payroll_id_lookup(search)
                domain = [('id', 'in', ids)]

        if filters:
            if filters.get('payroll') and filters['payroll'] != 'All':
                domain.append(('active', '=', filters['payroll'] == 'Active'))
            manager_vals = filters.get('manager') or []
            if manager_vals:
                domain.append(('parent_id', 'in', [int(m) for m in manager_vals]))
            if filters.get('gender') and filters['gender'] != 'All':
                domain.append(('gender', '=', filters['gender'].lower()))
            department_vals = filters.get('department') or []
            if isinstance(department_vals, (str, int)):
                department_vals = [department_vals]
            if department_vals:
                domain.append(('department_id', 'in', [int(d) for d in department_vals]))

            location_vals = filters.get('location') or []
            if isinstance(location_vals, (str, int)):
                location_vals = [location_vals]
            if location_vals:
                domain.append(('work_location_id', 'in', [int(l) for l in location_vals]))

            grade_vals = filters.get('grade') or []
            if isinstance(grade_vals, (str, int)):
                grade_vals = [grade_vals]
            if grade_vals:
                domain.append(('kredily_grade_id', 'in', [int(g) for g in grade_vals]))

            signed_in_vals = filters.get('signed_in') or []
            if isinstance(signed_in_vals, str):
                signed_in_vals = [signed_in_vals]
            if signed_in_vals and len(signed_in_vals) == 1:
                if signed_in_vals[0] == 'Yes':
                    domain.append(('user_id.login_date', '!=', False))
                else:
                    domain += ['|', ('user_id', '=', False), ('user_id.login_date', '=', False)]
        total = env['hr.employee'].search_count(domain)

        offset = (max(1, int(page)) - 1) * int(per_page)
        direction = 'desc' if sort_dir == 'desc' else 'asc'

        SORT_FIELD_MAP = {
            'id': 'id',
            'name': 'name',
            'department': 'department_id',
            'designation': 'job_id',
            'manager': 'parent_id',
            'email': 'work_email',
        }

        if sort_by == 'signed_in':
            all_employees = env['hr.employee'].search(domain, order='name asc')
            all_employees = all_employees.sorted(key=lambda e: bool(e.user_id.login_date), reverse=(direction == 'desc'))
            employees = all_employees[offset:offset + int(per_page)]
        else:
            order_field = SORT_FIELD_MAP.get(sort_by, 'name')
            employees = env['hr.employee'].search(domain, limit=int(per_page), offset=offset, order=f'{order_field} {direction}')
        
        COLORS = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32', '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5']
        
        rows = []
        for emp in employees:
            parts = emp.name.strip().split()
            initials = (parts[0][0] + (parts[-1][0] if len(parts) > 1 else '')).upper() if parts else 'U'

            rows.append({
                'id': emp.id,
                'emp_code': (emp._payroll_id() if emp.active else '-'),
                'name': emp.name,
                'email': emp.work_email or '',
                'phone': emp.work_phone or getattr(emp, 'mobile_phone', '') or '',
                'signed_in': 'Yes' if emp.user_id and emp.user_id.login_date else 'No',
                'email_verified': bool(emp.user_id and emp.user_id.login_date),
                'invite_count': emp.kredily_invite_count,
                'dob': emp.birthday.strftime('%d %b %Y') if getattr(emp, 'birthday', None) else '',
                'avatar': initials,
                'avatar_color': COLORS[emp.id % len(COLORS)],
                'image_url': '/web/image/hr.employee/%s/avatar_128?unique=%s' % (emp.id, emp.write_date.strftime('%Y%m%d%H%M%S') if emp.write_date else '') if emp.image_128 else '',
                'role': emp.job_id.name if emp.job_id else '',
                'payroll': 'Active' if emp.active else 'Inactive',
                'designation': emp.job_id.name if emp.job_id else '',
                'manager': emp.parent_id.name if emp.parent_id else 'No Manager',
                'gender': dict(env['hr.employee']._fields['gender'].selection).get(emp.gender, 'Other') if emp.gender else '',
                'department': emp.department_id.name if emp.department_id else '',
                'location': emp.work_location_id.name if emp.work_location_id else '',
                'attendance_rule_name': emp.kredily_attendance_rule_id.name if emp.kredily_attendance_rule_id else '',
                'grade': emp.kredily_grade_id.name if emp.kredily_grade_id else '',
                'employee_type': dict(env['hr.employee']._fields['kredily_employee_type'].selection).get(emp.kredily_employee_type, '') if emp.kredily_employee_type else '',
                'sub_department': emp.kredily_sub_department or '',
                'date_of_joining': emp.kredily_date_of_joining.strftime('%d %b %Y') if emp.kredily_date_of_joining else '',
                'date_of_joining_raw': emp.kredily_date_of_joining.strftime('%Y-%m-%d') if emp.kredily_date_of_joining else '',
                'status': 'Active' if emp.active else 'Inactive',
                'probation_status': dict(env['hr.employee']._fields['kredily_probation_status'].selection).get(emp.kredily_probation_status, '') if emp.kredily_probation_status else '',
                'billable': dict(env['hr.employee']._fields['kredily_billing_status'].selection).get(emp.kredily_billing_status, '') if emp.kredily_billing_status else '',
                'contract_valid_upto': emp.kredily_contract_valid_upto.strftime('%d %b %Y') if emp.kredily_contract_valid_upto else '',
            })

        # Directory visibility (Payroll Settings): HR sees everything; other users only
        # see the columns the company chose to show, apart from their own row.
        user = env.user
        if not (user.has_group('hr.group_hr_manager') or user.has_group('base.group_system')):
            ds = env['kredily.payroll.settings'].get_settings()
            hidden = {
                'department': not ds.get('dir_show_department'),
                'designation': not ds.get('dir_show_designation'),
                'role': not ds.get('dir_show_designation'),
                'email': not ds.get('dir_show_email'),
                'phone': not ds.get('dir_show_phone'),
                'location': not ds.get('dir_show_location'),
            }
            own_id = user.employee_id.id
            for r in rows:
                if r['id'] == own_id:
                    continue
                for key, hide in hidden.items():
                    if hide:
                        r[key] = ''

        import math
        pages = max(1, math.ceil(total / int(per_page))) if per_page else 1

        all_in_domain = env['hr.employee'].search(domain)
        invalid_email_count = len(all_in_domain.filtered(lambda e: not e.work_email))
        mobile_users_count = len(all_in_domain.filtered(lambda e: bool(getattr(e, 'mobile_phone', False))))
        signed_in_count = len(all_in_domain.filtered(lambda e: bool(e.user_id)))
        not_signed_in_count = total - signed_in_count

        return {
            'rows': rows,
            'total': total,
            'page': int(page),
            'pages': pages,
            'invalid_email_count': invalid_email_count,
            'mobile_users_count': mobile_users_count,
            'signed_in_count': signed_in_count,
            'not_signed_in_count': not_signed_in_count,
        }

    @http.route('/kredily/directory/my_network', type='json', auth='user')
    def directory_my_network(self, **kwargs):
        env = request.env
        emp = env['hr.employee'].search([('user_id', '=', env.user.id)], limit=1)

        COLORS = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32', '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5']

        def emp_card(e):
            if not e:
                return None
            parts = e.name.strip().split()
            initials = (parts[0][0] + (parts[-1][0] if len(parts) > 1 else '')).upper() if parts else 'U'
            return {
                'id': e.id,
                'name': e.name,
                'avatar': initials,
                'avatar_color': COLORS[e.id % len(COLORS)],
                'designation': e.job_id.name if e.job_id else '',
            }

        manager = emp.parent_id if emp else env['hr.employee']
        skip_level = manager.parent_id if manager else env['hr.employee']
        direct_reports = env['hr.employee'].search([('parent_id', '=', emp.id)]) if emp else env['hr.employee']

        return {
            'manager': emp_card(manager),
            'skip_level': emp_card(skip_level),
            'direct_reports': [emp_card(e) for e in direct_reports],
        }

    @http.route('/kredily/directory/employee_profile', type='json', auth='user')
    def directory_employee_profile(self, employee_id):
        emp = request.env['hr.employee'].browse(int(employee_id))
        if self._self_or_admin_employee(request.env, emp):
            emp = emp.sudo()
        if not emp.exists():
            return {}
        marital_map = dict(emp._fields['marital'].selection)
        blood_map = dict(emp._fields['kredily_blood_group'].selection)
        house_map = dict(emp._fields['kredily_house_type'].selection)

        name_parts = (emp.name or '').strip().split(' ')
        first_name = name_parts[0] if name_parts else ''
        last_name = name_parts[-1] if len(name_parts) > 1 else ''
        middle_name = ' '.join(name_parts[1:-1]) if len(name_parts) > 2 else ''

        def join_address(line1, line2, city, state, country, pincode):
            parts = [p for p in [line1, line2, city, state, country, pincode] if p]
            return ', '.join(parts)

        current_address_display = join_address(
            emp.kredily_curr_address_line1, emp.kredily_curr_address_line2,
            emp.kredily_curr_city, emp.kredily_curr_state,
            emp.kredily_curr_country, emp.kredily_curr_pincode)
        permanent_address_display = join_address(
            emp.kredily_perm_address_line1, emp.kredily_perm_address_line2,
            emp.kredily_perm_city, emp.kredily_perm_state,
            emp.kredily_perm_country, emp.kredily_perm_pincode)

        return {
            'id': emp.id,
            'probation_end': self._compute_probation_end(emp),
            'name': emp.name,
            'first_name': first_name,
            'middle_name': middle_name,
            'last_name': last_name,
            'dob': emp.birthday.strftime('%d/%m/%Y') if emp.birthday else '',
            'raw_dob': emp.birthday.isoformat() if emp.birthday else '',
            'gender': dict(emp._fields['gender'].selection).get(emp.gender, '') if emp.gender else '',
            'raw_gender': emp.gender or '',
            'blood_group': blood_map.get(emp.kredily_blood_group, '') if emp.kredily_blood_group else '',
            'raw_blood_group': emp.kredily_blood_group or '',
            'marital_status': marital_map.get(emp.marital, '') if emp.marital else '',
            'raw_marital': emp.marital or '',
            'disabled': emp.kredily_disabled,
            'work_email': emp.work_email or '',
            'private_email': emp.private_email or '',
            'work_phone': emp.work_phone or '',
            'mobile_phone': emp.mobile_phone or '',
            'current_address': current_address_display,
            'permanent_address': permanent_address_display,
            'curr_address_line1': emp.kredily_curr_address_line1 or '',
            'curr_address_line2': emp.kredily_curr_address_line2 or '',
            'curr_country': emp.kredily_curr_country or '',
            'curr_state': emp.kredily_curr_state or '',
            'curr_city': emp.kredily_curr_city or '',
            'curr_pincode': emp.kredily_curr_pincode or '',
            'house_type': house_map.get(emp.kredily_house_type, '') if emp.kredily_house_type else '',
            'raw_house_type': emp.kredily_house_type or '',
            'staying_since': emp.kredily_staying_since.isoformat() if emp.kredily_staying_since else '',
            'living_since': emp.kredily_living_since.isoformat() if emp.kredily_living_since else '',
            'perm_address_line1': emp.kredily_perm_address_line1 or '',
            'perm_address_line2': emp.kredily_perm_address_line2 or '',
            'perm_country': emp.kredily_perm_country or '',
            'perm_state': emp.kredily_perm_state or '',
            'perm_city': emp.kredily_perm_city or '',
            'perm_pincode': emp.kredily_perm_pincode or '',
            'same_as_current': emp.kredily_same_as_current,
            'department': emp.department_id.name if emp.department_id else '',
            'designation': emp.job_id.name if emp.job_id else '',
            'manager': emp.parent_id.name if emp.parent_id else '',
            'work_location': emp.work_location_id.name if getattr(emp, 'work_location_id', None) else '',
            'raw_work_location': emp.work_location_id.id if getattr(emp, 'work_location_id', None) else '',
            'date_of_joining': (emp.kredily_date_of_joining or (emp.create_date.date() if emp.create_date else None)).strftime('%d %b %Y') if (emp.kredily_date_of_joining or emp.create_date) else '',
            'raw_date_of_joining': emp.kredily_date_of_joining.isoformat() if emp.kredily_date_of_joining else '',
            'employee_code': (emp._payroll_id() if emp.active else '-'),
            'raw_employee_code': emp.kredily_employee_code or '',
            'probation_period': emp.kredily_probation_period or '',
            'employee_type': dict(emp._fields['kredily_employee_type'].selection).get(emp.kredily_employee_type, '') if emp.kredily_employee_type else '',
            'raw_employee_type': emp.kredily_employee_type or '',
            'probation_status': dict(emp._fields['kredily_probation_status'].selection).get(emp.kredily_probation_status, '') if emp.kredily_probation_status else '',
            'raw_probation_status': emp.kredily_probation_status or '',
            'work_experience': '{} Years {} Months'.format(emp.kredily_work_experience_years or 0, emp.kredily_work_experience_months or 0) if (emp.kredily_work_experience_years or emp.kredily_work_experience_months) else '',
            'work_experience_years': emp.kredily_work_experience_years or 0,
            'work_experience_months': emp.kredily_work_experience_months or 0,
            'billing_status': dict(emp._fields['kredily_billing_status'].selection).get(emp.kredily_billing_status, '') if emp.kredily_billing_status else '',
            'raw_billing_status': emp.kredily_billing_status or '',
            'job_title': emp.kredily_job_title or '',
            'sub_department': emp.kredily_sub_department or '',
            'employee_status': 'Active' if emp.active else 'Inactive',
            'resignation_status': dict(emp._fields['kredily_resignation_status'].selection).get(emp.kredily_resignation_status, '') if emp.kredily_resignation_status else '',
            'raw_resignation_status': emp.kredily_resignation_status or 'none',
            'notice_period': emp.kredily_notice_period or '',
            'resignation_date': emp.kredily_resignation_date.strftime('%d %b %Y') if emp.kredily_resignation_date else '',
            'raw_resignation_date': emp.kredily_resignation_date.isoformat() if emp.kredily_resignation_date else '',
            'last_working_day': emp.kredily_last_working_day.strftime('%d %b %Y') if emp.kredily_last_working_day else '',
            'raw_last_working_day': emp.kredily_last_working_day.isoformat() if emp.kredily_last_working_day else '',
            'raw_department_id': emp.department_id.id if emp.department_id else '',
            'raw_designation_id': emp.job_id.id if emp.job_id else '',
            'education': self._get_education_list(emp),
            'family_members': self._get_family_list(emp, 'member'),
            'emergency_contacts': self._get_family_list(emp, 'emergency'),
            'documents': self._get_documents_list(emp),
            'files': self._get_files_list(emp),
            'reporting_managers': self._get_reporting_managers(emp),
            'direct_reports': self._get_direct_reports(emp),
            'custom_fields': self._get_employee_custom_fields(emp),
            'career_progression': self._get_career_progression(emp),
            'has_photo': bool(emp.image_1920),
            'card_template': emp.kredily_card_template or self._get_company_card_default('template'),
            'card_color': emp.kredily_card_color or self._get_company_card_default('color'),
            'kredily_payment_mode': emp.kredily_payment_mode or '',
            'kredily_bank_account_holder_name': emp.kredily_bank_account_holder_name or emp.name or '',
            'kredily_bank_effective_date': emp.kredily_bank_effective_date.isoformat() if emp.kredily_bank_effective_date else '',
            'kredily_bank_name': emp.kredily_bank_name or '',
            'kredily_city': emp.kredily_city or '',
            'kredily_branch_name': emp.kredily_branch_name or '',
            'kredily_ifsc_code': emp.kredily_ifsc_code or '',
            'kredily_account_number': emp.kredily_account_number or '',
        }

    @http.route('/kredily/directory/employee_leave_logs', type='json', auth='user')
    def directory_employee_leave_logs(self, employee_id):
        records = request.env['kredily.leave.entry'].search(
            [('employee_id', '=', int(employee_id))], order='id desc')
        return {'rows': [{
            'id': r.id,
            'date': r.date or '',
            'leave_type': r.leave_type or '',
            'total_days': r.total_days,
        } for r in records]}

    # ── Self-service: Apply Leave ─────────────────────────────
    @http.route('/kredily/leave/apply', type='json', auth='user')
    def leave_apply(self, vals):
        vals = dict(vals or {})
        user = request.env.user
        if not user.has_group('hr.group_hr_manager') and not user.has_group('base.group_system'):
            # Employees can only apply for themselves.
            if not user.employee_id:
                return {'success': False, 'error': 'No employee record linked to this user.'}
            vals['employee_id'] = user.employee_id.id
        return request.env['kredily.leave.application'].sudo().apply(vals)

    @http.route('/kredily/leave/my_balance', type='json', auth='user')
    def leave_my_balance(self):
        """Leave balance per assigned leave type for the logged-in user's employee record."""
        env = request.env
        employee = env['hr.employee'].search([('user_id', '=', env.user.id)], limit=1)
        if not employee:
            return {'rows': []}
        Ledger = env['kredily.leave.ledger'].sudo()
        rules = env['kredily.leave.rule.type'].sudo().search([
            ('assigned_employee_ids', 'in', employee.id), ('disabled', '=', False)], order='id asc')
        rows = []
        for rule in rules:
            bal = Ledger.balance(employee, rule)
            rows.append({
                'id': rule.id,
                'name': rule.name,
                'total': bal['total'],
                'used': bal['used'],
                'remaining': bal['remaining'],
                'effective_date': rule.effective_date.strftime('%d %b') if rule.effective_date else '',
                'description': rule.description or '',
                'accrual_frequency': rule.accrual_frequency or 'Monthly',
                'encashed': bal['encashed'],
                'carry_forward_enabled': rule.carry_forward_enabled,
                'leave_encash_enabled': rule.leave_encash_enabled,
                'weekends_count_as_leave': rule.weekends_count_as_leave,
            })
        return {'rows': rows}

    @http.route('/kredily/leave/balance_bulk', type='json', auth='user')
    def leave_balance_bulk(self):
        """Leave balance per leave type for every employee, for the org-wide Balances table."""
        env = request.env
        Ledger = env['kredily.leave.ledger'].sudo()
        rules = env['kredily.leave.rule.type'].sudo().search([('disabled', '=', False)], order='name asc')
        employees = env['hr.employee'].search([], order='name asc')
        rows = []
        for emp in employees:
            balances = {}
            total_allocated = 0.0
            total_used = 0.0
            has_policy = False
            for rule in rules:
                if emp in rule.assigned_employee_ids:
                    bal = Ledger.balance(emp, rule)
                else:
                    bal = {'total': 0.0, 'used': 0.0, 'encashed': 0.0, 'remaining': 0.0}
                balances[rule.id] = bal
                if bal['total'] > 0:
                    has_policy = True
                total_allocated += bal['total']
                total_used += bal['used']
            used_pct = round((total_used / total_allocated) * 100, 1) if total_allocated else 0.0
            if not has_policy:
                risk = 'no_policy'
            elif used_pct < 20:
                risk = 'under_utilised'
            elif used_pct > 80:
                risk = 'over_utilised'
            else:
                risk = 'on_track'
            rows.append({
                'employee_id': emp.id,
                'balances': balances,
                'used_pct': used_pct,
                'risk': risk,
            })
        return {
            'leave_types': [{'id': r.id, 'name': r.name} for r in rules],
            'rows': rows,
        }

    @http.route('/kredily/leave/encash/apply', type='json', auth='user')
    def leave_encash_apply(self, rule_id, days, reason=''):
        env = request.env
        employee = env.user.employee_id
        if not employee:
            return {'success': False, 'error': 'No employee record linked to this user.'}
        rule = env['kredily.leave.rule.type'].sudo().browse(int(rule_id)).exists()
        if not rule or employee not in rule.assigned_employee_ids:
            return {'success': False, 'error': 'This leave type is not assigned to you.'}
        return env['kredily.leave.encashment'].sudo().apply(employee, rule, days, reason)

    @http.route('/kredily/leave_v2/encashments', type='json', auth='user')
    def leave_v2_encashments(self, status='pending'):
        env = request.env
        domain = [] if status == 'all' else [('status', '=', status)]
        records = env['kredily.leave.encashment'].search(domain, limit=100)
        return {'rows': [r._to_dict() for r in records if r._can_be_actioned_by(env.user)]}

    @http.route('/kredily/leave_v2/encash_decide', type='json', auth='user')
    def leave_v2_encash_decide(self, encashment_id, decision):
        if decision not in ('approved', 'rejected'):
            return {'success': False, 'error': 'Invalid decision'}
        rec = request.env['kredily.leave.encashment'].browse(int(encashment_id)).exists()
        if not rec:
            return {'success': False, 'error': 'Request not found'}
        error = rec.action_decide(decision)
        return {'success': not error, 'error': error}

    @http.route('/kredily/leave/settings/get', type='json', auth='user')
    def leave_settings_get(self):
        icp = request.env['ir.config_parameter'].sudo()
        return {
            'year_start_month': int(icp.get_param('kredily.leave_year_start_month', 1)),
            'carry_forward_expiry': icp.get_param('kredily.leave_carry_forward_expiry', 'end_of_leave_year'),
            'skip_level_approval': icp.get_param('kredily.leave_skip_level_approval', 'False') == 'True',
            'peer_to_peer_donation': icp.get_param('kredily.leave_peer_to_peer_donation', 'False') == 'True',
        }

    @http.route('/kredily/leave/settings/save', type='json', auth='user')
    def leave_settings_save(self, vals):
        icp = request.env['ir.config_parameter'].sudo()
        if 'year_start_month' in vals:
            icp.set_param('kredily.leave_year_start_month', int(vals['year_start_month']))
        if 'carry_forward_expiry' in vals:
            icp.set_param('kredily.leave_carry_forward_expiry', vals['carry_forward_expiry'])
        if 'skip_level_approval' in vals:
            icp.set_param('kredily.leave_skip_level_approval', bool(vals['skip_level_approval']))
        if 'peer_to_peer_donation' in vals:
            icp.set_param('kredily.leave_peer_to_peer_donation', bool(vals['peer_to_peer_donation']))
        return {'success': True}

    _ATT_SETTING_DEFAULTS = {
        'cycleFrom': 1,
        'limitBackdatedAR': False,
        'backdatedARDays': '',
        'limitARPerMonth': False,
        'arPerMonthLimit': '',
        'manualPenaltyDeduction': False,
        'compOffReminder': False,
        'skipLevelApproval': True,
        'pendingApprovalDigest': False,
        'anomalyAlertSlack': False,
        'dailyAttendanceReportReminder': False,
        'lateEarlyPunchReminder': False,
        'missedPunchReminder': True,
    }

    def _att_settings_read(self):
        raw = request.env['ir.config_parameter'].sudo().get_param('kredily.attendance_settings', '{}')
        try:
            saved = json.loads(raw) or {}
        except ValueError:
            saved = {}
        settings = dict(self._ATT_SETTING_DEFAULTS)
        settings.update({k: v for k, v in saved.items() if k in settings})
        return settings

    @http.route('/kredily/attendance/settings/get', type='json', auth='user')
    def attendance_settings_get(self):
        return {'settings': self._att_settings_read()}

    @http.route('/kredily/attendance/settings/save', type='json', auth='user')
    def attendance_settings_save(self, vals):
        if not request.env.user.has_group('hr.group_hr_manager'):
            return {'success': False, 'error': 'Only HR managers can change attendance settings.'}
        settings = self._att_settings_read()
        for key, default in self._ATT_SETTING_DEFAULTS.items():
            if key not in vals:
                continue
            value = vals[key]
            if isinstance(default, bool):
                settings[key] = bool(value)
            elif key == 'cycleFrom':
                try:
                    day = int(value)
                except (TypeError, ValueError):
                    return {'success': False, 'error': 'Cycle start day must be a number.'}
                if not 1 <= day <= 31:
                    return {'success': False, 'error': 'Cycle start day must be between 1 and 31.'}
                settings[key] = day
            else:
                settings[key] = str(value or '').strip()
        request.env['ir.config_parameter'].sudo().set_param('kredily.attendance_settings', json.dumps(settings))
        return {'success': True, 'settings': settings}

    @http.route('/kredily/leave/team_calendar', type='json', auth='user')
    def leave_team_calendar(self, year, month):
        import calendar as _cal
        year, month = int(year), int(month)
        first = datetime.date(year, month, 1)
        last = datetime.date(year, month, _cal.monthrange(year, month)[1])
        recs = request.env['kredily.leave.application'].sudo().search([
            ('status', '=', 'approved'), ('start_date', '<=', last), ('end_date', '>=', first),
        ])
        return {'rows': [{
            'id': r.id, 'employee_id': r.employee_id.id, 'employee_name': r.employee_id.name or '',
            'leave_type': r.leave_type, 'start_iso': r.start_date.isoformat(), 'end_iso': r.end_date.isoformat(),
        } for r in recs]}

    @http.route('/kredily/leave/my_applications', type='json', auth='user')
    def leave_my_applications(self, employee_id):
        return {'rows': request.env['kredily.leave.application'].sudo().get_list(employee_id)}

    # ── Self-service: Expense Claims ──────────────────────────

    @http.route('/kredily/expense/my_hub', type='json', auth='user')
    def expense_my_hub(self, employee_id):
        env = request.env
        claims = env['kredily.expense.claim'].search([('employee_id', '=', int(employee_id))])
        pending = claims.filtered(lambda c: c.status == 'pending')
        approved = claims.filtered(lambda c: c.status == 'approved')
        reimbursed = claims.filtered(lambda c: c.status == 'reimbursed')
        recent = claims[:5]
        return {
            'pending_count': len(pending),
            'pending_amount': sum(pending.mapped('amount')),
            'approved_count': len(approved),
            'approved_amount': sum(approved.mapped('amount')),
            'reimbursed_count': len(reimbursed),
            'reimbursed_amount': sum(reimbursed.mapped('amount')),
            'recent': [c._to_dict() for c in recent],
        }

    @http.route('/kredily/expense/my_claims', type='json', auth='user')
    def expense_my_claims(self, employee_id, search=''):
        env = request.env
        domain = [('employee_id', '=', int(employee_id))]
        if search:
            domain += ['|', ('merchant', 'ilike', search), ('claim_number', 'ilike', search)]
        claims = env['kredily.expense.claim'].search(domain)
        return {'rows': [c._to_dict() for c in claims]}

    @http.route('/kredily/expense/claim/add', type='json', auth='user')
    def expense_claim_add(self, employee_id, vals):
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        if not vals.get('amount') or float(vals.get('amount') or 0) <= 0:
            return {'success': False, 'error': 'Please enter a valid amount'}
        claim = request.env['kredily.expense.claim'].create({
            'employee_id': emp.id,
            'category': vals.get('category') or 'other',
            'merchant': vals.get('merchant') or '',
            'amount': float(vals.get('amount') or 0),
            'claim_date': vals.get('claim_date') or fields.Date.context_today(request.env['kredily.expense.claim']),
            'notes': vals.get('notes') or '',
        })
        return {'success': True, 'record': claim._to_dict()}

    @http.route('/kredily/expense/claim/delete', type='json', auth='user')
    def expense_claim_delete(self, record_id):
        claim = request.env['kredily.expense.claim'].browse(int(record_id))
        if claim.exists() and claim.status == 'pending':
            claim.unlink()
        return {'success': True}

    # ── Self-service: PMS (Self Appraisal) ────────────────────

    @http.route('/kredily/pms/my_appraisal', type='json', auth='user')
    def pms_my_appraisal(self, employee_id):
        env = request.env
        emp = env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'employee': None, 'cycles': []}

        probation_end = self._compute_probation_end(emp)

        cycles = env['kredily.pms.review.cycle'].search([], order='evaluation_start desc, id desc')
        return {
            'employee': {
                'id': emp.id,
                'employee_code': emp.kredily_employee_code or '',
                'name': emp.name,
                'department': emp.department_id.name if emp.department_id else '',
                'date_of_joining': emp.kredily_date_of_joining.strftime('%d %b %Y') if emp.kredily_date_of_joining else '',
                'probation_end': probation_end,
                'employee_type': dict(emp._fields['kredily_employee_type'].selection).get(emp.kredily_employee_type, '') if emp.kredily_employee_type else '',
                'notice_period': emp.kredily_notice_period or '',
            },
            'cycles': [c._to_dict() for c in cycles],
        }

    # ── Self-service: E-Exit (Apply for Resignation) ──────────

    @http.route('/kredily/exit/apply_resignation', type='json', auth='user')
    def exit_apply_resignation(self, employee_id, resignation_date):
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        if emp.kredily_resignation_status == 'pending':
            return {'success': False, 'error': 'A resignation request is already pending.'}
        if not resignation_date:
            return {'success': False, 'error': 'Please select a resignation date.'}

        res_date = fields.Date.from_string(resignation_date)
        last_working_day = res_date
        if emp.kredily_notice_period:
            try:
                days = int(str(emp.kredily_notice_period).strip())
                last_working_day = res_date + datetime.timedelta(days=days)
            except (ValueError, TypeError):
                pass

        emp.write({
            'kredily_resignation_status': 'pending',
            'kredily_resignation_date': resignation_date,
            'kredily_last_working_day': last_working_day,
        })
        return {'success': True, 'last_working_day': last_working_day.strftime('%d %b %Y')}

    # ── Self-service: File Manager ─────────────────────────────

    @http.route('/kredily/filemanager/list', type='json', auth='user')
    def filemanager_list(self, search='', page=1, per_page=20):
        env = request.env
        domain = [('requested_by', '=', env.user.id)]
        if search:
            domain.append(('request_type', 'ilike', search))
        page, per_page = max(1, int(page)), int(per_page)
        total = env['kredily.export.file'].search_count(domain)
        recs = env['kredily.export.file'].search(domain, limit=per_page, offset=(page - 1) * per_page)
        return {'rows': [r._to_dict() for r in recs], 'total': total, 'page': page, 'per_page': per_page}

    @http.route('/kredily/directory/employee_payslip', type='json', auth='user')
    def directory_employee_payslip(self, employee_id, year, month):
        import calendar
        env = request.env
        year, month = int(year), int(month)
        last_day = calendar.monthrange(year, month)[1]
        start = '%04d-%02d-01' % (year, month)
        end = '%04d-%02d-%02d' % (year, month, last_day)
        payroll = env['kredily.payroll'].search(
            [('period_start', '>=', start), ('period_start', '<=', end)], limit=1)
        if not payroll:
            return {'found': False, 'payroll_name': ''}
        reg = env['kredily.pay.register'].search(
            [('payroll_id', '=', payroll.id), ('employee_id', '=', int(employee_id))], limit=1)
        if not reg:
            return {'found': False, 'payroll_name': payroll.name}
        return {
            'found': True,
            'payroll_name': payroll.name,
            'employee_name': reg.employee_name or '',
            'emp_code': reg.employee_id._payroll_id(),
            'designation': reg.designation or '',
            'department': reg.department or '',
            'location': reg.location or '',
            'bank_name': reg.bank_name or '',
            'bank_account': reg.bank_account or '',
            'pan_number': reg.pan_number or '',
            'gross': reg.gross,
            'net_pay': reg.net_pay,
            'lop': reg.lop,
            'working_days': reg.working_days,
            'payment_mode': reg.payment_mode or '',
            'payout_pay_status': reg.payout_pay_status or '',
            'payroll_status': reg.payroll_status or '',
            'basic': reg.basic,
            'hra': reg.hra,
            'da': reg.da,
            'components': reg._components(),
            'comp_total': int(reg.comp_in_ctc + reg.comp_ontop),
            'overtime': reg.overtime,
            'petrol': reg.petrol,
            'hotel_allowance': reg.hotel_allowance,
            'medical_allowance': reg.medical_allowance,
            'petrol_allowance_1': reg.petrol_allowance_1,
            'special_allowance': reg.special_allowance,
            'pf_employee': reg.pf_employee,
            'esi_employee': reg.esi_employee,
            'pt': reg.pt,
            'income_tax': reg.income_tax,
        }

    @http.route('/kredily/directory/employee_salary_structure', type='json', auth='user')
    def directory_employee_salary_structure(self, employee_id):
        env = request.env
        emp = env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'found': False}

        DUMMY_WAGES = [
            30000, 45000, 25000, 60000, 35000,
            50000, 40000, 20000, 55000, 38000,
            28000, 42000, 32000, 48000, 22000,
            65000, 36000, 52000, 44000, 26000,
        ]
        DUMMY_OVERTIME = [500, 0, 800, 0, 1200, 0, 600, 0, 300, 0,
                          400, 0, 700, 0, 0, 1000, 0, 450, 0, 550]

        contract = env['hr.contract'].search(
            [('employee_id', '=', emp.id), ('state', 'not in', ['cancel'])],
            order='date_start desc', limit=1)

        if contract and contract.wage:
            monthly = float(contract.wage)
            overtime = 0
        else:
            monthly = float(DUMMY_WAGES[emp.id % len(DUMMY_WAGES)])
            overtime = DUMMY_OVERTIME[emp.id % len(DUMMY_OVERTIME)]

        ctc = round(monthly * 12)

        struct = None
        if contract:
            for fname in ('kredily_struct_id',):
                try:
                    s = getattr(contract, fname, None)
                    if s and s.id:
                        struct = s
                        break
                except Exception:
                    pass
        struct_name = struct.name if struct else 'Sample Salary Structure'

        esi_ok = esi_wage_eligible(monthly)
        parts_ = standard_breakup(
            monthly, pf_applicable=True, esi_applicable=esi_ok,
            **breakup_kwargs(env['kredily.payroll.settings'].get_settings(), emp))
        basic = round(parts_['basic'] * 12)
        hra = 0
        pf_monthly = round(parts_['pf_employer'])
        employee_pf = round(parts_['pf_employee'] * 12)
        pf_employer = round(parts_['pf_employer'] * 12)
        employee_esi = round(parts_['esi_employee'] * 12) if esi_ok else None
        esi_employer = round(parts_['esi_employer'] * 12) if esi_ok else None

        allowance_totals = self._annual_allowance_totals(env, emp)

        if contract and contract.date_start:
            eff_date = contract.date_start
        else:
            eff_date = emp.kredily_date_of_joining or None

        return {
            'found': True,
            'structure_name': struct_name,
            'effective_date': eff_date.strftime('%B %d, %Y') if eff_date else '',
            'effective_date_iso': eff_date.isoformat() if eff_date else '',
            'ctc': ctc,
            'monthly_ctc': round(monthly),
            'overtime': overtime,
            'basic': basic,
            'monthly_basic': round(parts_['basic']),
            'hra': hra,
            'monthly_hra': 0,
            'da': round(parts_.get('da', 0) * 12),
            'monthly_da': round(parts_.get('da', 0)),
            'special': round(parts_['special_allowance'] * 12),
            'monthly_special': round(parts_['special_allowance']),
            'hotel_allowance': allowance_totals['hotel_allowance'],
            'monthly_hotel_allowance': round(allowance_totals['hotel_allowance'] / 12),
            'medical_allowance': allowance_totals['medical_allowance'],
            'monthly_medical_allowance': round(allowance_totals['medical_allowance'] / 12),
            'petrol': allowance_totals['petrol'],
            'monthly_petrol': round(allowance_totals['petrol'] / 12),
            'petrol_allowance_1': allowance_totals['petrol_allowance_1'],
            'monthly_petrol_allowance_1': round(allowance_totals['petrol_allowance_1'] / 12),
            'employee_pf': employee_pf,
            'monthly_pf_employee': pf_monthly,
            'pf_employer': pf_employer,
            'monthly_pf_employer': pf_monthly,
            'employee_esi': employee_esi,
            'monthly_esi_employee': round(parts_['esi_employee']) if esi_ok else None,
            'esi_employer': esi_employer,
            'monthly_esi_employer': round(parts_['esi_employer']) if esi_ok else None,
        }

    def _annual_allowance_totals(self, env, emp):
        import calendar
        import datetime
        today = datetime.date.today()
        fy_start_year = today.year if today.month >= 4 else today.year - 1
        fields = ('hotel_allowance', 'medical_allowance', 'petrol', 'petrol_allowance_1')
        totals = {f: 0 for f in fields}
        for i in range(12):
            m = 4 + i
            y = fy_start_year
            if m > 12:
                m -= 12
                y += 1
            last_day = calendar.monthrange(y, m)[1]
            payroll = env['kredily.payroll'].search([
                ('period_start', '>=', '%04d-%02d-01' % (y, m)),
                ('period_start', '<=', '%04d-%02d-%02d' % (y, m, last_day)),
            ], limit=1)
            if not payroll:
                continue
            reg = env['kredily.pay.register'].search([
                ('payroll_id', '=', payroll.id), ('employee_id', '=', emp.id),
            ], limit=1)
            if not reg:
                continue
            for f in fields:
                totals[f] += getattr(reg, f)
        return {f: round(v) for f, v in totals.items()}

    @http.route('/kredily/directory/employee_income_tax', type='json', auth='user')
    def directory_employee_income_tax(self, employee_id, year=None):
        import calendar
        import datetime
        env = request.env
        emp = env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'found': False}

        DUMMY_WAGES = [
            30000, 45000, 25000, 60000, 35000,
            50000, 40000, 20000, 55000, 38000,
            28000, 42000, 32000, 48000, 22000,
            65000, 36000, 52000, 44000, 26000,
        ]
        contract = env['hr.contract'].search(
            [('employee_id', '=', emp.id), ('state', 'not in', ['cancel'])],
            order='date_start desc', limit=1)
        if contract and contract.wage:
            monthly = float(contract.wage)
        else:
            monthly = float(DUMMY_WAGES[emp.id % len(DUMMY_WAGES)])

        parts_ = standard_breakup(
            monthly, pf_applicable=True, esi_applicable=esi_wage_eligible(monthly),
            **breakup_kwargs(env['kredily.payroll.settings'].get_settings(), emp))
        basic = parts_['basic']
        pf_employee = round(parts_['pf_employee'])
        esi_employee = round(parts_['esi_employee'])

        today = datetime.date.today()
        if year:
            fy_start_year = int(year)
        else:
            fy_start_year = today.year if today.month >= 4 else today.year - 1
        fy_label = '%d - %d' % (fy_start_year, fy_start_year + 1)

        MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
                       'July', 'August', 'September', 'October', 'November', 'December']
        month_labels = []
        month_dates = []
        for i in range(12):
            m = 4 + i
            y = fy_start_year
            if m > 12:
                m -= 12
                y += 1
            month_labels.append(MONTH_NAMES[m - 1])
            month_dates.append((y, m))

        COMPONENT_ROW_DEFS = [
            ('Basic', 'basic', True),
            ('HRA', 'hra', True),
            ('Overtime', 'overtime', True),
            ('Hotel Allowance', 'hotel_allowance', False),
            ('Medical Allowance', 'medical_allowance', False),
            ('PETROL', 'petrol', False),
            ('Petrol Allowance 1', 'petrol_allowance_1', False),
            ('Special Allowances', 'special_allowance', True),
        ]
        DEDUCTION_ROW_DEFS = [
            ('PF Employee', 'pf_employee'),
            ('ESI Employee', 'esi_employee'),
            ('PT', 'pt'),
            ('Income Tax', 'income_tax'),
        ]

        values_by_field = {fname: [] for _, fname, _ in COMPONENT_ROW_DEFS}
        for _, fname in DEDUCTION_ROW_DEFS:
            values_by_field[fname] = []
        values_by_field['gross'] = []
        values_by_field['net_pay'] = []

        for (y, m) in month_dates:
            last_day = calendar.monthrange(y, m)[1]
            payroll = env['kredily.payroll'].search([
                ('period_start', '>=', '%04d-%02d-01' % (y, m)),
                ('period_start', '<=', '%04d-%02d-%02d' % (y, m, last_day)),
            ], limit=1)
            reg = None
            if payroll:
                reg = env['kredily.pay.register'].search([
                    ('payroll_id', '=', payroll.id), ('employee_id', '=', emp.id),
                ], limit=1)

            for _, fname, _ in COMPONENT_ROW_DEFS:
                if reg:
                    val = getattr(reg, fname)
                elif fname == 'basic':
                    val = basic
                else:
                    val = 0
                values_by_field[fname].append(round(val))

            month_deductions = {}
            for _, fname in DEDUCTION_ROW_DEFS:
                if reg:
                    val = getattr(reg, fname)
                elif fname == 'pf_employee':
                    val = pf_employee
                elif fname == 'esi_employee':
                    val = esi_employee
                else:
                    val = 0
                val = round(val)
                month_deductions[fname] = val
                values_by_field[fname].append(val)

            gross_val = round(reg.gross) if reg else round(monthly)
            values_by_field['gross'].append(gross_val)
            values_by_field['net_pay'].append(gross_val - sum(month_deductions.values()))

        def build_row(label, fname, taxable):
            values = values_by_field[fname]
            total = sum(values)
            return {
                'label': label,
                'values': values,
                'total': total,
                'taxable': total if taxable else None,
            }

        rows = [build_row('Gross', 'gross', False)]
        for label, fname, taxable in COMPONENT_ROW_DEFS:
            rows.append(build_row(label, fname, taxable))
        for label, fname in DEDUCTION_ROW_DEFS:
            rows.append(build_row(label, fname, False))
        rows.append(build_row('Net Pay', 'net_pay', False))

        rows[0]['taxable'] = sum(
            r['total'] for r in rows
            if r['label'] in ('Basic', 'HRA', 'Overtime', 'Special Allowances')
        )

        pt_total = next((r['total'] for r in rows if r['label'] == 'PT'), 0)
        income_tax_deducted_total = next((r['total'] for r in rows if r['label'] == 'Income Tax'), 0)
        computation = self._compute_new_regime_computation(
            emp, rows[0]['taxable'], pt_total, income_tax_deducted_total)

        return {
            'found': True,
            'fy_label': fy_label,
            'fy_start_year': fy_start_year,
            'month_labels': month_labels,
            'rows': rows,
            'computation': computation,
        }

    def _new_regime_tax_on_income(self, income):
        slabs = [
            (400000, 0.0), (400000, 0.05), (400000, 0.10), (400000, 0.15),
            (400000, 0.20), (400000, 0.25), (float('inf'), 0.30),
        ]
        tax = 0.0
        remaining = income
        for width, rate in slabs:
            if remaining <= 0:
                break
            amt = min(remaining, width)
            tax += amt * rate
            remaining -= amt
        return round(tax)

    def _compute_new_regime_computation(self, emp, gross_salary, prof_tax_paid, tax_deducted_ytd):
        STANDARD_DEDUCTION = 75000

        exemption_10 = {'hra': 0, 'lta': 0, 'reimbursements': 0}
        balance_c = gross_salary - sum(exemption_10.values())

        exemption_16 = {'professional_tax': prof_tax_paid, 'standard_deduction': STANDARD_DEDUCTION}
        income_e = max(0, balance_c - sum(exemption_16.values()))

        other_income_f = {'house_property': 0, 'previous_employer': 0}
        net_total_g = income_e + sum(other_income_f.values())

        deduction_h = {'sec_80c': 0, 'sec_80ccd_1b': 0, 'sec_80d': 0, 'other_vi_a': 0}
        total_income_i = max(0, net_total_g - sum(deduction_h.values()))

        tax_j = self._new_regime_tax_on_income(total_income_i)
        rebate_k = tax_j if total_income_i <= 1200000 else 0
        relief_l = 0
        tax_after_rebate = max(0, tax_j - rebate_k - relief_l)
        surcharge_m = round(tax_after_rebate * 0.10) if total_income_i > 5000000 else 0
        cess_n = round((tax_after_rebate + surcharge_m) * 0.04)
        total_tax_o = tax_after_rebate + surcharge_m + cess_n
        tax_paid_prev_p = 0
        tax_deductible_q = total_tax_o - tax_paid_prev_p

        return {
            'company_name': request.env.company.name,
            'employee_code': emp._payroll_id(),
            'employee_name': emp.name,
            'designation': emp.job_id.name if emp.job_id else '',
            'doj': emp.kredily_date_of_joining.strftime('%b. %-d, %Y') if emp.kredily_date_of_joining else '',
            'pan_number': emp.kredily_pan_number or '',
            'a_gross_salary': gross_salary,
            'b_exemption_10': sum(exemption_10.values()),
            'b_hra': exemption_10['hra'],
            'b_lta': exemption_10['lta'],
            'b_reimbursements': exemption_10['reimbursements'],
            'c_balance': balance_c,
            'd_exemption_16': sum(exemption_16.values()),
            'd_professional_tax': exemption_16['professional_tax'],
            'd_standard_deduction': exemption_16['standard_deduction'],
            'e_income_chargeable': income_e,
            'f_other_income': sum(other_income_f.values()),
            'f_house_property': other_income_f['house_property'],
            'f_previous_employer': other_income_f['previous_employer'],
            'g_net_total_income': net_total_g,
            'h_deduction_vi_a': sum(deduction_h.values()),
            'h_80c': deduction_h['sec_80c'],
            'h_80ccd_1b': deduction_h['sec_80ccd_1b'],
            'h_80d': deduction_h['sec_80d'],
            'h_other_vi_a': deduction_h['other_vi_a'],
            'i_total_income': total_income_i,
            'j_tax_on_income': tax_j,
            'k_rebate_87a_a': rebate_k,
            'l_relief_87a_b': relief_l,
            'm_surcharge': surcharge_m,
            'n_cess': cess_n,
            'o_total_tax_payable': total_tax_o,
            'p_tax_paid_previous_employer': tax_paid_prev_p,
            'q_tax_deductible': tax_deductible_q,
        }

    def _get_company_card_default(self, key):
        icp = request.env['ir.config_parameter'].sudo()
        if key == 'template':
            return icp.get_param('kredily.card_template_default', 'split_pro')
        return icp.get_param('kredily.card_color_default', '#4f46e5')

    @http.route('/kredily/directory/stationery/save_default', type='json', auth='user')
    def directory_stationery_save_default(self, template, color):
        icp = request.env['ir.config_parameter'].sudo()
        icp.set_param('kredily.card_template_default', template)
        icp.set_param('kredily.card_color_default', color)
        return {'success': True}

    @http.route('/kredily/directory/stationery/rollout', type='json', auth='user')
    def directory_stationery_rollout(self, template, color):
        env = request.env
        env['hr.employee'].search([]).write({
            'kredily_card_template': template,
            'kredily_card_color': color,
        })
        icp = env['ir.config_parameter'].sudo()
        icp.set_param('kredily.card_template_default', template)
        icp.set_param('kredily.card_color_default', color)
        return {'success': True, 'count': env['hr.employee'].search_count([])}

    @http.route('/kredily/directory/stationery/save_employee', type='json', auth='user')
    def directory_stationery_save_employee(self, employee_id, template, color):
        emp = request.env['hr.employee'].browse(int(employee_id))
        if emp.exists():
            emp.write({'kredily_card_template': template, 'kredily_card_color': color})
        return {'success': True}

    # ── ID Studio ───────────────────────────────────────────────

    @http.route('/kredily/id_studio/employees', type='json', auth='user')
    def id_studio_employees(self):
        employees = request.env['hr.employee'].search([('active', '=', True)], order='name asc')
        return [{
            'id': e.id,
            'name': e.name,
            'code': e.kredily_employee_code or str(e.id),
        } for e in employees]

    @http.route('/kredily/id_studio/employee_detail', type='json', auth='user')
    def id_studio_employee_detail(self, employee_id):
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {}
        company = emp.company_id or request.env.company
        addr_bits = [company.street, company.city,
                     company.state_id.name if company.state_id else '', company.country_id.name if company.country_id else '',
                     company.zip]
        emergency = self._get_family_list(emp, 'emergency')
        return {
            'id': emp.id,
            'name': emp.name,
            'code': emp.kredily_employee_code or str(emp.id),
            'designation': emp.job_id.name if emp.job_id else '',
            'department': emp.department_id.name if emp.department_id else '',
            'grade': emp.kredily_grade_id.name if emp.kredily_grade_id else '',
            'blood_group': emp.kredily_blood_group or '',
            'date_of_joining': emp.kredily_date_of_joining.strftime('%d %b %Y') if emp.kredily_date_of_joining else '',
            'valid_until': emp.kredily_contract_valid_upto.strftime('%b %Y') if emp.kredily_contract_valid_upto else '',
            'emergency_contact': emergency[0]['phone_number'] if emergency else '',
            'office_address_lines': [b for b in addr_bits if b],
            'has_photo': bool(emp.image_1920),
            'photo_url': '/web/image/hr.employee/%d/image_128' % emp.id,
            'company_name': company.name or '',
            'company_website': (company.website or '').replace('https://', '').replace('http://', ''),
            'mobile_phone': emp.mobile_phone or emp.work_phone or '',
            'qr_id_url': '/kredily/id_studio/qr?employee_id=%d&kind=id' % emp.id,
            'qr_vcard_url': '/kredily/id_studio/qr?employee_id=%d&kind=vcard' % emp.id,
        }

    @http.route('/kredily/id_studio/qr', type='http', auth='user', methods=['GET'], csrf=False)
    def id_studio_qr(self, employee_id, kind='id', **kwargs):
        import qrcode
        import io as _io
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return request.make_response('', status=404)
        company = emp.company_id or request.env.company
        if kind == 'vcard':
            addr_bits = [company.street, company.city,
                         company.state_id.name if company.state_id else '', company.zip]
            address = ', '.join(b for b in addr_bits if b)
            phone = emp.mobile_phone or emp.work_phone or ''
            data = (
                'BEGIN:VCARD\nVERSION:3.0\nN:%s\nFN:%s\nORG:%s\nTITLE:%s\n'
                'TEL:%s\nADR:;;%s\nURL:%s\nEND:VCARD'
            ) % (
                emp.name, emp.name, company.name or '',
                emp.job_id.name if emp.job_id else '',
                phone, address, company.website or '',
            )
        else:
            data = 'Employee Verification\nName: %s\nEmployee ID: %s\nCompany: %s' % (
                emp.name, emp.kredily_employee_code or str(emp.id), company.name or '',
            )
        img = qrcode.make(data, border=1)
        buf = _io.BytesIO()
        img.save(buf, format='PNG')
        return request.make_response(
            buf.getvalue(),
            headers=[('Content-Type', 'image/png'), ('Cache-Control', 'no-cache')],
        )

    def _id_studio_settings_record(self):
        icp = request.env['ir.config_parameter'].sudo()
        raw = icp.get_param('kredily.id_studio_settings', '')
        defaults = {
            'card_type': 'id',
            'id_template': 'minimal_pro',
            'visiting_template': 'minimal_white',
            'primary_color': '#7015f9',
            'secondary_color': '#EF4444',
            'dual_color': True,
            'opt_logo': True,
            'opt_qr': True,
            'opt_valid': True,
            'opt_nfc': True,
        }
        if raw:
            try:
                defaults.update(json.loads(raw))
            except (ValueError, TypeError):
                pass
        return defaults

    @http.route('/kredily/id_studio/settings/get', type='json', auth='user')
    def id_studio_settings_get(self):
        return self._id_studio_settings_record()

    @http.route('/kredily/id_studio/settings/save', type='json', auth='user')
    def id_studio_settings_save(self, vals):
        icp = request.env['ir.config_parameter'].sudo()
        current = self._id_studio_settings_record()
        current.update(vals or {})
        icp.set_param('kredily.id_studio_settings', json.dumps(current))
        return current

    @http.route('/kredily/id_studio/rollout', type='json', auth='user')
    def id_studio_rollout(self, vals):
        icp = request.env['ir.config_parameter'].sudo()
        current = self._id_studio_settings_record()
        current.update(vals or {})
        icp.set_param('kredily.id_studio_settings', json.dumps(current))
        template = current['id_template'] if current.get('card_type', 'id') == 'id' else current['visiting_template']
        request.env['hr.employee'].sudo().search([]).write({
            'kredily_card_template': template,
            'kredily_card_color': current.get('primary_color') or '#7015f9',
        })
        return {'success': True, 'count': request.env['hr.employee'].search_count([('active', '=', True)])}

    def _compute_probation_end(self, emp):
        if emp.kredily_date_of_joining and emp.kredily_probation_period:
            try:
                days = int(str(emp.kredily_probation_period).strip())
                return (emp.kredily_date_of_joining + datetime.timedelta(days=days)).strftime('%d %b %Y')
            except (ValueError, TypeError):
                return ''
        return ''

    def _get_reporting_managers(self, emp):
        managers = []
        if emp.parent_id:
            managers.append({
                'id': emp.parent_id.id,
                'name': emp.parent_id.name,
                'type': 'Primary',
                'department': emp.parent_id.department_id.name if emp.parent_id.department_id else '',
                'designation': emp.parent_id.job_id.name if emp.parent_id.job_id else '',
            })
        if emp.coach_id:
            managers.append({
                'id': emp.coach_id.id,
                'name': emp.coach_id.name,
                'type': 'Secondary',
                'department': emp.coach_id.department_id.name if emp.coach_id.department_id else '',
                'designation': emp.coach_id.job_id.name if emp.coach_id.job_id else '',
            })
        return managers

    def _get_direct_reports(self, emp):
        return [{
            'id': r.id,
            'name': r.name,
            'department': r.department_id.name if r.department_id else '',
            'designation': r.job_id.name if r.job_id else '',
        } for r in emp.child_ids]

    def _get_employee_custom_fields(self, emp):
        fields_def = request.env['kredily.employee.custom.field'].search([], order='sequence asc, id asc')
        values = request.env['kredily.employee.custom.field.value'].search([
            ('employee_id', '=', emp.id), ('field_id', 'in', fields_def.ids)])
        value_by_field = {v.field_id.id: v.value for v in values}
        return [{
            'id': f.id,
            'name': f.name,
            'field_type': f.field_type,
            'is_required': f.is_required,
            'value': value_by_field.get(f.id) or '',
        } for f in fields_def]

    def _get_career_progression(self, emp):
        logs = request.env['kredily.effective.date.log'].search([
            ('employee_id', '=', emp.id), ('category', '=', 'designation_change'),
        ], order='effective_date desc, id desc')
        dept = emp.department_id.name if emp.department_id else ''
        rows = []
        for i, log in enumerate(logs):
            prev = logs[i - 1] if i > 0 else None
            rows.append({
                'id': log.id,
                'title': log.description or '',
                'department': dept,
                'start': log.effective_date.strftime('%d/%m/%Y') if log.effective_date else '',
                'end': prev.effective_date.strftime('%d/%m/%Y') if (prev and prev.effective_date) else 'Present',
            })
        if not rows:
            rows = [{
                'id': 0,
                'title': emp.job_id.name if emp.job_id else '—',
                'department': dept,
                'start': emp.kredily_date_of_joining.strftime('%d/%m/%Y') if emp.kredily_date_of_joining else '',
                'end': 'Present',
            }]
        return rows

    @http.route('/kredily/directory/employee_custom_field/update', type='json', auth='user')
    def directory_employee_custom_field_update(self, employee_id, field_id, value):
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        rec = request.env['kredily.employee.custom.field.value'].search([
            ('employee_id', '=', emp.id), ('field_id', '=', int(field_id))], limit=1)
        if rec:
            rec.write({'value': value})
        else:
            request.env['kredily.employee.custom.field.value'].create({
                'employee_id': emp.id, 'field_id': int(field_id), 'value': value,
            })
        return {'success': True}

    @http.route('/kredily/directory/manager/set', type='json', auth='user')
    def directory_manager_set(self, employee_id, manager_type, manager_employee_id):
        emp = request.env['hr.employee'].browse(int(employee_id))
        manager = request.env['hr.employee'].browse(int(manager_employee_id))
        if not emp.exists() or not manager.exists():
            return {'success': False, 'error': 'Employee not found'}
        if manager_type == 'secondary':
            emp.write({'coach_id': manager.id})
            record_type = 'Secondary'
        else:
            emp.write({'parent_id': manager.id})
            record_type = 'Primary'
        return {
            'success': True,
            'record': {
                'id': manager.id,
                'name': manager.name,
                'type': record_type,
                'department': manager.department_id.name if manager.department_id else '',
                'designation': manager.job_id.name if manager.job_id else '',
            },
        }

    @http.route('/kredily/directory/manager/remove', type='json', auth='user')
    def directory_manager_remove(self, employee_id, manager_type):
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        if manager_type == 'secondary':
            emp.write({'coach_id': False})
        else:
            emp.write({'parent_id': False})
        return {'success': True}

    def _get_documents_list(self, emp):
        env = request.env
        verif_map = dict(env['kredily.employee.document']._fields['verification'].selection)
        records = env['kredily.employee.document'].search([('employee_id', '=', emp.id)])
        return [{
            'id': r.id,
            'category': r.category or 'id_proof',
            'doc_type': r.doc_type or '',
            'doc_id_number': r.doc_id_number or '',
            'description': r.description or '',
            'uploaded_by': r.uploaded_by or '',
            'verification': verif_map.get(r.verification, ''),
            'use_for_photo_id': r.use_for_photo_id,
            'use_for_dob': r.use_for_dob,
            'use_for_current_address': r.use_for_current_address,
            'use_for_permanent_address': r.use_for_permanent_address,
            'attachment_filename': r.attachment_filename or '',
            'has_attachment': bool(r.attachment),
            'uploaded_on': r.create_date.strftime('%d/%m/%Y') if r.create_date else '',
        } for r in records]

    def _get_files_list(self, emp):
        env = request.env
        records = env['kredily.employee.file'].search([('employee_id', '=', emp.id)])
        return [{
            'id': r.id,
            'name': r.name or '',
            'uploaded_by': r.uploaded_by or '',
            'upload_date': r.create_date.strftime('%d %b %Y') if r.create_date else '',
            'attachment_filename': r.attachment_filename or '',
            'has_attachment': bool(r.attachment),
        } for r in records]

    def _get_family_list(self, emp, kind):
        env = request.env
        rel_map = dict(env['kredily.employee.family']._fields['relationship'].selection)
        records = env['kredily.employee.family'].search([('employee_id', '=', emp.id), ('kind', '=', kind)])
        return [{
            'id': r.id,
            'name': r.name or '',
            'relationship': rel_map.get(r.relationship, ''),
            'date_of_birth': r.date_of_birth.strftime('%d %b %Y') if r.date_of_birth else '',
            'dependant': r.dependant,
            'phone_number': r.phone_number or '',
            'raw': {
                'name': r.name or '',
                'relationship': r.relationship or '',
                'date_of_birth': r.date_of_birth and r.date_of_birth.strftime('%Y-%m-%d') or '',
                'dependant': bool(r.dependant),
                'phone_number': r.phone_number or '',
            },
        } for r in records]

    def _get_education_list(self, emp):
        env = request.env
        qual_map = dict(env['kredily.employee.education']._fields['qualification_type'].selection)
        course_map = dict(env['kredily.employee.education']._fields['course_type'].selection)
        records = env['kredily.employee.education'].search([('employee_id', '=', emp.id)])
        return [{
            'id': r.id,
            'qualification_type': qual_map.get(r.qualification_type, ''),
            'course_name': r.course_name or '',
            'course_type': course_map.get(r.course_type, ''),
            'stream': r.stream or '',
            'course_start_date': r.course_start_date.strftime('%d %b %Y') if r.course_start_date else '',
            'course_end_date': r.course_end_date.strftime('%d %b %Y') if r.course_end_date else '',
            'college_name': r.college_name or '',
            'university_name': r.university_name or '',
            'raw': {
                'qualification_type': r.qualification_type or '',
                'course_name': r.course_name or '',
                'course_type': r.course_type or '',
                'stream': r.stream or '',
                'course_start_date': r.course_start_date and r.course_start_date.strftime('%Y-%m-%d') or '',
                'course_end_date': r.course_end_date and r.course_end_date.strftime('%Y-%m-%d') or '',
                'college_name': r.college_name or '',
                'university_name': r.university_name or '',
            },
        } for r in records]

    @http.route('/kredily/directory/employee_photo/update', type='json', auth='user')
    def directory_employee_photo_update(self, employee_id, image_base64):
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        emp.sudo().write({'image_1920': image_base64})
        return {'success': True}

    @http.route('/kredily/directory/update_profile', type='json', auth='user')
    def directory_update_profile(self, employee_id, section, vals):
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}

        write_vals = {}
        if section == 'personal':
            name = ' '.join([p for p in [
                vals.get('first_name', ''), vals.get('middle_name', ''), vals.get('last_name', '')
            ] if p])
            if name:
                write_vals['name'] = name
            if vals.get('dob'):
                age_error = self._employee_age_error(vals['dob'])
                if age_error:
                    return {'success': False, 'error': age_error}
                write_vals['birthday'] = vals['dob']
            if vals.get('gender'):
                write_vals['gender'] = vals['gender']
            if vals.get('blood_group'):
                write_vals['kredily_blood_group'] = vals['blood_group']
            if vals.get('marital'):
                write_vals['marital'] = vals['marital']
            write_vals['kredily_disabled'] = vals.get('disabled') == 'yes'
        elif section == 'contact':
            phone_val = (vals.get('work_phone') or '').strip()
            alt_phone_val = (vals.get('mobile_phone') or '').strip()
            if phone_val and not re.match(r'^\d{10}$', phone_val):
                return {'success': False, 'error': 'Please enter a valid Indian number'}
            if alt_phone_val and not re.match(r'^\d{10}$', alt_phone_val):
                return {'success': False, 'error': 'Please enter a valid Indian number'}
            # Only check values that are actually being changed, so an unchanged phone/email
            # isn't rejected because of an unrelated duplicate record. Both phone fields and
            # both email fields are checked independently since either can be edited here.
            dup_messages = []
            if (vals.get('work_phone') or '') != (emp.work_phone or ''):
                dup_messages += self._employee_duplicate_messages(
                    request.env, vals.get('work_phone'), '', exclude_id=emp.id,
                    phone_message='Phone number already in use', email_message='')
            if (vals.get('mobile_phone') or '') != (emp.mobile_phone or ''):
                dup_messages += self._employee_duplicate_messages(
                    request.env, vals.get('mobile_phone'), '', exclude_id=emp.id,
                    phone_message='Phone number already in use', email_message='')
            if (vals.get('work_email') or '').strip().lower() != (emp.work_email or '').strip().lower():
                dup_messages += self._employee_duplicate_messages(
                    request.env, '', vals.get('work_email'), exclude_id=emp.id,
                    phone_message='', email_message='Email already in use')
            if (vals.get('private_email') or '').strip().lower() != (emp.private_email or '').strip().lower():
                dup_messages += self._employee_duplicate_messages(
                    request.env, '', vals.get('private_email'), exclude_id=emp.id,
                    phone_message='', email_message='Email already in use')
            dup_messages = list(dict.fromkeys(dup_messages))
            if dup_messages:
                return {'success': False, 'error': ' '.join(dup_messages)}
            write_vals['work_email'] = vals.get('work_email') or False
            write_vals['private_email'] = vals.get('private_email') or False
            write_vals['work_phone'] = vals.get('work_phone') or False
            write_vals['mobile_phone'] = vals.get('mobile_phone') or False
        elif section == 'address':
            write_vals.update({
                'kredily_curr_address_line1': vals.get('curr_address_line1') or False,
                'kredily_curr_address_line2': vals.get('curr_address_line2') or False,
                'kredily_curr_country': vals.get('curr_country') or False,
                'kredily_curr_state': vals.get('curr_state') or False,
                'kredily_curr_city': vals.get('curr_city') or False,
                'kredily_curr_pincode': vals.get('curr_pincode') or False,
                'kredily_house_type': vals.get('house_type') or False,
                'kredily_staying_since': vals.get('staying_since') or False,
                'kredily_living_since': vals.get('living_since') or False,
                'kredily_same_as_current': bool(vals.get('same_as_current')),
            })
            if vals.get('same_as_current'):
                write_vals.update({
                    'kredily_perm_address_line1': vals.get('curr_address_line1') or False,
                    'kredily_perm_address_line2': vals.get('curr_address_line2') or False,
                    'kredily_perm_country': vals.get('curr_country') or False,
                    'kredily_perm_state': vals.get('curr_state') or False,
                    'kredily_perm_city': vals.get('curr_city') or False,
                    'kredily_perm_pincode': vals.get('curr_pincode') or False,
                })
            else:
                write_vals.update({
                    'kredily_perm_address_line1': vals.get('perm_address_line1') or False,
                    'kredily_perm_address_line2': vals.get('perm_address_line2') or False,
                    'kredily_perm_country': vals.get('perm_country') or False,
                    'kredily_perm_state': vals.get('perm_state') or False,
                    'kredily_perm_city': vals.get('perm_city') or False,
                    'kredily_perm_pincode': vals.get('perm_pincode') or False,
                })
        elif section == 'basic_info':
            write_vals.update({
                'kredily_employee_code': vals.get('employee_code') or False,
                'kredily_employee_type': vals.get('employee_type') or False,
                'kredily_date_of_joining': vals.get('date_of_joining') or False,
                'kredily_probation_period': vals.get('probation_period') or False,
                'kredily_probation_status': vals.get('probation_status') or False,
                'kredily_billing_status': vals.get('billing_status') or False,
            })
            if vals.get('work_location'):
                try:
                    write_vals['work_location_id'] = int(vals['work_location'])
                except (ValueError, TypeError):
                    pass
            try:
                write_vals['kredily_work_experience_years'] = int(vals.get('work_experience_years') or 0)
            except (ValueError, TypeError):
                pass
            try:
                write_vals['kredily_work_experience_months'] = int(vals.get('work_experience_months') or 0)
            except (ValueError, TypeError):
                pass
        elif section == 'work_info':
            write_vals['kredily_job_title'] = vals.get('job_title') or False
            write_vals['kredily_sub_department'] = vals.get('sub_department') or False
            if vals.get('designation'):
                try:
                    write_vals['job_id'] = int(vals['designation'])
                except (ValueError, TypeError):
                    pass
            if vals.get('department'):
                try:
                    write_vals['department_id'] = int(vals['department'])
                except (ValueError, TypeError):
                    pass
        elif section == 'resignation':
            if vals.get('employee_status') in ('active', 'inactive'):
                make_active = vals['employee_status'] == 'active'
                if not make_active and emp.user_id and emp.user_id == request.env.user:
                    return {'success': False, 'error': 'You cannot make your own profile inactive.'}
                write_vals['active'] = make_active
            write_vals.update({
                'kredily_resignation_date': vals.get('resignation_date') or False,
                'kredily_resignation_status': vals.get('resignation_status') or 'none',
                'kredily_notice_period': vals.get('notice_period') or False,
                'kredily_last_working_day': vals.get('last_working_day') or False,
            })
        else:
            return {'success': False, 'error': 'Unknown section'}

        emp.write(write_vals)
        return {'success': True}

    @http.route('/kredily/directory/education/add', type='json', auth='user')
    def directory_education_add(self, employee_id, vals):
        env = request.env
        qual_map = dict(env['kredily.employee.education']._fields['qualification_type'].selection)
        course_map = dict(env['kredily.employee.education']._fields['course_type'].selection)
        rec = env['kredily.employee.education'].create({
            'employee_id': int(employee_id),
            'qualification_type': vals.get('qualification_type') or False,
            'course_name': vals.get('course_name') or False,
            'course_type': vals.get('course_type') or False,
            'stream': vals.get('stream') or False,
            'course_start_date': vals.get('course_start_date') or False,
            'course_end_date': vals.get('course_end_date') or False,
            'college_name': vals.get('college_name') or False,
            'university_name': vals.get('university_name') or False,
        })
        return {
            'success': True,
            'record': {
                'id': rec.id,
                'qualification_type': qual_map.get(rec.qualification_type, ''),
                'course_name': rec.course_name or '',
                'course_type': course_map.get(rec.course_type, ''),
                'stream': rec.stream or '',
                'course_start_date': rec.course_start_date.strftime('%d %b %Y') if rec.course_start_date else '',
                'course_end_date': rec.course_end_date.strftime('%d %b %Y') if rec.course_end_date else '',
                'college_name': rec.college_name or '',
                'university_name': rec.university_name or '',
            },
        }

    @http.route('/kredily/directory/education/delete', type='json', auth='user')
    def directory_education_delete(self, record_id):
        rec = request.env['kredily.employee.education'].browse(int(record_id))
        if rec.exists():
            rec.unlink()
        return {'success': True}

    @http.route('/kredily/directory/education/update', type='json', auth='user')
    def directory_education_update(self, record_id, vals):
        rec = request.env['kredily.employee.education'].browse(int(record_id))
        if not rec.exists():
            return {'success': False, 'error': 'Qualification not found.'}
        rec.write({
            'qualification_type': vals.get('qualification_type') or False,
            'course_name': vals.get('course_name') or False,
            'course_type': vals.get('course_type') or False,
            'stream': vals.get('stream') or False,
            'course_start_date': vals.get('course_start_date') or False,
            'course_end_date': vals.get('course_end_date') or False,
            'college_name': vals.get('college_name') or False,
            'university_name': vals.get('university_name') or False,
        })
        return {'success': True}

    @http.route('/kredily/directory/family/update', type='json', auth='user')
    def directory_family_update(self, record_id, vals):
        rec = request.env['kredily.employee.family'].browse(int(record_id))
        if not rec.exists():
            return {'success': False, 'error': 'Family member not found.'}
        rec.write({
            'name': vals.get('name') or False,
            'relationship': vals.get('relationship') or False,
            'date_of_birth': vals.get('date_of_birth') or False,
            'dependant': bool(vals.get('dependant')),
            'phone_number': vals.get('phone_number') or False,
        })
        return {'success': True}

    @http.route('/kredily/directory/family/add', type='json', auth='user')
    def directory_family_add(self, employee_id, kind, vals):
        env = request.env
        rel_map = dict(env['kredily.employee.family']._fields['relationship'].selection)
        rec = env['kredily.employee.family'].create({
            'employee_id': int(employee_id),
            'kind': kind,
            'name': vals.get('name') or False,
            'relationship': vals.get('relationship') or False,
            'date_of_birth': vals.get('date_of_birth') or False,
            'dependant': bool(vals.get('dependant')),
            'phone_number': vals.get('phone_number') or False,
        })
        return {
            'success': True,
            'record': {
                'id': rec.id,
                'name': rec.name or '',
                'relationship': rel_map.get(rec.relationship, ''),
                'date_of_birth': rec.date_of_birth.strftime('%d %b %Y') if rec.date_of_birth else '',
                'dependant': rec.dependant,
                'phone_number': rec.phone_number or '',
            },
        }

    @http.route('/kredily/directory/family/delete', type='json', auth='user')
    def directory_family_delete(self, record_id):
        rec = request.env['kredily.employee.family'].browse(int(record_id))
        if rec.exists():
            rec.unlink()
        return {'success': True}

    @http.route('/kredily/directory/document/add', type='json', auth='user')
    def directory_document_add(self, employee_id, vals):
        env = request.env
        emp = env['hr.employee'].browse(int(employee_id))
        # This Documents tab is only reachable by the admin (there's no separate
        # employee self-service upload flow), so anything added here is the admin
        # uploading on the employee's behalf and is auto-approved.
        create_vals = {
            'employee_id': int(employee_id),
            'category': vals.get('category') or 'id_proof',
            'doc_type': vals.get('doc_type') or False,
            'doc_id_number': vals.get('doc_id_number') or False,
            'description': vals.get('description') or False,
            'uploaded_by': emp.name if emp.exists() else env.user.name,
            'verification': 'verified',
            'use_for_photo_id': bool(vals.get('use_for_photo_id')),
            'use_for_dob': bool(vals.get('use_for_dob')),
            'use_for_current_address': bool(vals.get('use_for_current_address')),
            'use_for_permanent_address': bool(vals.get('use_for_permanent_address')),
        }
        if vals.get('attachment'):
            create_vals['attachment'] = vals['attachment']
            create_vals['attachment_filename'] = vals.get('attachment_filename') or False
        rec = env['kredily.employee.document'].create(create_vals)
        return {
            'success': True,
            'record': {
                'id': rec.id,
                'category': rec.category or 'id_proof',
                'doc_type': rec.doc_type or '',
                'doc_id_number': rec.doc_id_number or '',
                'description': rec.description or '',
                'uploaded_by': rec.uploaded_by or '',
                'verification': 'Verified',
                'use_for_photo_id': rec.use_for_photo_id,
                'use_for_dob': rec.use_for_dob,
                'use_for_current_address': rec.use_for_current_address,
                'use_for_permanent_address': rec.use_for_permanent_address,
                'attachment_filename': rec.attachment_filename or '',
                'has_attachment': bool(rec.attachment),
            },
        }

    @http.route('/kredily/directory/document/approve', type='json', auth='user')
    def directory_document_approve(self, record_id):
        rec = request.env['kredily.employee.document'].browse(int(record_id))
        if not rec.exists():
            return {'success': False, 'error': 'Document not found'}
        rec.write({'verification': 'verified'})
        return {'success': True, 'verification': 'Verified'}

    @http.route('/kredily/directory/document/reject', type='json', auth='user')
    def directory_document_reject(self, record_id):
        rec = request.env['kredily.employee.document'].browse(int(record_id))
        if not rec.exists():
            return {'success': False, 'error': 'Document not found'}
        rec.write({'verification': 'rejected'})
        return {'success': True, 'verification': 'Rejected'}

    @http.route('/kredily/directory/document/update', type='json', auth='user')
    def directory_document_update(self, record_id, vals):
        rec = request.env['kredily.employee.document'].browse(int(record_id))
        if not rec.exists():
            return {'success': False, 'error': 'Document not found'}
        write_vals = {
            'doc_type': vals.get('doc_type') or False,
            'doc_id_number': vals.get('doc_id_number') or False,
            'description': vals.get('description') or False,
            'use_for_photo_id': bool(vals.get('use_for_photo_id')),
            'use_for_dob': bool(vals.get('use_for_dob')),
            'use_for_current_address': bool(vals.get('use_for_current_address')),
            'use_for_permanent_address': bool(vals.get('use_for_permanent_address')),
        }
        if vals.get('attachment'):
            write_vals['attachment'] = vals['attachment']
            write_vals['attachment_filename'] = vals.get('attachment_filename') or False
        rec.write(write_vals)
        return {
            'success': True,
            'record': {
                'id': rec.id,
                'category': rec.category or 'id_proof',
                'doc_type': rec.doc_type or '',
                'doc_id_number': rec.doc_id_number or '',
                'description': rec.description or '',
                'uploaded_by': rec.uploaded_by or '',
                'verification': dict(rec._fields['verification'].selection).get(rec.verification, ''),
                'use_for_photo_id': rec.use_for_photo_id,
                'use_for_dob': rec.use_for_dob,
                'use_for_current_address': rec.use_for_current_address,
                'use_for_permanent_address': rec.use_for_permanent_address,
                'attachment_filename': rec.attachment_filename or '',
                'has_attachment': bool(rec.attachment),
            },
        }

    @http.route('/kredily/directory/document/reset', type='json', auth='user')
    def directory_document_reset(self, record_id):
        rec = request.env['kredily.employee.document'].browse(int(record_id))
        if not rec.exists():
            return {'success': False, 'error': 'Document not found'}
        rec.write({'verification': 'pending'})
        return {'success': True, 'verification': 'Pending'}

    @http.route('/kredily/directory/document/delete', type='json', auth='user')
    def directory_document_delete(self, record_id):
        rec = request.env['kredily.employee.document'].browse(int(record_id))
        if rec.exists():
            rec.unlink()
        return {'success': True}

    @http.route('/kredily/directory/file/add', type='json', auth='user')
    def directory_file_add(self, employee_id, vals):
        env = request.env
        emp = env['hr.employee'].browse(int(employee_id))
        create_vals = {
            'employee_id': int(employee_id),
            'name': vals.get('name') or (vals.get('attachment_filename') or 'Untitled'),
            'uploaded_by': emp.name if emp.exists() else env.user.name,
        }
        if vals.get('attachment'):
            create_vals['attachment'] = vals['attachment']
            create_vals['attachment_filename'] = vals.get('attachment_filename') or False
        rec = env['kredily.employee.file'].create(create_vals)
        return {
            'success': True,
            'record': {
                'id': rec.id,
                'name': rec.name or '',
                'uploaded_by': rec.uploaded_by or '',
                'upload_date': rec.create_date.strftime('%d %b %Y') if rec.create_date else '',
                'attachment_filename': rec.attachment_filename or '',
                'has_attachment': bool(rec.attachment),
            },
        }

    @http.route('/kredily/directory/file/delete', type='json', auth='user')
    def directory_file_delete(self, record_id):
        rec = request.env['kredily.employee.file'].browse(int(record_id))
        if rec.exists():
            rec.unlink()
        return {'success': True}

    @http.route('/kredily/my_employee_id', type='json', auth='user')
    def kredily_my_employee_id(self):
        emp = request.env.user.employee_id
        return {'employee_id': emp.id if emp else False, 'name': emp.name if emp else ''}

    @staticmethod
    def _personal_tax_tip(emp, fy_tds):
        """Rule-based tip from the employee's own declaration (no external AI)."""
        try:
            d = request.env['kredily.declaration'].employee_view(emp)
        except Exception:
            return ''
        amounts = {x['key']: x['amount'] for x in d.get('sections', [])}
        inr = lambda v: '₹{:,.0f}'.format(v)
        if d.get('status') != 'submitted':
            if d.get('window', {}).get('open'):
                return 'You have not submitted your investment declaration yet. Submit it in Tax Center so TDS is not over-deducted.'
            return 'Your declaration window is closed and nothing was submitted, so TDS is computed without exemptions.'
        if d.get('regime') == 'new':
            return 'You are on the new tax regime, so 80C, HRA and 80D do not apply. If your investments are large, compare the old regime in Tax Center.'
        gap = 150000 - (amounts.get('sec_80c') or 0)
        if gap > 0:
            return 'You have declared %s under Section 80C. You can invest %s more to use the full ₹1,50,000 limit and cut your tax. TDS so far this year: %s.' % (
                inr(amounts.get('sec_80c') or 0), inr(gap), inr(fy_tds))
        nps_gap = 50000 - (amounts.get('nps') or 0)
        if nps_gap > 0:
            return 'Your 80C limit is fully used. You can also invest up to %s in NPS (Section 80CCD(1B)) for an extra deduction. TDS so far this year: %s.' % (inr(nps_gap), inr(fy_tds))
        return 'Your 80C limit is fully used. TDS so far this year: %s. Review HRA and 80D for more savings.' % inr(fy_tds)

    @http.route('/kredily/my_pay/hub', type='json', auth='user')
    def my_pay_hub(self):
        """Employee-facing Payroll 2.0 Hub: latest payslip + financial-year-to-date totals."""
        env = request.env
        emp = env.user.employee_id
        if not emp:
            return {'found': False}
        regs = env['kredily.pay.register'].search(
            [('employee_id', '=', emp.id)], order='id desc')
        regs = regs.sorted(key=lambda r: r.payroll_id.period_start or datetime.date.min, reverse=True)
        if not regs:
            return {'found': False, 'employee_name': emp.name}
        latest = regs[0]
        start = latest.payroll_id.period_start
        fy_year = start.year if start.month >= 4 else start.year - 1
        fy_start = datetime.date(fy_year, 4, 1)
        fy_regs = regs.filtered(lambda r: r.payroll_id.period_start and r.payroll_id.period_start >= fy_start)
        gross = latest.gross or 0
        net = latest.net_pay or 0
        return {
            'found': True,
            'tax_tip': self._personal_tax_tip(emp, round(sum(fy_regs.mapped('income_tax')))),
            'employee_name': emp.name,
            'period_label': start.strftime('%b %Y').upper(),
            'period_short': start.strftime('%b %Y'),
            'fy_label': 'FY %02d-%02d' % (fy_year % 100, (fy_year + 1) % 100),
            'net_pay': round(net),
            'gross': round(gross),
            'deductions': round(gross - net),
            'working_days': _paid_days(latest.working_days),
            'total_days': _total_days(latest.working_days),
            'fy_earned': round(sum(fy_regs.mapped('gross'))),
            'fy_tds': round(sum(fy_regs.mapped('income_tax'))),
            'fy_take_home': round(sum(fy_regs.mapped('net_pay'))),
            'fy_pf': round(sum(fy_regs.mapped('pf_employee')) + sum(fy_regs.mapped('pf_employer'))),
            'payroll_id': latest.payroll_id.id,
            'latest_record_id': latest.id,
            'payslips': [{
                'id': r.id,
                'month': r.payroll_id.period_start.strftime('%b').upper(),
                'year': r.payroll_id.period_start.year,
                'title': 'Payslip · ' + r.payroll_id.period_start.strftime('%b %Y'),
                'fy': '%d-%02d' % (
                    r.payroll_id.period_start.year if r.payroll_id.period_start.month >= 4 else r.payroll_id.period_start.year - 1,
                    (r.payroll_id.period_start.year + 1 if r.payroll_id.period_start.month >= 4 else r.payroll_id.period_start.year) % 100),
                'gross': round(r.gross or 0),
                'deductions': round((r.gross or 0) - (r.net_pay or 0)),
                'net': round(r.net_pay or 0),
                'status': r.payroll_status,
            } for r in regs if r.payroll_id.period_start],
        }

    @http.route('/kredily/my_pay/structure', type='json', auth='user')
    def my_pay_structure(self):
        """Employee Salary Structure tab: current breakup + revision history."""
        env = request.env
        emp = env.user.employee_id
        if not emp:
            return {'found': False}

        def lakh(v):
            return '₹%s L' % (('%.2f' % (v / 100000.0)).rstrip('0').rstrip('.'))

        def dfmt(d):
            return d.strftime('%-d %b %Y') if d else ''

        reg = env['kredily.pay.register'].search(
            [('employee_id', '=', emp.id)], order='id desc')
        reg = reg.sorted(key=lambda r: r.payroll_id.period_start or datetime.date.min, reverse=True)[:1]
        comps = [('Basic', 'basic'), ('HRA', 'hra'), ('Special Allowances', 'special_allowance'),
                 ('Medical Allowance', 'medical_allowance'), ('Hotel Allowance', 'hotel_allowance'),
                 ('Petrol Allowance', 'petrol_allowance_1'), ('Petrol', 'petrol'), ('Overtime', 'overtime')]
        rows = []
        if reg:
            for label, fname in comps:
                m = round(getattr(reg, fname, 0) or 0)
                if m:
                    rows.append({'label': label, 'monthly': m, 'annual': m * 12})
            if rows:
                total = sum(r['monthly'] for r in rows)
                rows.append({'label': 'Gross', 'monthly': total, 'annual': total * 12, 'bold': True})

        history = []
        contracts = env['hr.contract'].sudo().search(
            [('employee_id', '=', emp.id), ('state', '!=', 'cancel')], order='date_start desc')
        for c in contracts:
            ctc = (c.wage or 0) * 12
            history.append({
                'title': lakh(ctc),
                'sub': '%s · %s' % (dfmt(c.date_start), lakh(ctc)),
                'kind': 'revision',
            })
        doj = emp.kredily_date_of_joining or (contracts[-1].date_start if contracts else False)
        role = (emp.job_id.name if emp.job_id else '') or emp.job_title or ''
        history.append({
            'title': 'Joined',
            'sub': ' · '.join([p for p in (dfmt(doj), role) if p]),
            'kind': 'joined',
        })
        return {'found': True, 'rows': rows, 'history': history}

    @http.route('/kredily/my_pay/bank', type='json', auth='user')
    def my_pay_bank(self):
        """Employee Bank & Account tab: salary bank, identity/statutory numbers, addresses."""
        emp = request.env.user.employee_id
        if not emp:
            return {'found': False}
        emp = emp.sudo()

        def join(*parts):
            return ', '.join(p for p in parts if p)

        acct = emp.kredily_account_number or ''
        return {
            'found': True,
            'bank': {
                'holder': emp.kredily_bank_account_holder_name or '',
                'bank_name': emp.kredily_bank_name or '',
                'branch': emp.kredily_branch_name or '',
                'ifsc': emp.kredily_ifsc_code or '',
                'account_masked': ('•' * max(len(acct) - 4, 0) + acct[-4:]) if acct else '',
            } if (acct or emp.kredily_bank_name) else None,
            'pan': emp.kredily_pan_number or '',
            'aadhaar': ('XXXX XXXX ' + emp.kredily_aadhaar_number[-4:]) if emp.kredily_aadhaar_number else '',
            'uan': emp.kredily_uan or '',
            'esi': emp.kredily_esi_number or '',
            'current_address': join(emp.kredily_curr_address_line1, emp.kredily_curr_address_line2,
                                    emp.kredily_curr_city, emp.kredily_curr_state, emp.kredily_curr_pincode),
            'permanent_address': join(emp.kredily_perm_address_line1, emp.kredily_perm_address_line2,
                                      emp.kredily_perm_city, emp.kredily_perm_state, emp.kredily_perm_pincode),
            'perm_address': {
                'line1': emp.kredily_perm_address_line1 or '',
                'line2': emp.kredily_perm_address_line2 or '',
                'city': emp.kredily_perm_city or '',
                'state': emp.kredily_perm_state or '',
                'pincode': emp.kredily_perm_pincode or '',
            },
        }

    @http.route('/kredily/my_profile/policies', type='json', auth='user')
    def my_profile_policies(self):
        env = request.env
        emp = env.user.employee_id
        policies = env['kredily.company.policy'].sudo().search([], order='id asc')
        accepted = {}
        if emp:
            for a in env['kredily.policy.acceptance'].sudo().search([('employee_id', '=', emp.id)]):
                accepted[a.policy_id.id] = a.accepted_on
        return {'rows': [{
            'id': p.id,
            'name': p.name or '',
            'added': p.create_date.strftime('%d/%m/%Y') if p.create_date else '',
            'accepted': accepted[p.id].strftime('%d/%m/%Y') if p.id in accepted else '',
        } for p in policies]}

    @http.route('/kredily/my_profile/policy/accept', type='json', auth='user')
    def my_profile_policy_accept(self, policy_id):
        env = request.env
        emp = env.user.employee_id
        if not emp:
            return {'success': False}
        Acc = env['kredily.policy.acceptance'].sudo()
        if not Acc.search_count([('employee_id', '=', emp.id), ('policy_id', '=', int(policy_id))]):
            Acc.create({'employee_id': emp.id, 'policy_id': int(policy_id)})
        return {'success': True}

    @http.route('/kredily/my_profile/policy/send_otp', type='json', auth='user')
    def my_profile_policy_send_otp(self, policy_id):
        """Email a one-time code before the employee can accept a policy (Kredily eSign flow)."""
        import logging
        env = request.env
        emp = env.user.employee_id
        if not emp:
            return {'success': False, 'error': 'No employee record is linked to your login.'}
        policy = env['kredily.company.policy'].sudo().browse(int(policy_id)).exists()
        if not policy:
            return {'success': False, 'error': 'Policy not found.'}
        if env['kredily.policy.acceptance'].sudo().search_count([
                ('employee_id', '=', emp.id), ('policy_id', '=', policy.id)]):
            return {'success': False, 'error': 'You have already accepted this policy.'}
        email = emp.work_email or emp.private_email or env.user.email
        if not email:
            return {'success': False, 'error': 'Add an email address to your profile first.'}
        if not env['ir.mail_server'].sudo().search_count([('active', '=', True)]):
            return {'success': False,
                    'error': 'Outgoing email is not set up yet. Ask your HR admin to configure SMTP.'}
        code = env['kredily.policy.otp'].issue(emp, policy)
        try:
            env['mail.mail'].sudo().create({
                'subject': 'Your policy acceptance code',
                'body_html': '<p>Your code to accept <b>%s</b> is <b>%s</b>. It expires in 10 minutes.</p>'
                             % (policy.name, code),
                'email_to': email,
                'auto_delete': True,
            }).send(raise_exception=True)
        except Exception:
            logging.getLogger(__name__).exception('Policy OTP email failed')
            return {'success': False, 'error': 'Could not send the code email. Try again later.'}
        local, _, domain = email.partition('@')
        masked = (local[:2] + '***@' + domain) if domain else '***'
        return {'success': True, 'masked': masked}

    @http.route('/kredily/my_profile/policy/verify_otp', type='json', auth='user')
    def my_profile_policy_verify_otp(self, policy_id, code):
        env = request.env
        emp = env.user.employee_id
        policy = env['kredily.company.policy'].sudo().browse(int(policy_id)).exists()
        if not emp or not policy:
            return {'success': False, 'error': 'Policy not found.'}
        ok, msg = env['kredily.policy.otp'].check(emp, policy, code)
        if not ok:
            return {'success': False, 'error': msg}
        Acc = env['kredily.policy.acceptance'].sudo()
        if not Acc.search_count([('employee_id', '=', emp.id), ('policy_id', '=', policy.id)]):
            Acc.create({'employee_id': emp.id, 'policy_id': policy.id})
        return {'success': True}

    @http.route('/kredily/my_pay/identity/save', type='json', auth='user')
    def my_pay_identity_save(self, aadhaar=''):
        emp = request.env.user.employee_id
        if not emp:
            return {'success': False, 'error': 'No employee linked to your user.'}
        digits = re.sub(r'\s+', '', aadhaar or '')
        if digits and not re.fullmatch(r'\d{12}', digits):
            return {'success': False, 'error': 'Aadhaar must be exactly 12 digits.'}
        emp.sudo().write({'kredily_aadhaar_number': digits or False})
        return {'success': True}

    @http.route('/kredily/my_pay/perm_address/save', type='json', auth='user')
    def my_pay_perm_address_save(self, line1='', line2='', city='', state='', pincode=''):
        emp = request.env.user.employee_id
        if not emp:
            return {'success': False, 'error': 'No employee linked to your user.'}
        vals = {
            'line1': (line1 or '').strip(),
            'line2': (line2 or '').strip(),
            'city': (city or '').strip(),
            'state': (state or '').strip(),
            'pincode': (pincode or '').strip(),
        }
        if not vals['line1']:
            return {'success': False, 'error': 'Address line 1 is required.'}
        if vals['pincode'] and not re.fullmatch(r'\d{6}', vals['pincode']):
            return {'success': False, 'error': 'Pincode must be 6 digits.'}
        emp.sudo().write({
            'kredily_perm_address_line1': vals['line1'],
            'kredily_perm_address_line2': vals['line2'] or False,
            'kredily_perm_city': vals['city'] or False,
            'kredily_perm_state': vals['state'] or False,
            'kredily_perm_pincode': vals['pincode'] or False,
        })
        return {'success': True}

    @http.route('/kredily/my_pay/bank/save', type='json', auth='user')
    def my_pay_bank_save(self, holder='', account_number='', ifsc='', effective_date=''):
        emp = request.env.user.employee_id
        if not emp:
            return {'success': False, 'error': 'No employee linked to your user.'}
        holder = (holder or '').strip()
        account = re.sub(r'\s+', '', account_number or '')
        ifsc = (ifsc or '').strip().upper()
        if not holder:
            return {'success': False, 'error': 'Account holder name is required.'}
        if len(holder) < 3 or not re.fullmatch(r"[A-Za-z][A-Za-z .'-]*", holder):
            return {'success': False, 'error': 'Enter the account holder name using letters only.'}
        if re.fullmatch(r'(\d)\1+', re.sub(r'\s+', '', account_number or '')):
            return {'success': False, 'error': 'Enter a valid account number.'}
        if not re.fullmatch(r'\d{9,18}', account):
            return {'success': False, 'error': 'Account number must be 9-18 digits.'}
        if not re.fullmatch(r'[A-Z]{4}0[A-Z0-9]{6}', ifsc):
            return {'success': False, 'error': 'Enter a valid IFSC code (e.g. HDFC0001234).'}
        dup = self._bank_account_duplicate_error(request.env, ifsc, account, exclude_id=emp.id)
        if dup:
            return {'success': False, 'error': dup}
        emp.sudo().write({
            'kredily_bank_account_holder_name': holder,
            'kredily_account_number': account,
            'kredily_ifsc_code': ifsc,
        })
        return {'success': True}

    @http.route('/kredily/my_pay/tax', type='json', auth='user')
    def my_pay_tax(self):
        """Employee Tax Center: month-wise projection sheet + FY tax computation."""
        env = request.env
        emp = env.user.employee_id
        if not emp:
            return {'found': False}
        regs = env['kredily.pay.register'].search([('employee_id', '=', emp.id)])
        regs = regs.filtered(lambda r: r.payroll_id.period_start)
        if not regs:
            return {'found': False}
        latest = max(regs.mapped('payroll_id.period_start'))
        fy_year = latest.year if latest.month >= 4 else latest.year - 1
        months = [(fy_year, m) for m in range(4, 13)] + [(fy_year + 1, m) for m in range(1, 4)]
        by_month = {}
        for r in regs:
            ps = r.payroll_id.period_start
            by_month[(ps.year, ps.month)] = r
        components = [
            ('Gross', 'gross'), ('Basic', 'basic'), ('HRA', 'hra'), ('Overtime', 'overtime'),
            ('Petrol', 'petrol'), ('Hotel Allowance', 'hotel_allowance'),
            ('Medical Allowance', 'medical_allowance'), ('Petrol Allowance', 'petrol_allowance_1'),
            ('Special Allowances', 'special_allowance'), ('PF Employee', 'pf_employee'),
            ('ESI Employee', 'esi_employee'), ('Income Tax', 'income_tax'), ('Net Pay', 'net_pay'),
        ]
        always = {'gross', 'basic', 'hra', 'overtime', 'special_allowance', 'pf_employee',
                  'esi_employee', 'income_tax', 'net_pay'}
        rows = []
        for label, fname in components:
            vals = [round(getattr(by_month[k], fname, 0) or 0) if k in by_month else 0 for k in months]
            if fname in always or any(vals):
                rows.append({'label': label, 'values': vals, 'bold': fname in ('gross', 'net_pay')})
        gross_total = sum(round(r.gross or 0) for k, r in by_month.items() if k in months)
        tax_paid = sum(round(r.income_tax or 0) for k, r in by_month.items() if k in months)

        # "Show tax projection / computation to employees" (Pay Settings >
        # Access Control). Admins and the CEO always see both; for everyone
        # else the hidden data is not sent at all.
        settings = env['kredily.payroll.settings'].get_settings()
        privileged = self._is_ceo(env) or env.user.has_group('base.group_system') \
            or env.user.has_group('hr.group_hr_manager')
        # The restriction only starts from the Access Control effective date.
        restricted = effective_on(settings, 'access_control_effective_date', datetime.date.today())
        show_projection = privileged or not restricted or bool(settings.get('show_tax_projection'))
        show_computation = privileged or not restricted or bool(settings.get('show_tax_computation'))
        return {
            'found': True,
            'show_projection': show_projection,
            'show_computation': show_computation,
            'fy_label': 'FY %d–%d' % (fy_year, fy_year + 1),
            'months': [datetime.date(y, m, 1).strftime('%b').upper() for y, m in months],
            'rows': rows if show_projection else [],
            'computation': self._my_pay_tax_view(
                env['kredily.pay.register'].tax_summary(emp, fy_year)) if show_computation else None,
        }

    @staticmethod
    def _my_pay_tax_view(t):
        """Shape a kredily.pay.register.tax_summary() for the Tax Computation sheet."""
        income_from_salary = t['gross'] - t['exempt']
        deductions = t['pt'] + t['std_deduction'] + t['hra_exemption']
        net_salary = income_from_salary - deductions
        return {
            'gross': t['gross'], 'exemptions': t['exempt'], 'hra': t['hra_exemption'], 'lta': 0,
            'reimb': t['exempt'], 'regime': t['regime'],
            'income_from_salary': income_from_salary,
            'deductions': deductions, 'pt': t['pt'], 'std_deduction': t['std_deduction'],
            'net_salary': net_salary,
            'other_income': 0, 'house_property': 0, 'prev_employer_income': 0,
            'gross_total': net_salary,
            'chapter_via': t['c80'] + t['d80'] + t['nps'], 'c80': t['c80'], 'd80': t['d80'], 'nps': t['nps'], 'other_ded': 0,
            'taxable': t['taxable'],
            'tax_on_income': t['tax_on_income'], 'rebate': t['rebate'], 'relief89': 0, 'surcharge': 0,
            'cess': t['cess'], 'total_tax': t['total_tax'],
            'prev_tax': 0, 'balance_tax': max(t['total_tax'] - t['tax_paid'], 0),
            'tax_paid': t['tax_paid'],
        }

    @http.route('/kredily/attendance/anomaly_count', type='json', auth='user')
    def attendance_anomaly_count(self, employee_id):
        env = request.env
        emp = env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'count': 0}

        today = datetime.date.today()
        month_start = today.replace(day=1)
        range_start = datetime.datetime.combine(month_start, datetime.time.min)
        range_end = datetime.datetime.combine(today, datetime.time.max)

        count = env['hr.attendance'].search_count([
            ('employee_id', '=', emp.id),
            ('check_in', '>=', range_start),
            ('check_in', '<=', range_end),
            ('check_out', '=', False),
        ])
        return {'count': count}

    def _self_or_admin_employee(self, env, emp):
        """True when the logged-in user may read this employee's full record:
        their own record, or any record for CEO / HR admins."""
        if not emp or not emp.exists():
            return False
        me = env.user.employee_id
        if me and me.id == emp.id:
            return True
        return self._company_admin_error(env) is None

    def _company_admin_error(self, env, ceo_only=False):
        """Server-side guard for Company Profile writes. Returns an error dict
        for users who are not CEO / HR admin (or system admin), else None."""
        user = env.user
        if user.has_group('base.group_system') or self._is_ceo(env):
            return None
        if not ceo_only and (user.has_group('hr.group_hr_manager') or
                             (user.employee_id and user.employee_id.kredily_is_admin)):
            return None
        return {'success': False, 'error': 'Only the CEO or an HR admin can change the company profile.'}

    def _is_ceo(self, env):
        employee = env.user.employee_id
        return bool(employee and employee.job_id and employee.job_id.name == 'CEO')

    @http.route('/kredily/directory/delete_employees', type='json', auth='user')
    def directory_delete_employees(self, employee_ids):
        """HR admin action: instead of deleting immediately, raise a deletion
        request that the CEO must approve before the employees are removed."""
        env = request.env
        emps = env['hr.employee'].browse([int(i) for i in employee_ids])
        if not emps.exists():
            return {'success': False, 'error': 'Selected employee(s) not found.'}
        try:
            env['kredily.deletion.request'].create({
                'employee_ids': [(6, 0, emps.ids)],
                'employee_names_snapshot': ', '.join(emps.mapped('name')),
                'requested_by': env.user.id,
            })
            return {'success': True, 'pending_approval': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    @http.route('/kredily/directory/deletion_requests', type='json', auth='user')
    def directory_deletion_requests(self):
        env = request.env
        requests = env['kredily.deletion.request'].search([])
        return {
            'requests': [r._to_dict() for r in requests],
            'is_ceo': self._is_ceo(env),
        }

    def _decide_deletion_request(self, env, deletion_request, approve):
        """Shared CEO-only approve/reject logic for a single deletion request.
        Returns an error string, or False on success."""
        if not deletion_request.exists():
            return 'Deletion request not found.'
        if deletion_request.state != 'pending':
            return 'This request has already been decided.'

        if approve:
            deletion_request.employee_ids.unlink()
            deletion_request.write({
                'state': 'approved',
                'decided_by': env.user.id,
                'decided_date': fields.Datetime.now(),
            })
        else:
            deletion_request.write({
                'state': 'rejected',
                'decided_by': env.user.id,
                'decided_date': fields.Datetime.now(),
            })
        return False

    @http.route('/kredily/directory/deletion_request_decide', type='json', auth='user')
    def directory_deletion_request_decide(self, request_id, approve):
        env = request.env
        if not self._is_ceo(env):
            return {'success': False, 'error': 'Only the CEO can approve or reject deletion requests.'}

        deletion_request = env['kredily.deletion.request'].browse(int(request_id))
        error = self._decide_deletion_request(env, deletion_request, approve)
        if error:
            return {'success': False, 'error': error}
        return {'success': True}

    @http.route('/kredily/directory/deletion_requests/bulk_approve', type='json', auth='user')
    def directory_deletion_requests_bulk_approve(self, request_ids):
        """CEO-only: approve several pending deletion requests in a single call
        (backs the 'Bulk Approve' button on the Settings > Deletion table)."""
        env = request.env
        if not self._is_ceo(env):
            return {'success': False, 'error': 'Only the CEO can approve deletion requests.'}

        approved_ids = []
        errors = []
        for rid in {int(i) for i in request_ids}:
            deletion_request = env['kredily.deletion.request'].browse(rid)
            error = self._decide_deletion_request(env, deletion_request, True)
            if error:
                errors.append({'request_id': rid, 'error': error})
            else:
                approved_ids.append(rid)

        return {'success': True, 'approved_ids': approved_ids, 'errors': errors}

    @http.route('/kredily/directory/settings/employee_id/get', type='json', auth='user')
    def directory_settings_employee_id_get(self):
        env = request.env
        icp = env['ir.config_parameter'].sudo()
        return {
            'enabled': icp.get_param('kredily.empid_enabled', '0') == '1',
            'prefix': icp.get_param('kredily.empid_prefix', ''),
            'digits': icp.get_param('kredily.empid_digits', ''),
            'starting_from': icp.get_param('kredily.empid_starting_from', ''),
            'suggestedStart': env['hr.employee'].search_count([]) + 1,
        }

    @http.route('/kredily/directory/settings/employee_id/save', type='json', auth='user')
    def directory_settings_employee_id_save(self, enabled, prefix, digits, starting_from):
        env = request.env
        icp = env['ir.config_parameter'].sudo()
        icp.set_param('kredily.empid_enabled', '1' if enabled else '0')
        icp.set_param('kredily.empid_prefix', prefix or '')
        icp.set_param('kredily.empid_digits', str(digits or ''))
        icp.set_param('kredily.empid_starting_from', str(starting_from or ''))
        return {
            'success': True,
            'settings': {
                'enabled': bool(enabled),
                'prefix': prefix or '',
                'digits': digits or '',
                'starting_from': starting_from or '',
                'suggestedStart': env['hr.employee'].search_count([]) + 1,
            },
        }

    def _invite_employee(self, env, emp):
        """Send (or resend) a Kredily account-activation invite to one employee.
        Shared by the single reinvite action and the bulk 'ROLL-OUT Kredily' action
        so both send the exact same real portal-access email."""
        email = (emp.work_email or emp.private_email or '').strip()
        if not email:
            return {'success': False, 'error': 'This employee has no email address on file.'}

        partner = emp.work_contact_id.sudo()
        if not partner:
            return {'success': False, 'error': 'This employee has no linked contact record.'}
        if partner.email != email:
            partner.write({'email': email})

        wizard = env['portal.wizard'].sudo().create({'partner_ids': [(6, 0, [partner.id])]})
        wizard_user = wizard.user_ids.filtered(lambda u: u.partner_id.id == partner.id)
        if not wizard_user:
            return {'success': False, 'error': 'Could not prepare an invitation for this employee.'}
        wizard_user = wizard_user[0]

        try:
            if wizard_user.is_portal:
                wizard_user.action_invite_again()
            else:
                wizard_user.action_grant_access()
        except Exception as e:
            return {'success': False, 'error': str(e)}

        # Best-effort link-back to the new portal user. The portal wizard can
        # already assign this user to a different (unrelated) hr.employee record
        # internally on some setups, which then collides with the uniqueness
        # constraint here. That link-back is a nice-to-have, not required for the
        # invite email itself, so never let a conflict here undo the invite that
        # was already sent above.
        if wizard_user.user_id and not emp.user_id:
            try:
                with env.cr.savepoint():
                    emp.sudo().user_id = wizard_user.user_id.id
            except Exception as e:
                _logger.warning(
                    "Could not link portal user %s back to employee %s: %s",
                    wizard_user.user_id.id, emp.id, e,
                )

        emp.sudo().kredily_invite_count += 1
        return {'success': True, 'invite_count': emp.kredily_invite_count, 'email': email}

    @http.route('/kredily/directory/reinvite', type='json', auth='user')
    def directory_reinvite(self, employee_id):
        env = request.env
        emp = env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        return self._invite_employee(env, emp)

    @http.route('/kredily/directory/rollout_kredily', type='json', auth='user')
    def directory_rollout_kredily(self):
        """Send activation links to every active employee who hasn't signed in yet
        (i.e. no linked user, or a linked user that has never logged in)."""
        env = request.env
        employees = env['hr.employee'].search([('active', '=', True)])

        invited = []
        already_active = 0
        failed = []
        for emp in employees:
            if emp.user_id and emp.user_id.login_date:
                already_active += 1
                continue
            res = self._invite_employee(env, emp)
            if res.get('success'):
                invited.append(emp.name)
            else:
                failed.append({'name': emp.name, 'error': res.get('error')})

        return {
            'success': True,
            'invited_count': len(invited),
            'already_active_count': already_active,
            'failed': failed,
        }

    # ── Directory Verify tab ──────────────────────────────────────
    VERIFY_FIELDS = [
        'email', 'phone', 'dob', 'pan', 'permanent_address', 'current_address',
        'personal_email', 'alternate_phone', 'gender', 'blood_group', 'marital_status',
        'education', 'family_details', 'emergency_contact',
    ]
    VERIFY_COMPOUND_FIELDS = {'education', 'family_details', 'emergency_contact'}
    VERIFY_SELECT_FIELDS = {
        'gender': [('male', 'Male'), ('female', 'Female'), ('other', 'Other')],
        'marital_status': [('single', 'Single'), ('married', 'Married'), ('cohabitant', 'Legal Cohabitant'),
                            ('widower', 'Widower'), ('divorced', 'Divorced')],
        'blood_group': [('a+', 'A+'), ('a-', 'A-'), ('b+', 'B+'), ('b-', 'B-'),
                         ('ab+', 'AB+'), ('ab-', 'AB-'), ('o+', 'O+'), ('o-', 'O-')],
    }
    VERIFY_LABELS = {
        'email': 'Official Email',
        'phone': 'Phone Number',
        'dob': 'Date of Birth',
        'pan': 'PAN Number',
        'permanent_address': 'Permanent Address',
        'current_address': 'Current Address',
        'personal_email': 'Personal Email',
        'alternate_phone': 'Alternate Phone Number',
        'gender': 'Gender',
        'blood_group': 'Blood Group',
        'marital_status': 'Marital Status',
        'education': 'Education',
        'family_details': 'Family Details',
        'emergency_contact': 'Emergency Contact',
    }

    def _verify_compound_detail(self, emp, field):
        env = request.env
        if field == 'education':
            edu = env['kredily.employee.education'].sudo().search([('employee_id', '=', emp.id)], limit=1)
            qual = dict(edu._fields['qualification_type'].selection).get(edu.qualification_type, '') \
                if edu and edu.qualification_type else ''
            return [('Qualification', qual), ('Course', edu.course_name if edu else ''),
                    ('College', edu.college_name if edu else '')]
        if field == 'family_details':
            fam = env['kredily.employee.family'].sudo().search(
                [('employee_id', '=', emp.id), ('kind', '=', 'member')], limit=1)
            rel = dict(fam._fields['relationship'].selection).get(fam.relationship, '') \
                if fam and fam.relationship else ''
            dob = fam.date_of_birth.strftime('%d %b %Y') if fam and fam.date_of_birth else ''
            return [('Name', fam.name if fam else ''), ('Relation', rel), ('DOB', dob)]
        if field == 'emergency_contact':
            ec = env['kredily.employee.family'].sudo().search(
                [('employee_id', '=', emp.id), ('kind', '=', 'emergency')], limit=1)
            rel = dict(ec._fields['relationship'].selection).get(ec.relationship, '') \
                if ec and ec.relationship else ''
            return [('Name', ec.name if ec else ''), ('Relation', rel), ('Phone No.', ec.phone_number if ec else '')]
        return []

    def _verify_field_value(self, emp, field):
        if field == 'email':
            return emp.work_email or ''
        if field == 'phone':
            return emp.work_phone or emp.mobile_phone or ''
        if field == 'dob':
            return emp.birthday.strftime('%d %b %Y') if emp.birthday else ''
        if field == 'pan':
            return emp.kredily_pan_number or ''
        if field == 'permanent_address':
            parts = [emp.kredily_perm_address_line1, emp.kredily_perm_city,
                     emp.kredily_perm_state, emp.kredily_perm_pincode]
            return ', '.join(p for p in parts if p)
        if field == 'current_address':
            parts = [emp.kredily_curr_address_line1, emp.kredily_curr_city,
                     emp.kredily_curr_state, emp.kredily_curr_pincode]
            return ', '.join(p for p in parts if p)
        if field == 'personal_email':
            return emp.private_email or ''
        if field == 'alternate_phone':
            return emp.kredily_alternate_phone or ''
        if field == 'gender':
            return dict(self.VERIFY_SELECT_FIELDS['gender']).get(emp.gender, '') if emp.gender else ''
        if field == 'blood_group':
            return dict(self.VERIFY_SELECT_FIELDS['blood_group']).get(emp.kredily_blood_group, '') \
                if emp.kredily_blood_group else ''
        if field == 'marital_status':
            return dict(self.VERIFY_SELECT_FIELDS['marital_status']).get(emp.marital, '') if emp.marital else ''
        if field in self.VERIFY_COMPOUND_FIELDS:
            return ', '.join(v for _, v in self._verify_compound_detail(emp, field) if v)
        return ''

    def _verify_field_raw(self, emp, field):
        """Underlying editable value (for pre-filling the edit input), as opposed to the display value."""
        if field == 'email':
            return emp.work_email or ''
        if field == 'phone':
            return emp.work_phone or ''
        if field == 'dob':
            return emp.birthday.isoformat() if emp.birthday else ''
        if field == 'pan':
            return emp.kredily_pan_number or ''
        if field == 'permanent_address':
            return emp.kredily_perm_address_line1 or ''
        if field == 'current_address':
            return emp.kredily_curr_address_line1 or ''
        if field == 'personal_email':
            return emp.private_email or ''
        if field == 'alternate_phone':
            return emp.kredily_alternate_phone or ''
        if field == 'gender':
            return emp.gender or ''
        if field == 'blood_group':
            return emp.kredily_blood_group or ''
        if field == 'marital_status':
            return emp.marital or ''
        return ''

    def _verify_row(self, emp, colors):
        parts = emp.name.strip().split()
        initials = (parts[0][0] + (parts[-1][0] if len(parts) > 1 else '')).upper() if parts else 'U'
        row = {
            'id': emp.id,
            'emp_code': emp._payroll_id(),
            'name': emp.name,
            'avatar': initials,
            'avatar_color': colors[emp.id % len(colors)],
            'fields': {},
        }
        for f in self.VERIFY_FIELDS:
            if f in self.VERIFY_COMPOUND_FIELDS:
                detail = self._verify_compound_detail(emp, f)
                value = ', '.join(v for _, v in detail if v)
                row['fields'][f] = {
                    'value': value,
                    'completed': bool(value),
                    'verified': bool(emp[f'kredily_{f}_verified']),
                    'detail': detail,
                }
            else:
                value = self._verify_field_value(emp, f)
                row['fields'][f] = {
                    'value': value,
                    'raw_value': self._verify_field_raw(emp, f),
                    'completed': bool(value),
                    'verified': bool(emp[f'kredily_{f}_verified']),
                }
        return row

    @http.route('/kredily/directory/verify/list', type='json', auth='user')
    def directory_verify_list(self, search='', page=1, per_page=20, **kwargs):
        env = request.env
        domain = []
        if search:
            domain += [('name', 'ilike', search)]

        Employee = env['hr.employee']
        total = Employee.search_count(domain)
        offset = (max(1, int(page)) - 1) * int(per_page)
        employees = Employee.search(domain, order='id asc', offset=offset, limit=int(per_page))

        colors = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32', '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5']
        rows = [self._verify_row(emp, colors) for emp in employees]

        all_employees = Employee.search(domain)
        pending_count = 0
        for emp in all_employees:
            for f in self.VERIFY_FIELDS:
                value = self._verify_field_value(emp, f)
                if value and not emp[f'kredily_{f}_verified']:
                    pending_count += 1
                    break

        pages = max(1, -(-total // int(per_page))) if per_page else 1
        return {'rows': rows, 'total': total, 'page': int(page), 'pages': pages, 'pending_count': pending_count}

    @http.route('/kredily/directory/people_summary', type='json', auth='user')
    def directory_people_summary(self, **kwargs):
        """Aggregates behind the People sub-tabs: Overview, Org Chart,
        Lifecycle, Insights and the pending-verification list."""
        env = request.env
        Employee = env['hr.employee']
        colors = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32', '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5']
        inactive_emps = Employee.with_context(active_test=False).search([('active', '=', False)])
        active = Employee.search([])
        total = len(active)

        signed_in = active.filtered(lambda e: e.user_id and e.user_id.login_date)
        not_signed_in = total - len(signed_in)

        today = fields.Date.today()
        cutoff = today - datetime.timedelta(days=30)

        def _joined(e):
            return e.kredily_date_of_joining or (e.create_date and e.create_date.date())

        joined_30 = active.filtered(lambda e: _joined(e) and _joined(e) >= cutoff)
        tenures = [(today - _joined(e)).days / 365.25 for e in active if _joined(e) and _joined(e) <= today]
        avg_tenure = round(sum(tenures) / len(tenures), 1) if tenures else 0
        women = active.filtered(lambda e: e.gender == 'female')
        female_pct = round(100 * len(women) / total) if total else 0

        # Pending verification = active employees with at least one filled,
        # unverified field (same definition as verify/list).
        pending = []
        for emp in active:
            row = self._verify_row(emp, colors)
            row_fields = row['fields']
            unverified = sum(1 for f in row_fields.values() if f['completed'] and not f['verified'])
            missing = sum(1 for f in row_fields.values() if not f['completed'])
            if unverified:
                pending.append({
                    'id': row['id'],
                    'emp_code': row['emp_code'],
                    'name': row['name'],
                    'unverified': unverified,
                    'missing': missing,
                })
        pending.sort(key=lambda p: (-p['unverified'], p['name'].lower()))

        departments = {}
        for emp in active:
            key = emp.department_id.name if emp.department_id else 'No Department'
            departments[key] = departments.get(key, 0) + 1

        teams = []
        for manager in active.mapped('parent_id'):
            reports = active.filtered(lambda e: e.parent_id == manager)
            teams.append({
                'id': manager.id,
                'name': manager.name,
                'designation': manager.job_id.name or '',
                'reports': [{
                    'id': r.id,
                    'name': r.name,
                    'designation': r.job_id.name or '',
                } for r in reports.sorted(lambda e: e.name.lower())],
            })
        teams.sort(key=lambda t: (-len(t['reports']), t['name'].lower()))

        insights = []
        if pending:
            insights.append(f"{len(pending)} profiles need attention (verification pending)")
        if not_signed_in:
            insights.append(f"{not_signed_in} employees have not signed in yet")
        if joined_30:
            insights.append(f"{len(joined_30)} joined in the last 30 days")
        if inactive_emps:
            insights.append(f"{len(inactive_emps)} inactive employees")
        if teams:
            insights.append(f"{teams[0]['name']} has the largest team ({len(teams[0]['reports'])} reports)")

        return {
            'headcount': total,
            'signed_in': len(signed_in),
            'not_signed_in': not_signed_in,
            'joined_30': len(joined_30),
            'avg_tenure': avg_tenure,
            'female_pct': female_pct,
            'inactive': len(inactive_emps),
            'pending_count': len(pending),
            'pending': pending,
            'departments': sorted(
                [{'name': k, 'count': v} for k, v in departments.items()],
                key=lambda d: -d['count'],
            ),
            'teams': teams,
            'insights': insights,
        }

    @http.route('/kredily/directory/verify/update_field', type='json', auth='user')
    def directory_verify_update_field(self, employee_id, field, value):
        if field not in self.VERIFY_FIELDS:
            return {'success': False, 'error': 'Unknown field'}
        if field in self.VERIFY_COMPOUND_FIELDS:
            return {'success': False, 'error': f'{self.VERIFY_LABELS[field]} is edited from the employee profile.'}
        emp = request.env['hr.employee'].sudo().browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}

        value = (value or '').strip()
        vals = {f'kredily_{field}_verified': False}
        if field == 'email':
            vals['work_email'] = value
        elif field == 'phone':
            vals['work_phone'] = value
        elif field == 'dob':
            try:
                vals['birthday'] = datetime.datetime.strptime(value, '%Y-%m-%d').date() if value else False
            except ValueError:
                return {'success': False, 'error': 'Invalid date format, expected YYYY-MM-DD'}
        elif field == 'pan':
            vals['kredily_pan_number'] = value
        elif field == 'permanent_address':
            vals['kredily_perm_address_line1'] = value
        elif field == 'current_address':
            vals['kredily_curr_address_line1'] = value
        elif field == 'personal_email':
            vals['private_email'] = value
        elif field == 'alternate_phone':
            vals['kredily_alternate_phone'] = value
        elif field in self.VERIFY_SELECT_FIELDS:
            allowed = dict(self.VERIFY_SELECT_FIELDS[field])
            if value not in allowed:
                return {'success': False, 'error': f'Invalid {self.VERIFY_LABELS[field]} value'}
            model_field = {'gender': 'gender', 'marital_status': 'marital', 'blood_group': 'kredily_blood_group'}[field]
            vals[model_field] = value

        emp.write(vals)
        new_value = self._verify_field_value(emp, field)
        return {'success': True, 'field': field, 'value': new_value,
                'raw_value': self._verify_field_raw(emp, field),
                'completed': bool(new_value), 'verified': False}

    @http.route('/kredily/directory/verify/toggle', type='json', auth='user')
    def directory_verify_toggle(self, employee_id, field, verified):
        if field not in self.VERIFY_FIELDS:
            return {'success': False, 'error': 'Unknown field'}
        emp = request.env['hr.employee'].sudo().browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}

        if verified and not self._verify_field_value(emp, field):
            return {'success': False, 'error': f'{self.VERIFY_LABELS[field]} has no value to verify yet.'}

        emp.write({f'kredily_{field}_verified': bool(verified)})
        return {'success': True, 'field': field, 'verified': bool(verified)}

    @http.route('/kredily/directory/verify/bulk_verify', type='json', auth='user')
    def directory_verify_bulk_verify(self, employee_ids):
        env = request.env
        employees = env['hr.employee'].sudo().browse([int(i) for i in employee_ids])
        count = 0
        for emp in employees:
            vals = {}
            for f in self.VERIFY_FIELDS:
                if self._verify_field_value(emp, f) and not emp[f'kredily_{f}_verified']:
                    vals[f'kredily_{f}_verified'] = True
            if vals:
                emp.write(vals)
                count += 1
        return {'success': True, 'count': count}

    @http.route('/kredily/directory/verify/notify', type='json', auth='user')
    def directory_verify_notify(self, employee_ids):
        env = request.env
        employees = env['hr.employee'].sudo().browse([int(i) for i in employee_ids])
        notified = 0
        skipped = 0
        for emp in employees:
            missing = [self.VERIFY_LABELS[f] for f in self.VERIFY_FIELDS if not self._verify_field_value(emp, f)]
            email = emp.work_email or emp.private_email
            if not missing or not email:
                skipped += 1
                continue
            body = (
                f'<p>Hi {emp.name},</p>'
                f'<p>Please complete the following information in your employee profile:</p>'
                f'<ul>{"".join(f"<li>{m}</li>" for m in missing)}</ul>'
            )
            env['mail.mail'].sudo().create({
                'subject': 'Action required: complete your profile information',
                'body_html': body,
                'email_to': email,
            }).send()
            notified += 1
        return {'success': True, 'notified': notified, 'skipped': skipped}

    def _employee_age_error(self, dob_str):
        if not dob_str:
            return None
        try:
            dob = fields.Date.from_string(dob_str)
        except Exception:
            return None
        if not dob:
            return None
        today = datetime.date.today()
        if dob > today:
            return 'Employee must be at least 18 years old'
        age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        if age < 18:
            return 'Employee must be at least 18 years old'
        return None

    def _employee_duplicate_messages(self, env, phone, email, exclude_id=None,
                                      phone_message='Phone Number is already in Use.',
                                      email_message='Email is already in Use.'):
        # Checks the incoming value against BOTH phone fields (work_phone /
        # mobile_phone) and BOTH email fields (work_email / private_email),
        # and against inactive employees too, so it can't be sidestepped by
        # writing to a different field than the one another employee used,
        # or by a record still pending approval.
        dup_messages = []
        Employee = env['hr.employee'].with_context(active_test=False)
        phone_clean = (phone or '').strip()
        email_clean = (email or '').strip()
        phone_domain = ['|', ('work_phone', '=', phone_clean), ('mobile_phone', '=', phone_clean)]
        email_domain = ['|', ('work_email', '=ilike', email_clean), ('private_email', '=ilike', email_clean)]
        if exclude_id:
            phone_domain = [('id', '!=', exclude_id)] + phone_domain
            email_domain = [('id', '!=', exclude_id)] + email_domain
        if phone_clean and Employee.search_count(phone_domain):
            dup_messages.append(phone_message)
        if email_clean and Employee.search_count(email_domain):
            dup_messages.append(email_message)
        return dup_messages

    @http.route('/kredily/directory/check_employee_duplicate', type='json', auth='user')
    def directory_check_employee_duplicate(self, phone='', email=''):
        dup_messages = self._employee_duplicate_messages(request.env, phone, email)
        if dup_messages:
            return {'duplicate': True, 'error': ' '.join(dup_messages)}
        return {'duplicate': False}

    def _bank_account_duplicate_error(self, env, ifsc_code, account_number, exclude_id=None):
        ifsc_clean = (ifsc_code or '').strip().upper()
        account_clean = (account_number or '').strip()
        if not ifsc_clean or not account_clean:
            return None
        domain = [
            ('active', '=', True),
            ('kredily_ifsc_code', '=', ifsc_clean),
            ('kredily_account_number', '=', account_clean),
        ]
        if exclude_id:
            domain.append(('id', '!=', exclude_id))
        if env['hr.employee'].sudo().search_count(domain):
            return 'This Account Number and IFSC Code combination is already assigned to another active employee.'
        return None

    @http.route('/kredily/directory/check_bank_duplicate', type='json', auth='user')
    def directory_check_bank_duplicate(self, ifsc_code='', account_number='', employee_id=None):
        exclude_id = int(employee_id) if employee_id else None
        error = self._bank_account_duplicate_error(request.env, ifsc_code, account_number, exclude_id=exclude_id)
        if error:
            return {'duplicate': True, 'error': error}
        return {'duplicate': False}

    @http.route('/kredily/directory/add_employee', type='json', auth='user')
    def directory_add_employee(self, name, email='', phone='', pre_onboarding=False,
                                dob=None, gender=None, department=None, designation=None,
                                reporting_manager=None, work_location=None,
                                billing_status=None, ctc=None, payment_mode=None,
                                account_holder_name=None, bank_name=None, city=None,
                                branch_name=None, ifsc_code=None, account_number=None):
        env = request.env

        dup_messages = self._employee_duplicate_messages(env, phone, email)
        if dup_messages:
            return {'success': False, 'error': ' '.join(dup_messages)}

        if dob:
            age_error = self._employee_age_error(dob)
            if age_error:
                return {'success': False, 'error': age_error}

        payment_mode_clean = (payment_mode or '').strip()
        ifsc_clean = (ifsc_code or '').strip().upper()
        account_number_clean = (account_number or '').strip()

        if ifsc_clean and not IFSC_RE.match(ifsc_clean):
            return {'success': False, 'error': 'Enter a valid 11-character IFSC Code (e.g. SBIN0001234).'}
        if account_number_clean and not ACCOUNT_NUMBER_RE.match(account_number_clean):
            return {'success': False, 'error': 'Account Number must contain only digits and be 9 to 18 digits long.'}
        if payment_mode_clean == 'Bank Transfer' and (not ifsc_clean or not account_number_clean):
            return {'success': False, 'error': 'IFSC Code and Account Number are required when Payment Mode is Bank Transfer.'}
        bank_dup_error = self._bank_account_duplicate_error(env, ifsc_clean, account_number_clean)
        if bank_dup_error:
            return {'success': False, 'error': bank_dup_error}

        vals = {
            'name': name,
            'work_email': email or False,
            'work_phone': phone or False,
        }

        if dob:
            vals['birthday'] = dob
        if gender:
            gender_map = {'male': 'male', 'female': 'female', 'other': 'other'}
            vals['gender'] = gender_map.get(gender, False)
        if department:
            try:
                vals['department_id'] = int(department)
            except (ValueError, TypeError):
                pass
        if designation:
            try:
                vals['job_id'] = int(designation)
            except (ValueError, TypeError):
                pass
        if reporting_manager:
            manager = env['hr.employee'].search([('name', '=ilike', reporting_manager)], limit=1)
            if manager:
                vals['parent_id'] = manager.id
        if work_location:
            try:
                vals['work_location_id'] = int(work_location)
            except (ValueError, TypeError):
                pass

        emp = env['hr.employee'].create(vals)
        if 'approval_state' in emp._fields and emp.approval_state == 'pending':
            emp.action_approve()

        bank_vals = {}
        if billing_status:
            bank_vals['kredily_billing_status'] = billing_status
        if payment_mode_clean:
            bank_vals['kredily_payment_mode'] = payment_mode_clean
        if account_holder_name:
            bank_vals['kredily_bank_account_holder_name'] = account_holder_name
        if bank_name:
            bank_vals['kredily_bank_name'] = bank_name
        if city:
            bank_vals['kredily_city'] = city
        if branch_name:
            bank_vals['kredily_branch_name'] = branch_name
        if ifsc_clean:
            bank_vals['kredily_ifsc_code'] = ifsc_clean
        if account_number_clean:
            bank_vals['kredily_account_number'] = account_number_clean
        if bank_vals:
            emp.write(bank_vals)

        if ctc:
            try:
                wage_val = float(ctc)
                calendar = emp.resource_calendar_id or env.company.resource_calendar_id
                env['hr.contract'].create({
                    'name': 'Contract - {}'.format(emp.name),
                    'employee_id': emp.id,
                    'wage': wage_val,
                    'state': 'open',
                    'date_start': datetime.date.today(),
                    'resource_calendar_id': calendar.id if calendar else False,
                })
            except (ValueError, TypeError):
                pass

        return {'success': True, 'id': emp.id}

    @http.route('/kredily/attendance/logs', type='json', auth='user')
    def attendance_logs(self, date=None, search='', department_ids=None, grade_ids=None, location_ids=None, manager_ids=None, statuses=None, sort_by=None, sort_dir='asc', page=1, per_page=10):
        env = request.env
        import math

        try:
            sel_date = datetime.date.fromisoformat(date) if date else datetime.date.today()
        except ValueError:
            sel_date = datetime.date.today()

        domain = []
        if search:
            domain += [('name', 'ilike', search)]
        if department_ids:
            domain += [('department_id', 'in', [int(i) for i in department_ids])]
        if grade_ids:
            domain += [('kredily_grade_id', 'in', [int(i) for i in grade_ids])]
        if location_ids:
            domain += [('work_location_id', 'in', [int(i) for i in location_ids])]
        if manager_ids:
            domain += [('parent_id', 'in', [int(i) for i in manager_ids])]

        all_employees = env['hr.employee'].search(domain, order='name asc')

        day_start = datetime.datetime.combine(sel_date, datetime.time.min)
        day_end = datetime.datetime.combine(sel_date, datetime.time.max)
        is_weekly_off = sel_date.weekday() == 6  # Sunday

        COLORS = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32', '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5']

        # Fetch every employee's attendance for the day in ONE query instead of
        # one query per employee (was the main cause of the slow date filter),
        # and only pull the fields this view actually needs.
        has_zk_device = 'zk_device_id' in env['hr.attendance']._fields
        att_fields = ['employee_id', 'check_in', 'check_out', 'worked_hours']
        if has_zk_device:
            att_fields.append('zk_device_id')

        attendance_data = env['hr.attendance'].search_read(
            [
                ('employee_id', 'in', all_employees.ids),
                ('check_in', '>=', day_start),
                ('check_in', '<=', day_end),
            ],
            att_fields,
            order='check_in asc',
        )
        attendance_by_emp = {}
        for att in attendance_data:
            attendance_by_emp.setdefault(att['employee_id'][0], []).append(att)

        def compute_row(emp):
            attendances = attendance_by_emp.get(emp.id, [])

            parts = emp.name.strip().split()
            initials = (parts[0][0] + (parts[-1][0] if len(parts) > 1 else '')).upper() if parts else 'U'

            shift_start = datetime.time(10, 0)
            standard_hours = 9.0
            late_arrived = 'No'
            late_duration = '--'
            outstanding_anomalies = 'No'
            overtime_duration = '--'
            break_duration = '--'
            breaks = 0
            clock_in_device = '--'
            clock_out_device = '--'
            late_minutes_raw = -1
            work_seconds_raw = -1
            overtime_seconds_raw = -1
            break_seconds_raw = -1
            in_time_raw = -1
            out_time_raw = -1

            def _fmt(seconds):
                h, r = divmod(int(seconds), 3600)
                m = r // 60
                return f'{h}h {m}m'

            def _device_name(attendance):
                device = attendance.get('zk_device_id') if has_zk_device else False
                return device[1] if device else 'Web'

            def _numeric_sort_key(code):
                # Numeric codes must sort as numbers (1, 2, 10), not text (1, 10, 2).
                try:
                    return (0, int(code))
                except (TypeError, ValueError):
                    return (1, (code or '').lower())

            if attendances:
                first_in = attendances[0]['check_in']
                last_out = attendances[-1]['check_out']
                in_time = first_in.strftime('%I:%M %p') if first_in else '--'
                in_time_raw = first_in.timestamp() if first_in else -1
                clock_in_device = _device_name(attendances[0])
                if first_in and first_in.time() > shift_start:
                    late_arrived = 'Yes'
                    late_minutes = (first_in.hour * 60 + first_in.minute) - (shift_start.hour * 60 + shift_start.minute)
                    late_duration = f'{late_minutes // 60}h {late_minutes % 60}m' if late_minutes >= 60 else f'{late_minutes}m'
                    late_minutes_raw = late_minutes
                breaks = max(0, len(attendances) - 1)
                if breaks:
                    break_seconds = sum(
                        max(0.0, (attendances[i + 1]['check_in'] - attendances[i]['check_out']).total_seconds())
                        for i in range(len(attendances) - 1) if attendances[i]['check_out']
                    )
                    break_duration = _fmt(break_seconds)
                    break_seconds_raw = break_seconds
                if last_out:
                    out_time = last_out.strftime('%I:%M %p')
                    out_time_raw = last_out.timestamp()
                    clock_out_device = _device_name(attendances[-1])
                    duration_hrs = sum(a['worked_hours'] for a in attendances)
                    h = int(duration_hrs)
                    m = int(round((duration_hrs - h) * 60))
                    work_duration = f'{h}h {m}m'
                    work_seconds_raw = duration_hrs * 3600
                    emp_status = 'P'
                    if duration_hrs > standard_hours:
                        overtime_seconds_raw = (duration_hrs - standard_hours) * 3600
                        overtime_duration = _fmt(overtime_seconds_raw)
                else:
                    out_time = '--'
                    work_duration = '--'
                    emp_status = 'AC'
                    outstanding_anomalies = 'Yes'
            elif is_weekly_off:
                in_time = out_time = work_duration = '--'
                emp_status = 'WO'
            else:
                in_time = out_time = work_duration = '--'
                emp_status = 'A'

            return {
                'id': emp.id,
                'emp_code': emp._payroll_id(),
                'name': emp.name,
                'avatar': initials,
                'avatar_color': COLORS[emp.id % len(COLORS)],
                'status': emp_status,
                'in_time': in_time,
                'out_time': out_time,
                'work_duration': work_duration,
                'department': emp.department_id.name if emp.department_id else '',
                'location': emp.work_location_id.name if getattr(emp, 'work_location_id', None) else '',
                'grade': emp.employee_type_id.name if getattr(emp, 'employee_type_id', None) else '',
                'outstanding_anomalies': outstanding_anomalies,
                'late_arrived': late_arrived,
                'late_duration': late_duration,
                'overtime_duration': overtime_duration,
                'break_duration': break_duration,
                'breaks': breaks,
                'manager': emp.parent_id.name if emp.parent_id else '--',
                'clock_in_device': clock_in_device,
                'clock_out_device': clock_out_device,
                '_sort': {
                    'id': _numeric_sort_key(emp.kredily_employee_code),
                    'name': emp.name.lower(),
                    'status': emp_status,
                    'in_time': in_time_raw,
                    'out_time': out_time_raw,
                    'work_duration': work_seconds_raw,
                    'location': (emp.work_location_id.name if getattr(emp, 'work_location_id', None) else '').lower(),
                    'department': (emp.department_id.name if emp.department_id else '').lower(),
                    'grade': (emp.employee_type_id.name if getattr(emp, 'employee_type_id', None) else '').lower(),
                    'outstanding_anomalies': outstanding_anomalies,
                    'late_arrived': late_arrived,
                    'late_duration': late_minutes_raw,
                    'overtime_duration': overtime_seconds_raw,
                    'break_duration': break_seconds_raw,
                    'breaks': breaks,
                    'manager': (emp.parent_id.name if emp.parent_id else '').lower(),
                    'clock_in_device': clock_in_device.lower(),
                    'clock_out_device': clock_out_device.lower(),
                },
            }

        all_rows = [compute_row(e) for e in all_employees]

        # Summary counts reflect every employee for the day, not just the
        # current page, so they stay stable while paging/sorting.
        summary = {
            'present': sum(1 for r in all_rows if r['status'] == 'P'),
            'absent': sum(1 for r in all_rows if r['status'] == 'A'),
            'leave': sum(1 for r in all_rows if r['status'] == 'L'),
            'anomaly': sum(1 for r in all_rows if r['outstanding_anomalies'] == 'Yes'),
        }

        rows = all_rows
        if statuses:
            rows = [r for r in rows if r['status'] in statuses]

        sort_key = sort_by if sort_by in (rows[0]['_sort'] if rows else {}) else 'name'
        rows.sort(key=lambda r: r['_sort'][sort_key], reverse=(sort_dir == 'desc'))
        for r in rows:
            r.pop('_sort', None)

        total = len(rows)
        offset = (max(1, int(page)) - 1) * int(per_page)
        page_rows = rows[offset:offset + int(per_page)]
        pages = max(1, math.ceil(total / int(per_page))) if per_page else 1

        return {
            'rows': page_rows,
            'total': total,
            'page': int(page),
            'pages': pages,
            'date': sel_date.isoformat(),
            'summary': summary,
        }

    @http.route('/kredily/attendance/manual/create', type='json', auth='user')
    def attendance_manual_create(self, employee_id, date, in_time, out_time=None):
        env = request.env

        emp = env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'error': 'Employee not found.'}

        try:
            day = datetime.date.fromisoformat(date)
        except (ValueError, TypeError):
            return {'error': 'Invalid date.'}

        try:
            in_h, in_m = (int(x) for x in in_time.split(':')[:2])
        except (ValueError, AttributeError, TypeError):
            return {'error': 'Invalid in-time.'}
        check_in = datetime.datetime.combine(day, datetime.time(in_h, in_m))

        check_out = None
        if out_time:
            try:
                out_h, out_m = (int(x) for x in out_time.split(':')[:2])
            except (ValueError, AttributeError, TypeError):
                return {'error': 'Invalid out-time.'}
            check_out = datetime.datetime.combine(day, datetime.time(out_h, out_m))
            if check_out <= check_in:
                return {'error': 'Out time must be after in time.'}

        vals = {'employee_id': emp.id, 'check_in': check_in}
        if check_out:
            vals['check_out'] = check_out
        try:
            record = env['hr.attendance'].create(vals)
        except Exception as e:
            return {'error': str(e)}

        return {'success': True, 'id': record.id}

    @http.route('/kredily/attendance/penalty/logs', type='json', auth='user')
    def attendance_penalty_logs(self, search=''):
        domain = [('penalty_type', '!=', 'none')]
        if search:
            domain.append(('employee_id.name', 'ilike', search))
        rows = request.env['kredily.attendance.anomaly'].search(domain, order='date desc, id desc', limit=2000)
        return {'rows': [r._to_penalty_row() for r in rows]}

    @http.route('/kredily/attendance/penalty/revert', type='json', auth='user')
    def attendance_penalty_revert(self, ids):
        if not request.env.user.has_group('hr.group_hr_manager'):
            return {'success': False, 'error': 'Only HR managers can revert penalties.'}
        rows = request.env['kredily.attendance.anomaly'].browse([int(i) for i in ids or []]).exists()
        rows.action_revert(request.env.user)
        return {'success': True, 'count': len(rows)}

    @http.route('/kredily/attendance/run_nightly', type='json', auth='user')
    def attendance_run_nightly(self):
        if not request.env.user.has_group('hr.group_hr_manager'):
            return {'success': False, 'error': 'Only HR managers can run attendance processing.'}
        request.env['kredily.attendance.anomaly'].cron_process_attendance()
        return {'success': True}

    @http.route('/kredily/attendance/compoff/logs', type='json', auth='user')
    def attendance_compoff_logs(self, page=1, per_page=10, days=60, month=None, search=''):
        return request.env['kredily.attendance.credit'].get_page('comp_off', month, search, page, per_page)

    @http.route('/kredily/attendance/overtime/logs', type='json', auth='user')
    def attendance_overtime_logs(self, page=1, per_page=10, days=60, month=None, search=''):
        return request.env['kredily.attendance.credit'].get_page('overtime', month, search, page, per_page)

    @http.route('/kredily/attendance/credit/decide', type='json', auth='user')
    def attendance_credit_decide(self, ids, status):
        """Approve/reject overtime or credit/revert comp-off for the selected log rows."""
        if not request.env.user.has_group('hr.group_hr_manager'):
            return {'success': False, 'error': 'Only HR managers can action overtime and comp-off.'}
        if status not in ('approved', 'rejected', 'credited', 'reverted'):
            return {'success': False, 'error': 'Invalid status.'}
        rows = request.env['kredily.attendance.credit'].browse([int(i) for i in ids or []]).exists()
        return {'success': True, 'count': rows.action_decide(status)}

    @http.route('/kredily/directory/attendance/daily_log', type='json', auth='user')
    def directory_attendance_daily_log(self, employee_id, date=None):
        env = request.env
        emp = env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}

        try:
            sel_date = datetime.date.fromisoformat(date) if date else datetime.date.today()
        except ValueError:
            sel_date = datetime.date.today()

        day_start = datetime.datetime.combine(sel_date, datetime.time.min)
        day_end = datetime.datetime.combine(sel_date, datetime.time.max)

        attendances = env['hr.attendance'].search([
            ('employee_id', '=', emp.id),
            ('check_in', '>=', day_start),
            ('check_in', '<=', day_end),
        ], order='check_in asc')

        events = []
        for att in attendances:
            events.append({'time': att.check_in, 'type': 'Clock In', 'ip_address': '-', 'location': '-'})
            if att.check_out:
                events.append({'time': att.check_out, 'type': 'Clock Out', 'ip_address': '-', 'location': '-'})

        rows = [{
            'sl_no': idx + 1,
            'time': ev['time'].strftime('%I:%M %p'),
            'type': ev['type'],
            'ip_address': ev['ip_address'],
            'location': ev['location'],
        } for idx, ev in enumerate(events)]

        sessions = []
        has_anomaly = False
        for att in attendances:
            start = att.check_in
            end = att.check_out or day_end
            sessions.append({
                'start_pct': self._att_time_to_pct(start.time()),
                'end_pct': self._att_time_to_pct(end.time()),
                'anomaly': not bool(att.check_out),
            })
            if not att.check_out:
                has_anomaly = True

        work_hours = sum(a.worked_hours for a in attendances)
        break_hours = 0.0
        for i in range(1, len(attendances)):
            prev_out = attendances[i - 1].check_out
            cur_in = attendances[i].check_in
            if prev_out and cur_in:
                break_hours += max(0, (cur_in - prev_out).total_seconds() / 3600.0)
        overtime_hours = max(0.0, work_hours - 8.0)

        def fmt_duration(hours):
            if not hours:
                return '-'
            h = int(hours)
            m = int(round((hours - h) * 60))
            return f'{h}h {m}m'

        return {
            'success': True,
            'date': sel_date.isoformat(),
            'rows': rows,
            'sessions': sessions,
            'has_anomaly': has_anomaly,
            'summary': {
                'work_duration': fmt_duration(work_hours),
                'break_duration': fmt_duration(break_hours),
                'overtime_duration': fmt_duration(overtime_hours),
            },
        }

    def _att_time_to_pct(self, t):
        minutes = t.hour * 60 + t.minute
        window_start = 9 * 60
        window_end = 21 * 60
        pct = (minutes - window_start) / (window_end - window_start) * 100
        return max(0, min(100, pct))

    @http.route('/kredily/directory/attendance/monthly_log', type='json', auth='user')
    def directory_attendance_monthly_log(self, employee_id, date_from=None, date_to=None, page=1, per_page=10):
        env = request.env
        import math

        emp = env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}

        today = datetime.date.today()
        try:
            d_to = datetime.date.fromisoformat(date_to) if date_to else today
        except ValueError:
            d_to = today
        try:
            d_from = datetime.date.fromisoformat(date_from) if date_from else d_to - datetime.timedelta(days=30)
        except ValueError:
            d_from = d_to - datetime.timedelta(days=30)

        all_dates = []
        d = d_to
        while d >= d_from:
            all_dates.append(d)
            d -= datetime.timedelta(days=1)

        def fmt_duration(hours):
            if not hours:
                return '-'
            h = int(hours)
            m = int(round((hours - h) * 60))
            return f'{h}h {m}m'

        total = len(all_dates)
        page = max(1, int(page))
        per_page = int(per_page) or 10
        offset = (page - 1) * per_page
        page_dates = all_dates[offset:offset + per_page]

        rows = []
        for dt in page_dates:
            day_start = datetime.datetime.combine(dt, datetime.time.min)
            day_end = datetime.datetime.combine(dt, datetime.time.max)
            attendances = env['hr.attendance'].search([
                ('employee_id', '=', emp.id),
                ('check_in', '>=', day_start),
                ('check_in', '<=', day_end),
            ], order='check_in asc')

            if not attendances:
                status = 'WO' if dt.weekday() == 6 else 'NA'
            elif any(not a.check_out for a in attendances):
                status = 'AN'
            else:
                status = 'P'

            in_time = out_time = '--'
            work_duration = overtime_duration = break_duration = '-'
            breaks_count = '-'
            if attendances:
                first_in = attendances[0].check_in
                last_out = attendances[-1].check_out
                in_time = first_in.strftime('%I:%M %p') if first_in else '--'
                out_time = last_out.strftime('%I:%M %p') if last_out else '--'
                work_hours = sum(a.worked_hours for a in attendances)
                break_hours = 0.0
                for i in range(1, len(attendances)):
                    prev_out = attendances[i - 1].check_out
                    cur_in = attendances[i].check_in
                    if prev_out and cur_in:
                        break_hours += max(0, (cur_in - prev_out).total_seconds() / 3600.0)
                overtime_hours = max(0.0, work_hours - 8.0)
                work_duration = fmt_duration(work_hours)
                overtime_duration = fmt_duration(overtime_hours)
                break_duration = fmt_duration(break_hours)
                breaks_count = str(max(0, len(attendances) - 1))

            rows.append({
                'date': dt.strftime('%d-%m-%Y'),
                'status': status,
                'in_time': in_time,
                'out_time': out_time,
                'work_duration': work_duration,
                'overtime_duration': overtime_duration,
                'break_duration': break_duration,
                'breaks': breaks_count,
            })

        pages = max(1, math.ceil(total / per_page))

        return {
            'success': True,
            'rows': rows,
            'total': total,
            'page': page,
            'pages': pages,
            'date_from': d_from.isoformat(),
            'date_to': d_to.isoformat(),
        }

    @http.route('/kredily/company/profile', type='json', auth='user')
    def kredily_company_profile(self):
        company = request.env.company
        return {
            'id': company.id,
            'name': company.name or '',
            'brand_name': company.kredily_brand_name or '',
            'email': company.email or '',
            'phone': company.phone or '',
            'website': company.website or '',
            'domain_name': company.kredily_domain_name or '',
            'industry_type': company.kredily_industry_type or '',
            'linkedin_url': company.kredily_linkedin_url or '',
            'facebook_url': company.kredily_facebook_url or '',
            'twitter_url': company.kredily_twitter_url or '',
            'logo_url': f'/web/image/res.company/{company.id}/logo',
            'email_verified': bool(company.kredily_email_verified),
            'phone_verified': bool(company.kredily_phone_verified),
            'can_edit': self._company_admin_error(request.env) is None,
            'completeness': self._company_completeness(request.env, company),
        }

    def _company_completeness(self, env, company):
        """Kredily's documented profile checklist: website, statutory details,
        company PAN, GST and at least one signed-off policy."""
        employees = env['hr.employee'].sudo().search([('company_id', '=', company.id), ('active', '=', True)])
        total = len(employees)
        signed_off = False
        if total:
            for policy in env['kredily.company.policy'].sudo().search([]):
                accepted = env['kredily.policy.acceptance'].sudo().search_count([
                    ('policy_id', '=', policy.id), ('employee_id', 'in', employees.ids)])
                if accepted >= total:
                    signed_off = True
                    break
        statutory_done = all([company.kredily_entity_type, company.kredily_cin,
                              company.kredily_date_of_incorporation, company.kredily_company_pan,
                              company.kredily_company_tan, company.kredily_gst])
        return {
            'website': bool(company.website),
            'statutory': bool(statutory_done),
            'company_pan': bool(company.kredily_company_pan),
            'gst': bool(company.kredily_gst),
            'signed_policy': signed_off,
        }

    @http.route('/kredily/company/profile/update', type='json', auth='user')
    def kredily_company_profile_update(self, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        company = request.env.company
        new_email = vals.get('email') or False
        new_phone = vals.get('phone') or False
        write_vals = {
            'name': vals.get('name') or company.name,
            'kredily_brand_name': vals.get('brand_name') or False,
            'email': new_email,
            'phone': new_phone,
            'website': vals.get('website') or False,
            'kredily_domain_name': vals.get('domain_name') or False,
            'kredily_industry_type': vals.get('industry_type') or False,
            'kredily_linkedin_url': vals.get('linkedin_url') or False,
            'kredily_facebook_url': vals.get('facebook_url') or False,
            'kredily_twitter_url': vals.get('twitter_url') or False,
        }
        # A changed email/contact must be verified again; otherwise keep the explicit flag.
        if new_email != (company.email or False):
            write_vals['kredily_email_verified'] = False
        elif 'email_verified' in vals:
            write_vals['kredily_email_verified'] = bool(vals.get('email_verified'))
        if new_phone != (company.phone or False):
            write_vals['kredily_phone_verified'] = False
        elif 'phone_verified' in vals:
            write_vals['kredily_phone_verified'] = bool(vals.get('phone_verified'))
        company.write(write_vals)
        return {'success': True}

    @http.route('/kredily/company/profile/logo', type='json', auth='user')
    def kredily_company_profile_logo_update(self, image_base64):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        company = request.env.company
        company.write({'logo': image_base64})
        return {'success': True}

    @http.route('/kredily/company/address/list', type='json', auth='user')
    def kredily_company_address_list(self):
        env = request.env
        company = env.company
        Address = env['kredily.company.address']
        if not Address.search_count([('company_id', '=', company.id)]):
            Address.create({
                'company_id': company.id, 'title': 'Registered Office', 'kind': 'registered', 'sequence': 1,
            })
            Address.create({
                'company_id': company.id, 'title': 'Corporate Office', 'kind': 'corporate', 'sequence': 2,
            })
        records = Address.search([('company_id', '=', company.id)])
        return {'rows': [r._to_dict() for r in records], 'company_name': company.name}

    @http.route('/kredily/company/address/add', type='json', auth='user')
    def kredily_company_address_add(self, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        rec = env['kredily.company.address'].create({
            'company_id': env.company.id,
            'title': vals.get('title') or 'Custom Address',
            'kind': 'custom',
            'sequence': 100,
            'address_line1': vals.get('address_line1') or False,
            'address_line2': vals.get('address_line2') or False,
            'city': vals.get('city') or False,
            'state': vals.get('state') or False,
            'country': vals.get('country') or False,
            'pincode': vals.get('pincode') or False,
        })
        return {'success': True, 'record': rec._to_dict()}

    @http.route('/kredily/company/address/update', type='json', auth='user')
    def kredily_company_address_update(self, record_id, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        rec = request.env['kredily.company.address'].browse(int(record_id))
        if not rec.exists():
            return {'success': False, 'error': 'Address not found'}
        write_vals = {
            'address_line1': vals.get('address_line1') or False,
            'address_line2': vals.get('address_line2') or False,
            'city': vals.get('city') or False,
            'state': vals.get('state') or False,
            'country': vals.get('country') or False,
            'pincode': vals.get('pincode') or False,
        }
        if rec.kind == 'custom' and vals.get('title'):
            write_vals['title'] = vals['title']
        rec.write(write_vals)
        return {'success': True, 'record': rec._to_dict()}

    @http.route('/kredily/company/address/delete', type='json', auth='user')
    def kredily_company_address_delete(self, record_id):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        rec = request.env['kredily.company.address'].browse(int(record_id))
        if rec.exists() and rec.kind == 'custom':
            rec.unlink()
        return {'success': True}

    @http.route('/kredily/company/announcement/list', type='json', auth='user')
    def kredily_company_announcement_list(self):
        env = request.env
        records = env['kredily.announcement'].search(
            [('company_id', '=', env.company.id), ('active', '=', True)])
        return {'rows': [r._to_dict() for r in records]}

    @http.route('/kredily/company/announcement/add', type='json', auth='user')
    def kredily_company_announcement_add(self, message):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        rec = env['kredily.announcement'].create({
            'company_id': env.company.id,
            'message': message,
            'posted_by': env.user.name,
        })
        return {'success': True, 'record': rec._to_dict()}

    @http.route('/kredily/company/announcement/edit', type='json', auth='user')
    def kredily_company_announcement_edit(self, record_id, message):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        rec = request.env['kredily.announcement'].browse(int(record_id))
        message = (message or '').strip()
        if rec.exists() and message:
            rec.message = message
        return {'success': True, 'record': rec._to_dict() if rec.exists() else {}}

    @http.route('/kredily/company/announcement/delete', type='json', auth='user')
    def kredily_company_announcement_delete(self, record_id):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        rec = request.env['kredily.announcement'].browse(int(record_id))
        if rec.exists():
            rec.active = False
        return {'success': True}

    @http.route('/kredily/company/ceo/list', type='json', auth='user')
    def kredily_company_ceo_list(self):
        env = request.env
        admins = env['hr.employee'].search([('kredily_is_ceo', '=', True)], order='name asc')
        return {'rows': [{
            'id': e.id,
            'name': e.name,
            'has_photo': bool(e.image_1920),
        } for e in admins]}

    @http.route('/kredily/company/ceo/add', type='json', auth='user')
    def kredily_company_ceo_add(self, employee_id):
        denied = self._company_admin_error(request.env, ceo_only=True)
        if denied:
            return denied
        env = request.env
        emp = env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        env['hr.employee'].search([('kredily_is_ceo', '=', True)]).write({'kredily_is_ceo': False})
        emp.kredily_is_ceo = True
        return {'success': True, 'record': {'id': emp.id, 'name': emp.name, 'has_photo': bool(emp.image_1920)}}

    @http.route('/kredily/company/ceo/remove', type='json', auth='user')
    def kredily_company_ceo_remove(self, employee_id):
        denied = self._company_admin_error(request.env, ceo_only=True)
        if denied:
            return denied
        emp = request.env['hr.employee'].browse(int(employee_id))
        if emp.exists():
            emp.kredily_is_ceo = False
        return {'success': True}

    @http.route('/kredily/company/admin/list', type='json', auth='user')
    def kredily_company_admin_list(self):
        env = request.env
        admins = env['hr.employee'].search([('kredily_is_admin', '=', True)], order='name asc')
        return {'rows': [{
            'id': e.id,
            'name': e.name,
            'has_photo': bool(e.image_1920),
        } for e in admins]}

    @http.route('/kredily/company/admin/add', type='json', auth='user')
    def kredily_company_admin_add(self, employee_id):
        denied = self._company_admin_error(request.env, ceo_only=True)
        if denied:
            return denied
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        emp.kredily_is_admin = True
        return {'success': True, 'record': {'id': emp.id, 'name': emp.name, 'has_photo': bool(emp.image_1920)}}

    @http.route('/kredily/company/admin/remove', type='json', auth='user')
    def kredily_company_admin_remove(self, employee_id):
        denied = self._company_admin_error(request.env, ceo_only=True)
        if denied:
            return denied
        emp = request.env['hr.employee'].browse(int(employee_id))
        if emp.exists():
            emp.kredily_is_admin = False
        return {'success': True}

    @http.route('/kredily/company/finance_admin/list', type='json', auth='user')
    def kredily_company_finance_admin_list(self):
        env = request.env
        admins = env['hr.employee'].search([('kredily_is_finance_admin', '=', True)], order='name asc')
        return {'rows': [{
            'id': e.id,
            'name': e.name,
            'has_photo': bool(e.image_1920),
        } for e in admins]}

    @http.route('/kredily/company/finance_admin/add', type='json', auth='user')
    def kredily_company_finance_admin_add(self, employee_id):
        denied = self._company_admin_error(request.env, ceo_only=True)
        if denied:
            return denied
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        emp.kredily_is_finance_admin = True
        return {'success': True, 'record': {'id': emp.id, 'name': emp.name, 'has_photo': bool(emp.image_1920)}}

    @http.route('/kredily/company/finance_admin/remove', type='json', auth='user')
    def kredily_company_finance_admin_remove(self, employee_id):
        denied = self._company_admin_error(request.env, ceo_only=True)
        if denied:
            return denied
        emp = request.env['hr.employee'].browse(int(employee_id))
        if emp.exists():
            emp.kredily_is_finance_admin = False
        return {'success': True}

    @http.route('/kredily/company/hr_executive/list', type='json', auth='user')
    def kredily_company_hr_executive_list(self):
        env = request.env
        admins = env['hr.employee'].search([('kredily_is_hr_executive', '=', True)], order='name asc')
        return {'rows': [{
            'id': e.id,
            'name': e.name,
            'has_photo': bool(e.image_1920),
        } for e in admins]}

    @http.route('/kredily/company/hr_executive/add', type='json', auth='user')
    def kredily_company_hr_executive_add(self, employee_id):
        denied = self._company_admin_error(request.env, ceo_only=True)
        if denied:
            return denied
        emp = request.env['hr.employee'].browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        emp.kredily_is_hr_executive = True
        return {'success': True, 'record': {'id': emp.id, 'name': emp.name, 'has_photo': bool(emp.image_1920)}}

    @http.route('/kredily/company/hr_executive/remove', type='json', auth='user')
    def kredily_company_hr_executive_remove(self, employee_id):
        denied = self._company_admin_error(request.env, ceo_only=True)
        if denied:
            return denied
        emp = request.env['hr.employee'].browse(int(employee_id))
        if emp.exists():
            emp.kredily_is_hr_executive = False
        return {'success': True}

    @http.route('/kredily/company/department/list', type='json', auth='user')
    def kredily_company_department_list(self):
        env = request.env(su=True)
        departments = env['hr.department'].search([], order='name asc')
        rows = []
        for dept in departments:
            sub_depts = env['kredily.sub.department'].search([('department_id', '=', dept.id)])
            employee_count = env['hr.employee'].search_count([('department_id', '=', dept.id)])
            rows.append({
                'id': dept.id,
                'name': dept.name or '',
                'sub_departments': [{'id': s.id, 'name': s.name} for s in sub_depts],
                'head': dept.manager_id.name if dept.manager_id else '',
                'head_id': dept.manager_id.id if dept.manager_id else False,
                'employee_count': employee_count,
            })
        employees = [{
            'id': e.id, 'name': e.name,
            'code': e._payroll_id(),
            'designation': e.job_id.name if e.job_id else '',
        } for e in env['hr.employee'].search([], order='name asc')]
        return {'rows': rows, 'employees': employees}

    @http.route('/kredily/company/department/add', type='json', auth='user')
    def kredily_company_department_add(self, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        dept = env['hr.department'].create({'name': vals.get('name') or 'New Department'})
        if vals.get('head_id'):
            dept.manager_id = int(vals['head_id'])
        for name in (vals.get('sub_departments') or []):
            if name.strip():
                env['kredily.sub.department'].create({'department_id': dept.id, 'name': name.strip()})
        return {'success': True, 'id': dept.id}

    @http.route('/kredily/company/sub_department/add', type='json', auth='user')
    def kredily_company_sub_department_add(self, department_id, name):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        dept = env['hr.department'].browse(int(department_id))
        name = (name or '').strip()
        if not dept.exists() or not name:
            return {'success': False, 'error': 'Invalid department or name'}
        Sub = env['kredily.sub.department']
        if not Sub.search_count([('department_id', '=', dept.id), ('name', '=ilike', name)]):
            Sub.create({'department_id': dept.id, 'name': name})
        return {'success': True}

    @http.route('/kredily/company/department/update', type='json', auth='user')
    def kredily_company_department_update(self, record_id, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        dept = env['hr.department'].browse(int(record_id))
        if not dept.exists():
            return {'success': False, 'error': 'Department not found'}
        dept.write({
            'name': vals.get('name') or dept.name,
            'manager_id': int(vals['head_id']) if vals.get('head_id') else False,
        })
        env['kredily.sub.department'].search([('department_id', '=', dept.id)]).unlink()
        for name in (vals.get('sub_departments') or []):
            if name.strip():
                env['kredily.sub.department'].create({'department_id': dept.id, 'name': name.strip()})
        return {'success': True}

    @http.route('/kredily/company/department/delete', type='json', auth='user')
    def kredily_company_department_delete(self, record_id):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        dept = request.env['hr.department'].browse(int(record_id))
        if dept.exists():
            try:
                dept.unlink()
            except Exception:
                return {'success': False, 'error': 'Cannot delete a department that has employees assigned.'}
        return {'success': True}

    @http.route('/kredily/company/custom_field/list', type='json', auth='user')
    def kredily_company_custom_field_list(self):
        env = request.env
        fields_records = env['kredily.employee.custom.field'].search([], order='sequence asc, id asc')
        rows = [{
            'id': f.id,
            'name': f.name or '',
            'field_type': f.field_type,
            'field_type_label': dict(f._fields['field_type'].selection).get(f.field_type, f.field_type),
            'is_required': f.is_required,
        } for f in fields_records]
        return {'rows': rows}

    @http.route('/kredily/company/custom_field/add', type='json', auth='user')
    def kredily_company_custom_field_add(self, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        field = env['kredily.employee.custom.field'].create({
            'name': vals.get('name') or 'New Field',
            'field_type': vals.get('field_type') or 'text',
            'is_required': bool(vals.get('is_required')),
        })
        return {'success': True, 'id': field.id}

    @http.route('/kredily/company/custom_field/update', type='json', auth='user')
    def kredily_company_custom_field_update(self, record_id, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        field = env['kredily.employee.custom.field'].browse(int(record_id))
        if not field.exists():
            return {'success': False, 'error': 'Custom field not found'}
        field.write({
            'name': vals.get('name') or field.name,
            'field_type': vals.get('field_type') or field.field_type,
            'is_required': bool(vals.get('is_required')),
        })
        return {'success': True}

    @http.route('/kredily/company/custom_field/delete', type='json', auth='user')
    def kredily_company_custom_field_delete(self, record_id):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        field = request.env['kredily.employee.custom.field'].browse(int(record_id))
        if field.exists():
            field.unlink()
        return {'success': True}

    @http.route('/kredily/company/designation/list', type='json', auth='user')
    def kredily_company_designation_list(self):
        env = request.env(su=True)
        jobs = env['hr.job'].search([], order='name asc')
        rows = [{
            'id': job.id,
            'name': job.name or '',
            'employee_count': env['hr.employee'].search_count([('job_id', '=', job.id)]),
        } for job in jobs]
        return {'rows': rows}

    @http.route('/kredily/company/designation/add', type='json', auth='user')
    def kredily_company_designation_add(self, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        job = env['hr.job'].create({'name': vals.get('name') or 'New Designation'})
        return {'success': True, 'id': job.id}

    @http.route('/kredily/company/designation/update', type='json', auth='user')
    def kredily_company_designation_update(self, record_id, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        job = request.env['hr.job'].browse(int(record_id))
        if not job.exists():
            return {'success': False, 'error': 'Designation not found'}
        job.write({'name': vals.get('name') or job.name})
        return {'success': True}

    @http.route('/kredily/company/designation/delete', type='json', auth='user')
    def kredily_company_designation_delete(self, record_id):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        job = request.env['hr.job'].browse(int(record_id))
        if job.exists():
            try:
                job.unlink()
            except Exception:
                return {'success': False, 'error': 'Cannot delete a designation that has employees assigned.'}
        return {'success': True}

    @http.route('/kredily/company/grade/list', type='json', auth='user')
    def kredily_company_grade_list(self):
        env = request.env
        grades = env['kredily.employee.grade'].search([], order='name asc')
        rows = [{
            'id': grade.id,
            'name': grade.name or '',
            'employee_count': env['hr.employee'].search_count([('kredily_grade_id', '=', grade.id)]),
        } for grade in grades]
        return {'rows': rows}

    @http.route('/kredily/company/grade/add', type='json', auth='user')
    def kredily_company_grade_add(self, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        grade = env['kredily.employee.grade'].create({'name': vals.get('name') or 'New Grade'})
        return {'success': True, 'id': grade.id}

    @http.route('/kredily/company/grade/update', type='json', auth='user')
    def kredily_company_grade_update(self, record_id, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        grade = request.env['kredily.employee.grade'].browse(int(record_id))
        if not grade.exists():
            return {'success': False, 'error': 'Grade not found'}
        grade.write({'name': vals.get('name') or grade.name})
        return {'success': True}

    @http.route('/kredily/company/grade/delete', type='json', auth='user')
    def kredily_company_grade_delete(self, record_id):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        grade = request.env['kredily.employee.grade'].browse(int(record_id))
        if grade.exists():
            try:
                grade.unlink()
            except Exception:
                return {'success': False, 'error': 'Cannot delete a grade that has employees assigned.'}
        return {'success': True}

    @http.route('/kredily/loans/data', type='json', auth='user')
    def kredily_loans_data(self):
        """Loans & Advances: products, loans and the employees that can borrow."""
        env = request.env
        can_manage = self._company_admin_error(env) is None
        Loan = env['kredily.loan'].sudo()
        Product = env['kredily.loan.product'].sudo()
        loans = Loan.search([], order='id desc')
        active = loans.filtered(lambda l: l.state == 'active')
        emps = env['hr.employee'].sudo().search([('active', '=', True)], order='name asc')
        return {
            'can_manage': can_manage,
            'summary': {
                'active': len(active),
                'outstanding': round(sum(active.mapped('outstanding')), 2),
                'closed': len(loans) - len(active),
            },
            'products': [{
                'id': p.id, 'name': p.name, 'max_amount': p.max_amount, 'annual_rate': p.annual_rate,
                'max_tenure_months': p.max_tenure_months, 'min_tenure_to_qualify': p.min_tenure_to_qualify,
            } for p in Product.search([('active', '=', True)], order='name')],
            'loans': [{
                'id': l.id, 'name': l.name, 'employee': l.employee_id.name, 'product': l.product_id.name or '',
                'principal': l.principal, 'annual_rate': l.annual_rate, 'tenure_months': l.tenure_months,
                'emi': l.emi, 'outstanding': l.outstanding, 'state': l.state,
                'start_month': l.start_month.strftime('%b %Y') if l.start_month else '',
                'recovered': len(l.line_ids.filtered(lambda x: x.state == 'recovered')),
                'lines': len(l.line_ids),
            } for l in loans],
            'employees': [{'id': e.id, 'name': e.name} for e in emps],
        }

    @http.route('/kredily/loans/product/save', type='json', auth='user')
    def kredily_loans_product_save(self, vals):
        env = request.env
        denied = self._company_admin_error(env)
        if denied:
            return denied
        name = (vals.get('name') or '').strip()
        if not name:
            return {'success': False, 'error': 'Give the product a name.'}
        env['kredily.loan.product'].sudo().create({
            'name': name,
            'max_amount': float(vals.get('max_amount') or 0),
            'annual_rate': float(vals.get('annual_rate') or 0),
            'max_tenure_months': int(vals.get('max_tenure_months') or 12),
            'min_tenure_to_qualify': int(vals.get('min_tenure_to_qualify') or 0),
        })
        return {'success': True}

    @http.route('/kredily/loans/create', type='json', auth='user')
    def kredily_loans_create(self, vals):
        env = request.env
        denied = self._company_admin_error(env)
        if denied:
            return denied
        try:
            emp_id = int(vals.get('employee_id'))
            principal = float(vals.get('principal') or 0)
            tenure = int(vals.get('tenure_months') or 0)
            rate = float(vals.get('annual_rate') or 0)
        except (TypeError, ValueError):
            return {'success': False, 'error': 'Check the amount, rate and tenure.'}
        start = vals.get('start_month')
        if not (emp_id and principal > 0 and tenure > 0 and start):
            return {'success': False, 'error': 'Employee, amount, tenure and first EMI month are required.'}
        product = env['kredily.loan.product'].sudo().browse(int(vals.get('product_id') or 0)).exists()
        if product and product.max_amount and principal > product.max_amount:
            return {'success': False, 'error': 'Amount is above the product maximum.'}
        if product and product.max_tenure_months and tenure > product.max_tenure_months:
            return {'success': False, 'error': 'Tenure is above the product maximum.'}
        loan = env['kredily.loan'].sudo().create({
            'employee_id': emp_id,
            'product_id': product.id if product else False,
            'principal': principal,
            'annual_rate': rate,
            'tenure_months': tenure,
            'start_month': start,
        })
        return {'success': True, 'name': loan.name, 'emi': loan.emi}

    @http.route('/kredily/assets/summary', type='json', auth='user')
    def kredily_assets_summary(self):
        env = request.env(su=True)
        Asset = env['kredily.asset']
        assets = Asset.search([])
        def count(st):
            return len(assets.filtered(lambda a: a.status == st))
        def value(st):
            return round(sum(assets.filtered(lambda a: a.status == st).mapped('book_value')), 2)
        cats = env['kredily.asset.category'].search([], order='name')
        fleet = sorted([{'name': c.name, 'count': len(assets.filtered(lambda a: a.category_id == c))} for c in cats],
                       key=lambda r: -r['count'])
        history = env['kredily.asset.history'].search([], limit=8)
        # Team dues: assets still assigned to employees who are no longer active (not yet recovered).
        dues = assets.filtered(lambda a: a.status == 'assigned' and a.employee_id and not a.employee_id.active)
        return {
            'total': len(assets), 'book_value': round(sum(assets.mapped('book_value')), 2),
            'team_dues': round(sum(dues.mapped('book_value')), 2), 'team_dues_count': len(dues),
            'me': {
                'name': env.user.name or '',
                'role': (env.user.employee_id.job_title if env.user.employee_id else '') or 'Manager',
            },
            'assigned': count('assigned'), 'available': count('available'),
            'in_repair': count('in_repair'), 'retired': count('retired'),
            'assigned_value': value('assigned'),
            'pending_requests': env['kredily.asset.request'].search_count([('state', '=', 'pending')]),
            'fleet': fleet,
            'activity': [{'asset': h.asset_id.name, 'action': h.action, 'who': h.employee_id.name or '—',
                          'date': h.date.strftime('%d %b %Y') if h.date else ''} for h in history],
        }

    @http.route('/kredily/company/esign/list', type='json', auth='user')
    def kredily_company_esign_list(self):
        """Per-policy acknowledgement summary for the eSign tab (admins only)."""
        env = request.env
        denied = self._company_admin_error(env)
        if denied:
            return {'rows': [], 'error': denied['error']}
        company = env.company
        employees = env['hr.employee'].sudo().search([('company_id', '=', company.id), ('active', '=', True)])
        total = len(employees)
        rows = []
        for policy in env['kredily.company.policy'].sudo().search([]):
            accepted = env['kredily.policy.acceptance'].sudo().search_count([
                ('policy_id', '=', policy.id), ('employee_id', 'in', employees.ids)])
            rows.append({
                'id': policy.id,
                'name': policy.name or '',
                'total': total,
                'accepted': accepted,
                'pending': max(total - accepted, 0),
            })
        return {'rows': rows}

    @http.route('/kredily/company/esign/detail', type='json', auth='user')
    def kredily_company_esign_detail(self, policy_id):
        """Who has acknowledged one policy, and who is still pending."""
        env = request.env
        denied = self._company_admin_error(env)
        if denied:
            return {'rows': [], 'error': denied['error']}
        policy = env['kredily.company.policy'].sudo().browse(int(policy_id)).exists()
        if not policy:
            return {'rows': [], 'error': 'Policy not found.'}
        company = env.company
        employees = env['hr.employee'].sudo().search([
            ('company_id', '=', company.id), ('active', '=', True)], order='name asc')
        acceptances = {a.employee_id.id: a for a in env['kredily.policy.acceptance'].sudo().search([
            ('policy_id', '=', policy.id), ('employee_id', 'in', employees.ids)])}
        rows = []
        for emp in employees:
            acc = acceptances.get(emp.id)
            rows.append({
                'employee_id': emp.id,
                'name': emp.name or '',
                'department': emp.department_id.name or '',
                'status': 'accepted' if acc else 'pending',
                'accepted_on': acc and fields.Datetime.context_timestamp(
                    request.env.user, acc.accepted_on).strftime('%d %b %Y, %H:%M') or '',
            })
        return {'policy': policy.name or '', 'rows': rows}

    @http.route('/kredily/company/policy/list', type='json', auth='user')
    def kredily_company_policy_list(self):
        env = request.env
        policies = env['kredily.company.policy'].search([], order='id desc')
        return {'rows': [{
            'id': p.id,
            'name': p.name or '',
            'description': p.description or '',
            'attachment_filename': p.attachment_filename or '',
            'has_attachment': bool(p.attachment),
            'effective_date_label': p.create_date.strftime('%d %m %Y') if p.create_date else '',
        } for p in policies]}

    @http.route('/kredily/company/policy/add', type='json', auth='user')
    def kredily_company_policy_add(self, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        create_vals = {
            'name': vals.get('name') or 'New Policy',
            'description': vals.get('description') or False,
        }
        if vals.get('attachment'):
            create_vals['attachment'] = vals['attachment']
            create_vals['attachment_filename'] = vals.get('attachment_filename') or False
        policy = env['kredily.company.policy'].create(create_vals)
        return {'success': True, 'record': {
            'id': policy.id,
            'name': policy.name or '',
            'description': policy.description or '',
            'attachment_filename': policy.attachment_filename or '',
            'has_attachment': bool(policy.attachment),
            'effective_date_label': policy.create_date.strftime('%d %m %Y') if policy.create_date else '',
        }}

    @http.route('/kredily/company/policy/update', type='json', auth='user')
    def kredily_company_policy_update(self, record_id, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        policy = request.env['kredily.company.policy'].browse(int(record_id))
        if not policy.exists():
            return {'success': False, 'error': 'Policy not found'}
        write_vals = {
            'name': vals.get('name') or policy.name,
            'description': vals.get('description') or False,
        }
        if vals.get('attachment'):
            write_vals['attachment'] = vals['attachment']
            write_vals['attachment_filename'] = vals.get('attachment_filename') or False
        policy.write(write_vals)
        return {'success': True, 'record': {
            'id': policy.id,
            'name': policy.name or '',
            'description': policy.description or '',
            'attachment_filename': policy.attachment_filename or '',
            'has_attachment': bool(policy.attachment),
            'effective_date_label': policy.create_date.strftime('%d %m %Y') if policy.create_date else '',
        }}

    @http.route('/kredily/company/policy/delete', type='json', auth='user')
    def kredily_company_policy_delete(self, record_id):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        policy = request.env['kredily.company.policy'].browse(int(record_id))
        if policy.exists():
            policy.unlink()
        return {'success': True}

    @http.route('/kredily/company/plan', type='json', auth='user')
    def kredily_company_plan(self):
        env = request.env
        company = env.company
        rec = env['kredily.company.plan'].get_for_company(company)
        seats_used = env['hr.employee'].sudo().search_count([
            ('company_id', '=', company.id), ('active', '=', True)])
        return {
            'plan': rec.plan,
            'seats_total': rec.seats_total,
            'seats_used': seats_used,
            'active_since': rec.active_since and rec.active_since.strftime('%Y-%m-%d') or '',
            'valid_till': rec.valid_till and rec.valid_till.strftime('%Y-%m-%d') or '',
            'can_edit': self._company_admin_error(env) is None,
        }

    @http.route('/kredily/company/plan/update', type='json', auth='user')
    def kredily_company_plan_update(self, vals):
        env = request.env
        denied = self._company_admin_error(env, ceo_only=True)
        if denied:
            return denied
        rec = env['kredily.company.plan'].get_for_company(env.company)
        write_vals = {}
        if vals.get('plan') in ('free', 'professional', 'enterprise'):
            write_vals['plan'] = vals['plan']
        if vals.get('seats_total') not in (None, ''):
            seats = int(vals['seats_total'])
            if seats < 1:
                return {'success': False, 'error': 'Seats purchased must be at least 1.'}
            write_vals['seats_total'] = seats
        if 'active_since' in vals:
            write_vals['active_since'] = vals.get('active_since') or False
        if 'valid_till' in vals:
            write_vals['valid_till'] = vals.get('valid_till') or False
        if write_vals:
            rec.sudo().write(write_vals)
        return {'success': True}

    @http.route('/kredily/company/statutory', type='json', auth='user')
    def kredily_company_statutory(self):
        company = request.env.company
        return {
            'entity_type': company.kredily_entity_type or '',
            'cin': company.kredily_cin or '',
            'date_of_incorporation': company.kredily_date_of_incorporation and company.kredily_date_of_incorporation.strftime('%Y-%m-%d') or '',
            'company_pan': company.kredily_company_pan or '',
            'pan_verified': company.kredily_pan_verified,
            'company_tan': company.kredily_company_tan or '',
            'tan_verified': company.kredily_tan_verified,
            'gst': company.kredily_gst or '',
            'gst_verified': company.kredily_gst_verified,
        }

    @http.route('/kredily/company/statutory/update', type='json', auth='user')
    def kredily_company_statutory_update(self, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        company = request.env.company
        company.write({
            'kredily_entity_type': vals.get('entity_type') or False,
            'kredily_cin': vals.get('cin') or False,
            'kredily_date_of_incorporation': vals.get('date_of_incorporation') or False,
            'kredily_company_pan': vals.get('company_pan') or False,
            'kredily_company_tan': vals.get('company_tan') or False,
            'kredily_gst': vals.get('gst') or False,
        })
        return {'success': True}

    @http.route('/kredily/company/person/counts', type='json', auth='user')
    def kredily_company_person_counts(self):
        env = request.env
        Person = env['kredily.company.person']
        domain_base = [('company_id', '=', env.company.id)]
        return {
            'director': Person.search_count(domain_base + [('role', '=', 'director')]),
            'auditor': Person.search_count(domain_base + [('role', '=', 'auditor')]),
            'company_secretary': Person.search_count(domain_base + [('role', '=', 'company_secretary')]),
        }

    @http.route('/kredily/company/person/list', type='json', auth='user')
    def kredily_company_person_list(self, role):
        env = request.env
        persons = env['kredily.company.person'].search([('company_id', '=', env.company.id), ('role', '=', role)], order='id desc')
        return {'rows': [{
            'id': p.id,
            'name': p.name or '',
            'email': p.email or '',
            'id_number': p.id_number or '',
            'phone': p.phone or '',
        } for p in persons]}

    @http.route('/kredily/company/person/add', type='json', auth='user')
    def kredily_company_person_add(self, role, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        person = env['kredily.company.person'].create({
            'company_id': env.company.id,
            'role': role,
            'name': vals.get('name') or 'New Entry',
            'email': vals.get('email') or False,
            'id_number': vals.get('id_number') or False,
            'phone': vals.get('phone') or False,
        })
        return {'success': True, 'record': {
            'id': person.id,
            'name': person.name or '',
            'email': person.email or '',
            'id_number': person.id_number or '',
            'phone': person.phone or '',
        }}

    @http.route('/kredily/company/person/update', type='json', auth='user')
    def kredily_company_person_update(self, record_id, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        person = request.env['kredily.company.person'].browse(int(record_id))
        if not person.exists():
            return {'success': False, 'error': 'Entry not found'}
        person.write({
            'name': vals.get('name') or person.name,
            'email': vals.get('email') or False,
            'id_number': vals.get('id_number') or False,
            'phone': vals.get('phone') or False,
        })
        return {'success': True, 'record': {
            'id': person.id,
            'name': person.name or '',
            'email': person.email or '',
            'id_number': person.id_number or '',
            'phone': person.phone or '',
        }}

    @http.route('/kredily/company/person/delete', type='json', auth='user')
    def kredily_company_person_delete(self, record_id):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        person = request.env['kredily.company.person'].browse(int(record_id))
        if person.exists():
            person.unlink()
        return {'success': True}

    def _mask_account_number(self, number):
        if not number or len(number) <= 5:
            return number or ''
        return number[:2] + '*' * (len(number) - 5) + number[-3:]

    @http.route('/kredily/company/bank/list', type='json', auth='user')
    def kredily_company_bank_list(self):
        env = request.env
        accounts = env['kredily.company.bank.account'].search([('company_id', '=', env.company.id)], order='id desc')
        type_map = dict(env['kredily.company.bank.account']._fields['account_type'].selection)
        return {'rows': [{
            'id': a.id,
            'account_title': a.account_title or '',
            'bank_name': a.bank_name or '',
            'account_number': a.account_number or '',
            'masked_account_number': self._mask_account_number(a.account_number),
            'branch_name': a.branch_name or '',
            'city': a.city or '',
            'ifsc_code': a.ifsc_code or '',
            'account_type': a.account_type or 'current',
            'account_type_label': type_map.get(a.account_type, ''),
            'corporate_id': a.corporate_id or '',
        } for a in accounts]}

    @http.route('/kredily/company/bank/add', type='json', auth='user')
    def kredily_company_bank_add(self, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        env = request.env
        account = env['kredily.company.bank.account'].create({
            'company_id': env.company.id,
            'account_title': vals.get('account_title') or False,
            'bank_name': vals.get('bank_name') or False,
            'account_number': vals.get('account_number') or False,
            'branch_name': vals.get('branch_name') or False,
            'city': vals.get('city') or False,
            'ifsc_code': vals.get('ifsc_code') or False,
            'account_type': vals.get('account_type') or 'current',
            'corporate_id': vals.get('corporate_id') or False,
        })
        type_map = dict(env['kredily.company.bank.account']._fields['account_type'].selection)
        return {'success': True, 'record': {
            'id': account.id,
            'account_title': account.account_title or '',
            'bank_name': account.bank_name or '',
            'account_number': account.account_number or '',
            'masked_account_number': self._mask_account_number(account.account_number),
            'branch_name': account.branch_name or '',
            'city': account.city or '',
            'ifsc_code': account.ifsc_code or '',
            'account_type': account.account_type or 'current',
            'account_type_label': type_map.get(account.account_type, ''),
            'corporate_id': account.corporate_id or '',
        }}

    @http.route('/kredily/company/bank/update', type='json', auth='user')
    def kredily_company_bank_update(self, record_id, vals):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        account = request.env['kredily.company.bank.account'].browse(int(record_id))
        if not account.exists():
            return {'success': False, 'error': 'Bank account not found'}
        account.write({
            'account_title': vals.get('account_title') or False,
            'bank_name': vals.get('bank_name') or False,
            'account_number': vals.get('account_number') or False,
            'branch_name': vals.get('branch_name') or False,
            'city': vals.get('city') or False,
            'ifsc_code': vals.get('ifsc_code') or False,
            'account_type': vals.get('account_type') or 'current',
            'corporate_id': vals.get('corporate_id') or False,
        })
        type_map = dict(account._fields['account_type'].selection)
        return {'success': True, 'record': {
            'id': account.id,
            'account_title': account.account_title or '',
            'bank_name': account.bank_name or '',
            'account_number': account.account_number or '',
            'masked_account_number': self._mask_account_number(account.account_number),
            'branch_name': account.branch_name or '',
            'city': account.city or '',
            'ifsc_code': account.ifsc_code or '',
            'account_type': account.account_type or 'current',
            'account_type_label': type_map.get(account.account_type, ''),
            'corporate_id': account.corporate_id or '',
        }}

    @http.route('/kredily/company/bank/delete', type='json', auth='user')
    def kredily_company_bank_delete(self, record_id):
        denied = self._company_admin_error(request.env)
        if denied:
            return denied
        account = request.env['kredily.company.bank.account'].browse(int(record_id))
        if account.exists():
            account.unlink()
        return {'success': True}

    @http.route('/kredily/directory/filters', type='json', auth='user')
    def directory_filters(self):
        env = request.env

        departments = [{'id': d.id, 'name': d.name} for d in env['hr.department'].search([])]
        locations = [{'id': l.id, 'name': l.name} for l in env['hr.work.location'].search([])]
        designations = [{'id': j.id, 'name': j.name} for j in env['hr.job'].search([])]
        grades = [{'id': g.id, 'name': g.name} for g in env['kredily.employee.grade'].search([])]

        # Managers are employees whose designation (job position) is "Manager"
        managers_records = env['hr.employee'].search([('job_id.name', '=', 'Manager')])
        managers = [{'id': m.id, 'name': m.name} for m in managers_records]

        return {
            'departments': departments,
            'locations': locations,
            'managers': managers,
            'designations': designations,
            'grades': grades,
        }

    @http.route('/kredily/directory/employees/search', type='json', auth='user')
    def directory_employees_search(self, query='', **kwargs):
        env = request.env
        domain = [('active', '=', True)]
        if query:
            domain.append(('name', 'ilike', query))
        employees = env['hr.employee'].search(domain, limit=20, order='name')
        return [{'id': e.id, 'name': e.name} for e in employees]

    # ── Attendance Rules ───────────────────────────────────────────
    ATTENDANCE_RULE_FIELDS = [
        'name', 'description', 'effective_date', 'in_time', 'out_time', 'auto_deduction', 'manual_deduction_date',
        'anomaly_tracking', 'in_time_enabled', 'in_time_grace', 'out_time_enabled', 'out_time_grace',
        'work_duration_enabled', 'full_day_hours', 'half_day_hours', 'max_break_duration_enabled',
        'max_break_duration', 'max_breaks_enabled', 'max_breaks_count', 'auto_clock_out_enabled', 'clock_device', 'overtime_enabled',
        'overtime_approval_enabled', 'overtime_basis', 'overtime_min_work_hours', 'overtime_before_shift_enabled',
        'overtime_after_shift_enabled', 'overtime_break_impact', 'overtime_round_up_from', 'overtime_ignore_up_till',
        'shift_24_hours_enabled', 'web_clock_enabled', 'live_gps_tracking_enabled', 'ip_restriction_enabled', 'allowed_ips', 'kredeye_enabled',
        'auto_clock_in_out_enabled', 'selfie_attendance_enabled', 'geo_fencing_enabled', 'geo_location_id',
        'attendance_radius', 'map_type', 'comp_off_enabled', 'comp_off_auto_approve_enabled',
        'simple_punches_enabled', 'penalty_rules_enabled',
        'pen_in_time_enabled', 'pen_in_time_hourly_enabled', 'pen_in_time_allowed', 'pen_in_time_interval', 'pen_in_time_penalty',
        'pen_in_time_deduction',
        'pen_out_time_enabled', 'pen_out_time_hourly_enabled', 'pen_out_time_allowed', 'pen_out_time_interval', 'pen_out_time_penalty',
        'pen_out_time_deduction',
        'pen_work_duration_enabled', 'pen_work_duration_hourly_enabled', 'pen_work_duration_half_day_based_enabled',
        'pen_work_duration_allowed', 'pen_work_duration_interval', 'pen_work_duration_penalty', 'pen_work_duration_deduction',
    ]

    @http.route('/kredily/attendance/rules/list', type='json', auth='user')
    def attendance_rules_list(self):
        rules = request.env['kredily.attendance.rule'].search([], order='id asc')
        return {'rules': [
            {'id': r.id, 'name': r.name, 'employee_count': r.employee_count, 'is_default': r.is_default}
            for r in rules
        ]}

    @http.route('/kredily/attendance/rules/assigned', type='json', auth='user')
    def attendance_rules_assigned(self, rule_id):
        emps = request.env['hr.employee'].search([('kredily_attendance_rule_id', '=', int(rule_id))], order='name asc')
        return {'employees': [{
            'id': e.id, 'name': e.name,
            'code': e._payroll_id(),
            'department': e.department_id.name if e.department_id else '',
            'designation': e.job_id.name if e.job_id else '',
            'initials': ''.join([w[0] for w in (e.name or '').split() if w])[:2].upper(),
        } for e in emps]}

    @http.route('/kredily/attendance/roster/list', type='json', auth='user')
    def attendance_roster_list(self):
        return {'rosters': [r._to_dict() for r in request.env['kredily.roster'].search([])]}

    @http.route('/kredily/attendance/roster/save', type='json', auth='user')
    def attendance_roster_save(self, roster_id=None, name='New Roster', effective_date='', shift_rows=None, employee_ids=None):
        Roster = request.env['kredily.roster']
        clean_rows = []
        for r in (shift_rows or []):
            clean_rows.append({
                'shiftName': str(r.get('shiftName') or '')[:80],
                'attendanceRule': str(r.get('attendanceRule') or ''),
                'workWeek': str(r.get('workWeek') or ''),
                'frequencyValue': int(r.get('frequencyValue') or 1),
                'frequencyUnit': r.get('frequencyUnit') if r.get('frequencyUnit') in ('Day', 'Week', 'Month') else 'Day',
            })
        vals = {
            'name': (name or 'New Roster').strip()[:120] or 'New Roster',
            'effective_date': effective_date or False,
            'shifts_json': json.dumps(clean_rows),
            'employee_ids': [(6, 0, [int(i) for i in (employee_ids or [])])],
        }
        rec = Roster.browse(int(roster_id)) if roster_id else Roster
        if rec and rec.exists():
            rec.write(vals)
        else:
            rec = Roster.create(vals)
        return {'success': True, 'roster': rec._to_dict()}

    @http.route('/kredily/attendance/roster/delete', type='json', auth='user')
    def attendance_roster_delete(self, roster_id):
        rec = request.env['kredily.roster'].browse(int(roster_id))
        if rec.exists():
            rec.unlink()
        return {'success': True}

    @http.route('/kredily/attendance/rules/get', type='json', auth='user')
    def attendance_rules_get(self, rule_id):
        rule = request.env['kredily.attendance.rule'].browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Rule not found'}
        return {'success': True, 'rule': rule._to_dict()}

    @http.route('/kredily/attendance/rules/create', type='json', auth='user')
    def attendance_rules_create(self, name='New Rule'):
        rule = request.env['kredily.attendance.rule'].sudo().create({'name': (name or '').strip() or 'New Rule'})
        return {'success': True, 'rule': rule._to_dict()}

    @http.route('/kredily/attendance/rules/update', type='json', auth='user')
    def attendance_rules_update(self, rule_id, vals):
        rule = request.env['kredily.attendance.rule'].sudo().browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Rule not found'}
        clean_vals = {k: v for k, v in (vals or {}).items() if k in self.ATTENDANCE_RULE_FIELDS}
        if 'effective_date' in clean_vals:
            clean_vals['effective_date'] = clean_vals['effective_date'] or False
        rule.write(clean_vals)
        return {'success': True, 'rule': rule._to_dict()}

    @http.route('/kredily/attendance/rules/duplicate', type='json', auth='user')
    def attendance_rules_duplicate(self, rule_id):
        rule = request.env['kredily.attendance.rule'].sudo().browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Rule not found'}
        copy = rule.copy({'name': '%s (Copy)' % (rule.name or 'Rule'), 'is_default': False, 'employee_ids': []})
        return {'success': True, 'rule': copy._to_dict()}

    @http.route('/kredily/attendance/rules/delete', type='json', auth='user')
    def attendance_rules_delete(self, rule_id):
        rule = request.env['kredily.attendance.rule'].sudo().browse(int(rule_id))
        if rule.exists():
            rule.unlink()
        return {'success': True}

    @http.route('/kredily/attendance/rules/set_default', type='json', auth='user')
    def attendance_rules_set_default(self, rule_id):
        Rule = request.env['kredily.attendance.rule'].sudo()
        rule = Rule.browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Rule not found'}
        Rule.search([('is_default', '=', True)]).write({'is_default': False})
        rule.write({'is_default': True})
        return {'success': True}

    @http.route('/kredily/attendance/rules/assign', type='json', auth='user')
    def attendance_rules_assign(self, employee_ids, rule_id, effective_date=None):
        rule = request.env['kredily.attendance.rule'].sudo().browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Rule not found'}
        employees = request.env['hr.employee'].sudo().browse([int(i) for i in employee_ids])
        vals = {'kredily_attendance_rule_id': rule.id}
        if effective_date:
            vals['kredily_attendance_rule_effective_date'] = effective_date
        employees.write(vals)
        return {'success': True, 'count': len(employees), 'rule_name': rule.name}

    @http.route('/kredily/attendance/rules/unassign', type='json', auth='user')
    def attendance_rules_unassign(self, employee_id):
        emp = request.env['hr.employee'].sudo().browse(int(employee_id))
        if not emp.exists():
            return {'success': False, 'error': 'Employee not found'}
        emp.write({'kredily_attendance_rule_id': False})
        return {'success': True}

    @http.route('/kredily/attendance/geo/list', type='json', auth='user')
    def attendance_geo_list(self):
        locations = request.env['kredily.attendance.geo.location'].search([], order='id asc')
        return {'locations': [{'id': l.id, 'name': l.name, 'latitude': l.latitude, 'longitude': l.longitude} for l in locations]}

    @http.route('/kredily/attendance/geo/create', type='json', auth='user')
    def attendance_geo_create(self, name, latitude=0.0, longitude=0.0):
        name = (name or '').strip()
        if not name:
            return {'success': False, 'error': 'Location name is required'}
        try:
            latitude, longitude = float(latitude or 0.0), float(longitude or 0.0)
        except (TypeError, ValueError):
            return {'success': False, 'error': 'Latitude and longitude must be numbers'}
        if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
            return {'success': False, 'error': 'Latitude must be -90..90 and longitude -180..180'}
        loc = request.env['kredily.attendance.geo.location'].sudo().create({
            'name': name, 'latitude': latitude, 'longitude': longitude,
        })
        return {'success': True, 'location': {'id': loc.id, 'name': loc.name, 'latitude': loc.latitude, 'longitude': loc.longitude}}

    # ── Leave Rule Types ───────────────────────────────────────────
    LEAVE_RULE_TYPE_FIELDS = [
        'name', 'description', 'short_name', 'leaves_allowed', 'weekends_count_as_leave',
        'holidays_between_leave', 'accrual_basis', 'present_day_basis', 'accrual_frequency',
        'accrual_period', 'allowed_under_probation', 'allowed_under_notice', 'leave_encash_enabled',
        'max_leaves_encashable', 'carry_forward_enabled', 'max_leaves_carry_forward', 'all_remaining_leaves',
        'max_leaves_allowed_in_month', 'continuous_leaves_allowed', 'negative_leaves_allowed',
        'negative_leaves_count', 'future_dated_leaves_allowed', 'future_dated_leaves_allowed_after',
        'backdated_leaves_allowed', 'backdated_leaves_allowed_up_to', 'apply_leaves_for_next_year_till',
    ]

    @http.route('/kredily/leave/rules/list', type='json', auth='user')
    def leave_rule_types_list(self):
        rules = request.env['kredily.leave.rule.type'].search([], order='id asc')
        return {'rules': [r._to_dict() for r in rules]}

    @http.route('/kredily/leave/rules/create', type='json', auth='user')
    def leave_rule_types_create(self):
        count = request.env['kredily.leave.rule.type'].sudo().search_count([])
        name = f'Leave Type {count + 1}'
        rule = request.env['kredily.leave.rule.type'].sudo().create({'name': name})
        return {'success': True, 'rule': rule._to_dict()}

    @http.route('/kredily/leave/rules/update', type='json', auth='user')
    def leave_rule_types_update(self, rule_id, vals):
        rule = request.env['kredily.leave.rule.type'].sudo().browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Rule not found'}
        clean_vals = {k: v for k, v in (vals or {}).items() if k in self.LEAVE_RULE_TYPE_FIELDS}
        rule.write(clean_vals)
        return {'success': True, 'rule': rule._to_dict()}

    @http.route('/kredily/leave/rules/delete', type='json', auth='user')
    def leave_rule_types_delete(self, rule_id):
        rule = request.env['kredily.leave.rule.type'].sudo().browse(int(rule_id))
        if rule.exists():
            rule.unlink()
        return {'success': True}

    @http.route('/kredily/leave/rules/assign', type='json', auth='user')
    def leave_rule_types_assign(self, rule_id, employee_ids, effective_date=None):
        rule = request.env['kredily.leave.rule.type'].sudo().browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Rule not found'}
        vals = {'assigned_employee_ids': [(6, 0, [int(i) for i in employee_ids])]}
        if effective_date:
            vals['effective_date'] = effective_date
        rule.write(vals)
        return {'success': True, 'rule': rule._to_dict()}

    @http.route('/kredily/leave/rules/employee_counts', type='json', auth='user')
    def leave_rule_types_employee_counts(self, employee_ids):
        ids = [int(i) for i in employee_ids]
        result = {str(i): 0 for i in ids}
        rules = request.env['kredily.leave.rule.type'].search([('assigned_employee_ids', 'in', ids)])
        id_set = set(ids)
        for rule in rules:
            for emp_id in rule.assigned_employee_ids.ids:
                if emp_id in id_set:
                    result[str(emp_id)] = result.get(str(emp_id), 0) + 1
        return result

    @http.route('/kredily/leave/rules/employee_rule_names', type='json', auth='user')
    def leave_rule_types_employee_rule_names(self, employee_ids):
        ids = [int(i) for i in employee_ids]
        result = {str(i): [] for i in ids}
        rules = request.env['kredily.leave.rule.type'].search([('assigned_employee_ids', 'in', ids)], order='name asc')
        id_set = set(ids)
        for rule in rules:
            for emp_id in rule.assigned_employee_ids.ids:
                if emp_id in id_set:
                    result[str(emp_id)].append({'rule_id': rule.id, 'name': rule.name})
        return result

    @http.route('/kredily/leave/rules/bulk_add_employees', type='json', auth='user')
    def leave_rule_types_bulk_add_employees(self, rule_id, employee_ids, effective_date=None):
        rule = request.env['kredily.leave.rule.type'].sudo().browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Rule not found'}
        vals = {'assigned_employee_ids': [(4, int(eid)) for eid in employee_ids]}
        if effective_date:
            vals['effective_date'] = effective_date
        rule.write(vals)
        return {'success': True}

    @http.route('/kredily/leave/rules/remove_employee_rule', type='json', auth='user')
    def leave_rule_types_remove_employee_rule(self, rule_id, employee_id):
        rule = request.env['kredily.leave.rule.type'].sudo().browse(int(rule_id))
        if rule.exists():
            rule.write({'assigned_employee_ids': [(3, int(employee_id))]})
        return {'success': True}

    @http.route('/kredily/leave/rules/bulk_delete_employee_rules', type='json', auth='user')
    def leave_rule_types_bulk_delete_employee_rules(self, employee_ids):
        ids = [int(i) for i in employee_ids]
        rules = request.env['kredily.leave.rule.type'].sudo().search([('assigned_employee_ids', 'in', ids)])
        for rule in rules:
            to_remove = [eid for eid in rule.assigned_employee_ids.ids if eid in ids]
            if to_remove:
                rule.write({'assigned_employee_ids': [(3, eid) for eid in to_remove]})
        return {'success': True}

    # ── Effective Date Log ───────────────────────────────────────
    # Consolidated, auto-synced (via ir.cron every 15 min) log of every
    # effective date in the system: salary revisions, designation changes,
    # employee lifecycle events. See models/kredily_effective_date_log.py.

    @http.route('/kredily/effective_dates/list', type='json', auth='user')
    def effective_dates_list(self, page=1, per_page=50, category=None, search=''):
        return request.env['kredily.effective.date.log'].sudo().get_list(
            page=page, per_page=per_page, category=category, search=search)

    @http.route('/kredily/effective_dates/sync', type='json', auth='user')
    def effective_dates_sync(self):
        request.env['kredily.effective.date.log'].sudo().cron_sync_effective_dates()
        return {'success': True}



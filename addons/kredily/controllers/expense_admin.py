import calendar
import datetime
import logging

from odoo import fields, http
from odoo.http import request

_logger = logging.getLogger(__name__)

SETTING_KEYS = {
    'ocr': ('kredily.expense.ocr', 'bool'),
    'restrict_manager': ('kredily.expense.restrict_manager', 'bool'),
    'skip_approval': ('kredily.expense.skip_approval', 'bool'),
    'multilevel': ('kredily.expense.multilevel', 'bool'),
    'threshold': ('kredily.expense.threshold', 'float'),
    'auto_finalize': ('kredily.expense.auto_finalize', 'bool'),
    'auto_escalation': ('kredily.expense.auto_escalation', 'bool'),
    'escalation_days': ('kredily.expense.escalation_days', 'int'),
    'mandatory_reject_comment': ('kredily.expense.mandatory_reject_comment', 'bool'),
}

DEFAULT_CATEGORIES = [
    ('⛽', 'Petrol Expenses'), ('\U0001F9FE', 'maintaince expenses'),
    ('\U0001F4F1', 'mobile recharge expenses'), ('\U0001F37D️', 'food expenses'),
    ('\U0001F9FE', 'Other Expenses'), ('\U0001F9FE', 'Advance for future expenses'),
    ('\U0001F9FE', 'Staff Uniform'), ('\U0001F9FE', 'stationary expenses'),
    ('\U0001F9FE', 'vehicle expenses'), ('✈️', 'travel expenses'),
    ('\U0001F4CE', 'office expenses'), ('\U0001F9FE', 'Salary Advance'),
]


def _is_admin():
    user = request.env.user
    return user.has_group('hr.group_hr_manager') or user.has_group('base.group_system')


def _month_bounds(year, month):
    first = datetime.date(year, month, 1)
    last = datetime.date(year, month, calendar.monthrange(year, month)[1])
    return first, last


def _add_months(d, n):
    m = d.month - 1 + n
    y = d.year + m // 12
    return datetime.date(y, m % 12 + 1, 1)


class KredilyExpenseAdminController(http.Controller):

    # ── helpers ────────────────────────────────────────────
    def _guard(self):
        if not _is_admin():
            return {'error': 'You do not have permission to manage expenses.'}
        return None

    def _claims(self):
        return request.env['kredily.expense.claim'].sudo()

    def _settings(self):
        icp = request.env['ir.config_parameter'].sudo()
        out = {}
        for key, (param, kind) in SETTING_KEYS.items():
            raw = icp.get_param(param, '')
            if kind == 'bool':
                out[key] = raw == '1'
            elif kind == 'float':
                out[key] = float(raw) if raw else None
            else:
                out[key] = int(raw) if raw else None
        out['currency'] = request.env.company.currency_id.name or 'INR'
        return out

    def _seed_categories(self):
        Cat = request.env['kredily.expense.category'].sudo()
        if Cat.search_count([]) == 0:
            for i, (icon, name) in enumerate(DEFAULT_CATEGORIES):
                Cat.create({'name': name, 'icon': icon, 'sequence': i})

    def _claim_row(self, c):
        emp = c.employee_id
        return {
            'id': c.id,
            'claim_number': c.claim_number or '',
            'emp_id': emp.id,
            'emp_code': emp._payroll_id() if hasattr(emp, '_payroll_id') else str(emp.id),
            'emp_name': emp.name or '',
            'dept': emp.department_id.name or '',
            'category': c.category_id.name or dict(c._fields['category'].selection).get(c.category, ''),
            'category_id': c.category_id.id,
            'sub_category': c.sub_category or '',
            'merchant': c.merchant or '',
            'notes': c.notes or '',
            'expense_date': c.claim_date.isoformat() if c.claim_date else '',
            'applied_date': (c.applied_date or (c.create_date and c.create_date.date())).isoformat() if (c.applied_date or c.create_date) else '',
            'approved_date': c.approved_date.isoformat() if c.approved_date else '',
            'reimbursed_date': c.reimbursed_date.isoformat() if c.reimbursed_date else '',
            'amount': c.amount,
            'has_receipt': bool(c.receipt) or c.receipt_on_file,
            'status': c.status,
            'stage': c.approval_stage if c.status == 'pending' else '',
            'escalated': bool(c.escalated_date) and c.status == 'pending',
            'payout_mode': c.payout_mode or 'payroll',
            'comment': c.action_comment or '',
        }

    # ── Hub ────────────────────────────────────────────────
    @http.route('/kredily/expense/admin/hub', type='json', auth='user')
    def admin_hub(self, year=None, month=None):
        err = self._guard()
        if err:
            return err
        today = fields.Date.context_today(request.env['kredily.expense.claim'])
        year, month = int(year or today.year), int(month or today.month)
        first, last = _month_bounds(year, month)
        Claim = self._claims()
        cycle = Claim.search([('applied_date', '>=', first), ('applied_date', '<=', last)])
        open_ = cycle.filtered(lambda c: c.status in ('pending', 'on_hold'))
        approved = cycle.filtered(lambda c: c.status == 'approved')
        reimb_mtd = cycle.filtered(lambda c: c.status == 'reimbursed')
        durations = [(c.approved_date - c.applied_date).days for c in cycle
                     if c.approved_date and c.applied_date and c.status in ('approved', 'reimbursed')]
        recent = cycle.sorted(key=lambda c: (c.applied_date or c.claim_date, c.id), reverse=True)[:5]
        counts = {s: len(cycle.filtered(lambda c, s=s: c.status == s)) for s in ('pending', 'on_hold', 'approved', 'reimbursed')}
        return {
            'open_count': len(open_), 'open_value': sum(open_.mapped('amount')),
            'approved_count': len(approved), 'approved_value': sum(approved.mapped('amount')),
            'reimbursed_value': sum(reimb_mtd.mapped('amount')), 'reimbursed_count': len(reimb_mtd),
            'avg_approval_days': (sum(durations) / len(durations)) if durations else None,
            'pipeline': counts,
            'recent': [self._claim_row(c) for c in recent],
            'cycle': {
                'filed': len(cycle), 'total': sum(cycle.mapped('amount')),
                'avg': (sum(cycle.mapped('amount')) / len(cycle)) if cycle else 0,
                'receipt_pct': round(100.0 * len(cycle.filtered(lambda c: c.receipt or c.receipt_on_file)) / len(cycle)) if cycle else 0,
            },
        }

    # ── All claims ─────────────────────────────────────────
    @http.route('/kredily/expense/admin/claims', type='json', auth='user')
    def admin_claims(self, search='', status='', category_id=None, department_id=None, receipt='',
                     date_from=None, date_to=None, limit=500, year=None, month=None):
        err = self._guard()
        if err:
            return err
        domain = []
        if year and month:
            first, last = _month_bounds(int(year), int(month))
            domain += [('applied_date', '>=', first), ('applied_date', '<=', last)]
        if search:
            domain += ['|', '|', '|', ('employee_id.name', 'ilike', search), ('claim_number', 'ilike', search),
                       ('merchant', 'ilike', search), ('category_id.name', 'ilike', search)]
        if status:
            domain.append(('status', '=', status))
        if category_id:
            domain.append(('category_id', '=', int(category_id)))
        if department_id:
            domain.append(('employee_id.department_id', '=', int(department_id)))
        if date_from:
            domain.append(('claim_date', '>=', date_from))
        if date_to:
            domain.append(('claim_date', '<=', date_to))
        claims = self._claims().search(domain, limit=int(limit or 500))
        if receipt == 'yes':
            claims = claims.filtered(lambda c: c.receipt)
        elif receipt == 'no':
            claims = claims.filtered(lambda c: not c.receipt)
        total = self._claims().search_count(domain)
        return {'rows': [self._claim_row(c) for c in claims], 'total': total}

    @http.route('/kredily/expense/admin/claim/action', type='json', auth='user')
    def admin_claim_action(self, ids, action, comment=''):
        err = self._guard()
        if err:
            return err
        settings = self._settings()
        status_map = {'approve': 'approved', 'reject': 'rejected', 'hold': 'on_hold', 'reopen': 'pending'}
        if action not in status_map:
            return {'error': 'Unknown action'}
        if action == 'reject' and settings['mandatory_reject_comment'] and not (comment or '').strip():
            return {'error': 'A rejection comment is required.'}
        claims = self._claims().browse([int(i) for i in ids]).exists()
        user = request.env.user
        if action == 'approve' and settings['restrict_manager'] and not user.has_group('base.group_system'):
            mine = claims.filtered(lambda c: c.employee_id.parent_id.user_id == user)
            if mine:
                return {'error': "Managers can't approve their own reports' claims (Restrict Manager Approval is on)."}
        errors, done = [], 0
        for c in claims:
            if c.status == 'reimbursed':
                continue
            if action == 'approve':
                msg = c._approve_step(user)
                if msg:
                    errors.append(msg)
                    continue
                if comment:
                    c.action_comment = comment
            else:
                c.write({'status': status_map[action], 'action_comment': comment or False,
                         'approved_date': False, 'approval_stage': 'manager', 'escalated_date': False})
            done += 1
        if errors and not done:
            return {'error': errors[0] if len(errors) == 1 else '%s (and %d more)' % (errors[0], len(errors) - 1)}
        res = {'success': True, 'count': done}
        if errors:
            res['warning'] = '%d claim(s) skipped: %s' % (len(errors), errors[0])
        return res

    @http.route('/kredily/expense/admin/claim/create', type='json', auth='user')
    def admin_claim_create(self, vals):
        err = self._guard()
        if err:
            return err
        emp = request.env['hr.employee'].sudo().browse(int(vals.get('employee_id') or 0)).exists()
        if not emp:
            return {'error': 'Please select an employee.'}
        try:
            amount = float(vals.get('amount') or 0)
        except (TypeError, ValueError):
            amount = 0
        if amount <= 0:
            return {'error': 'Please enter a valid amount.'}
        cat = request.env['kredily.expense.category'].sudo().browse(int(vals.get('category_id') or 0)).exists()
        rec = self._claims().create({
            'employee_id': emp.id,
            'category_id': cat.id or False,
            'sub_category': vals.get('sub_category') or False,
            'merchant': vals.get('merchant') or False,
            'amount': amount,
            'claim_date': vals.get('claim_date') or fields.Date.context_today(request.env['kredily.expense.claim']),
            'notes': vals.get('notes') or False,
            'payout_mode': vals.get('payout_mode') or 'payroll',
            'status': 'approved',
            'approved_date': fields.Date.context_today(request.env['kredily.expense.claim']),
            'approved_by': request.env.user.id,
            'approval_stage': 'admin',
            'receipt': vals.get('receipt') or False,
            'receipt_filename': vals.get('receipt_filename') or False,
        })
        return {'success': True, 'id': rec.id}

    @http.route('/kredily/expense/admin/claims/import', type='json', auth='user')
    def admin_claims_import(self, rows):
        """rows: [{employee, category, date, amount, merchant, notes}] from a CSV."""
        err = self._guard()
        if err:
            return err
        Emp = request.env['hr.employee'].sudo()
        Cat = request.env['kredily.expense.category'].sudo()
        cats = {c.name.strip().lower(): c for c in Cat.search([])}
        created, errors = 0, []
        vals_list = []
        for i, r in enumerate(rows or [], start=1):
            key = (r.get('employee') or '').strip()
            emp = Emp.search(['|', ('name', '=ilike', key), ('kredily_employee_code', '=', key)], limit=1) if key else Emp
            if not key or not emp:
                errors.append('Row %d: employee "%s" not found' % (i, key))
                continue
            try:
                amount = float(str(r.get('amount') or '0').replace(',', ''))
            except ValueError:
                amount = 0
            if amount <= 0:
                errors.append('Row %d: invalid amount' % i)
                continue
            try:
                d = fields.Date.to_date((r.get('date') or '').strip()) or fields.Date.today()
            except Exception:
                errors.append('Row %d: invalid date (use YYYY-MM-DD)' % i)
                continue
            cat = cats.get((r.get('category') or '').strip().lower())
            vals_list.append({
                'employee_id': emp.id, 'category_id': cat.id if cat else False, 'amount': amount, 'claim_date': d,
                'merchant': r.get('merchant') or False, 'notes': r.get('notes') or False, 'status': 'pending',
            })
        if vals_list:
            self._claims().create(vals_list)
            created = len(vals_list)
        return {'success': True, 'created': created, 'errors': errors[:20]}

    # ── Reimbursement ──────────────────────────────────────
    @http.route('/kredily/expense/admin/reimbursement', type='json', auth='user')
    def admin_reimbursement(self, year=None, month=None):
        err = self._guard()
        if err:
            return err
        today = fields.Date.context_today(request.env['kredily.expense.claim'])
        year, month = int(year or today.year), int(month or today.month)
        first, last = _month_bounds(year, month)
        Claim = self._claims()
        approved = Claim.search([('status', '=', 'approved')])
        in_cycle = Claim.search([('applied_date', '>=', first), ('applied_date', '<=', last)])
        queue_pending = in_cycle.filtered(lambda c: c.status == 'approved')
        paid = in_cycle.filtered(lambda c: c.status == 'reimbursed')
        queue = queue_pending | paid
        pay_run = datetime.date(year, month, calendar.monthrange(year, month)[1])
        return {
            'ready_count': len(approved), 'ready_value': sum(approved.mapped('amount')),
            'paid_value': sum(paid.mapped('amount')), 'paid_count': len(paid),
            'awaiting_value': sum(queue_pending.mapped('amount')),
            'next_pay_run': pay_run.isoformat(), 'days_away': (pay_run - today).days,
            'rows': [self._claim_row(c) for c in queue.sorted(key=lambda c: (c.status != 'approved', -c.id))],
        }

    @http.route('/kredily/expense/admin/reimburse', type='json', auth='user')
    def admin_reimburse(self, ids=None, mode='payroll'):
        """Mark approved claims paid. ids=None → every approved claim."""
        err = self._guard()
        if err:
            return err
        if (mode or 'payroll') not in ('payroll', 'bank_transfer', 'cash'):
            return {'error': 'Choose a valid payment mode: payroll, bank transfer or cash.'}
        domain = [('status', '=', 'approved')]
        if ids:
            domain.append(('id', 'in', [int(i) for i in ids]))
        claims = self._claims().search(domain)
        if not claims:
            return {'error': 'No approved claims to reimburse.'}
        claims.write({
            'status': 'reimbursed', 'reimbursed_date': fields.Date.context_today(claims[:1]),
            'payout_mode': mode or 'payroll',
        })
        return {'success': True, 'count': len(claims), 'value': sum(claims.mapped('amount'))}

    @http.route('/kredily/expense/admin/payout_mode', type='json', auth='user')
    def admin_payout_mode(self, id, mode):
        err = self._guard()
        if err:
            return err
        if mode not in ('payroll', 'bank_transfer', 'cash'):
            return {'error': 'Invalid mode'}
        c = self._claims().browse(int(id)).exists()
        if c and c.status == 'approved':
            c.payout_mode = mode
        return {'success': True}

    @http.route('/kredily/expense/admin/bank_file', type='json', auth='user')
    def admin_bank_file(self):
        err = self._guard()
        if err:
            return err
        claims = self._claims().search([('status', '=', 'approved')])
        lines = [['Employee ID', 'Employee', 'Account Holder', 'Bank', 'Account Number', 'IFSC', 'Amount', 'Claim No']]
        for c in claims:
            e = c.employee_id.sudo()
            lines.append([
                e._payroll_id() if hasattr(e, '_payroll_id') else str(e.id), e.name or '',
                getattr(e, 'kredily_bank_account_holder_name', '') or '', getattr(e, 'kredily_bank_name', '') or '',
                getattr(e, 'kredily_account_number', '') or '', getattr(e, 'kredily_ifsc_code', '') or '',
                '%.2f' % c.amount, c.claim_number or '',
            ])
        return {'rows': lines, 'count': len(claims)}

    # ── Categories ─────────────────────────────────────────
    @http.route('/kredily/expense/admin/categories', type='json', auth='user')
    def admin_categories(self):
        err = self._guard()
        if err:
            return err
        self._seed_categories()
        cats = request.env['kredily.expense.category'].sudo().search([])
        return {'rows': [{
            'id': c.id, 'name': c.name, 'icon': c.icon or '\U0001F9FE',
            'subs': c.subcategory_ids.mapped('name'), 'claims': len(c.claim_ids),
        } for c in cats]}

    @http.route('/kredily/expense/admin/category/save', type='json', auth='user')
    def admin_category_save(self, name, icon='', subs=None, id=None):
        err = self._guard()
        if err:
            return err
        name = (name or '').strip()
        if not name:
            return {'error': 'Category name is required.'}
        Cat = request.env['kredily.expense.category'].sudo()
        dup = Cat.search([('name', '=ilike', name)] + ([('id', '!=', int(id))] if id else []), limit=1)
        if dup:
            return {'error': 'A category with this name already exists.'}
        subs = [s.strip() for s in (subs or []) if s and s.strip()]
        sub_cmds = [(0, 0, {'name': s}) for s in dict.fromkeys(subs)]
        if id:
            cat = Cat.browse(int(id)).exists()
            if not cat:
                return {'error': 'Category not found.'}
            cat.write({'name': name, 'icon': icon or cat.icon, 'subcategory_ids': [(5, 0, 0)] + sub_cmds})
        else:
            Cat.create({'name': name, 'icon': icon or '\U0001F9FE', 'subcategory_ids': sub_cmds,
                        'sequence': (Cat.search([], order='sequence desc', limit=1).sequence or 0) + 1})
        return {'success': True}

    @http.route('/kredily/expense/admin/category/delete', type='json', auth='user')
    def admin_category_delete(self, id):
        err = self._guard()
        if err:
            return err
        cat = request.env['kredily.expense.category'].sudo().browse(int(id)).exists()
        if cat:
            cat.unlink()
        return {'success': True}

    @http.route('/kredily/expense/categories', type='json', auth='user')
    def categories_public(self):
        """Category list for any user filing a claim."""
        self._seed_categories()
        cats = request.env['kredily.expense.category'].sudo().search([])
        return {'rows': [{'id': c.id, 'name': c.name, 'icon': c.icon or '', 'subs': c.subcategory_ids.mapped('name')} for c in cats]}

    @http.route('/kredily/expense/admin/employees', type='json', auth='user')
    def admin_employees(self):
        err = self._guard()
        if err:
            return err
        emps = request.env['hr.employee'].sudo().search([('active', '=', True)], order='name')
        deps = request.env['hr.department'].sudo().search([], order='name')
        return {
            'employees': [{'id': e.id, 'name': e.name} for e in emps],
            'departments': [{'id': d.id, 'name': d.name} for d in deps],
        }

    # ── Analytics ──────────────────────────────────────────
    @http.route('/kredily/expense/admin/analytics', type='json', auth='user')
    def admin_analytics(self, year=None, month=None):
        err = self._guard()
        if err:
            return err
        Claim = self._claims()
        claims = Claim.search([])
        live = claims.filtered(lambda c: c.status != 'rejected')
        total = sum(live.mapped('amount'))
        by_cat, by_dept, by_month = {}, {}, {}
        for c in live:
            cname = c.category_id.name or dict(c._fields['category'].selection).get(c.category, 'Other')
            by_cat[cname] = by_cat.get(cname, 0) + c.amount
            dname = c.employee_id.department_id.name or 'No Department'
            by_dept[dname] = by_dept.get(dname, 0) + c.amount
            when = c.applied_date or c.claim_date
            if when:
                k = when.strftime('%Y-%m')
                by_month[k] = by_month.get(k, 0) + c.amount
        cats = sorted(by_cat.items(), key=lambda x: -x[1])
        latest = max((c.applied_date or c.claim_date for c in live if (c.applied_date or c.claim_date)), default=fields.Date.context_today(Claim))
        end_first = datetime.date(latest.year, latest.month, 1)
        months = []
        for i in range(12):
            d = _add_months(end_first, i - 11)
            months.append({'label': d.strftime('%b %y'), 'value': by_month.get(d.strftime('%Y-%m'), 0)})
        n = len(claims)
        rejected = len(claims.filtered(lambda c: c.status == 'rejected'))
        ok = len(claims.filtered(lambda c: c.status in ('approved', 'reimbursed')))
        return {
            'total': total, 'count': len(live),
            'avg': (total / len(live)) if live else 0,
            'top_category': cats[0][0] if cats else '', 'top_pct': round(100 * cats[0][1] / total) if cats and total else 0,
            'rate': round(100.0 * ok / n) if n else 0, 'rejected_pct': round(100.0 * rejected / n) if n else 0,
            'categories': [{'name': k, 'value': v} for k, v in cats[:10]],
            'departments': [{'name': k, 'value': v} for k, v in sorted(by_dept.items(), key=lambda x: -x[1])[:6]],
            'months': months,
        }

    # ── Bulk import (historic claims) ──────────────────────
    @http.route('/kredily/expense/admin/claims/bulk_import', type='json', auth='user')
    def admin_bulk_import(self, rows, create_employees=True):
        """rows: [{code,name,dept,cat,exp,applied,approved,amount,receipt,status}]
        with dd/mm/yyyy dates and amounts like "Rs 1,190". Skips rows already present
        (employee + date + amount + category) so it can be re-run safely."""
        err = self._guard()
        if err:
            return err
        env = request.env
        Emp, Dept, Cat, Claim = (env['hr.employee'].sudo(), env['hr.department'].sudo(),
                                 env['kredily.expense.category'].sudo(), self._claims())

        def parse_date(txt):
            try:
                dd, mm, yy = txt.split('/')
                return datetime.date(int(yy), int(mm), int(dd))
            except Exception:
                return False

        status_map = {'Submitted': 'pending', 'Approved': 'approved', 'Rejected': 'rejected',
                      'Reimbursed': 'reimbursed', 'On hold': 'on_hold'}
        cats = {c.name.strip().lower(): c for c in Cat.search([])}
        depts = {x.name.strip().lower(): x for x in Dept.search([])}
        emps = {}
        made_emp = 0
        existing = {(c.employee_id.id, c.claim_date, round(c.amount, 2), c.category_id.id) for c in Claim.search([])}
        vals_list = []
        for r in rows or []:
            key = (r.get('code') or r.get('name') or '').strip()
            if key not in emps:
                emp = Emp.with_context(active_test=False).search([('name', '=ilike', (r.get('name') or '').strip())], limit=1)
                if not emp and create_employees:
                    dname = (r.get('dept') or '').strip()
                    dept = depts.get(dname.lower())
                    if dname and not dept:
                        dept = depts[dname.lower()] = Dept.create({'name': dname})
                    emp = Emp.create({'name': r.get('name').strip(), 'department_id': dept.id if dept else False,
                                      'kredily_employee_code': r.get('code') or False})
                    made_emp += 1
                emps[key] = emp
            emp = emps[key]
            if not emp:
                continue
            cname = (r.get('cat') or '').strip()
            cat = cats.get(cname.lower())
            if not cat and cname:
                cat = cats[cname.lower()] = Cat.create({'name': cname})
            digits = ''.join(ch for ch in str(r.get('amount') or '') if ch.isdigit() or ch == '.')
            try:
                amount = float(digits)
            except ValueError:
                continue
            exp_d = parse_date(r.get('exp') or '')
            if (emp.id, exp_d, round(amount, 2), cat.id if cat else False) in existing:
                continue
            status = status_map.get(r.get('status'), 'pending')
            appr = parse_date(r.get('approved') or '')
            vals_list.append({
                'employee_id': emp.id, 'category_id': cat.id if cat else False, 'amount': amount,
                'claim_date': exp_d, 'applied_date': parse_date(r.get('applied') or '') or exp_d,
                'approved_date': appr or False, 'status': status,
                'reimbursed_date': (appr or exp_d) if status == 'reimbursed' else False,
                'receipt_on_file': bool(r.get('receipt')),
                'approval_stage': 'manager' if status == 'pending' else 'admin',
                'payout_mode': 'payroll',
            })
        created = Claim.create(vals_list) if vals_list else Claim
        return {'success': True, 'created': len(created), 'employees_created': made_emp}

    # ── Settings ───────────────────────────────────────────
    @http.route('/kredily/expense/admin/settings', type='json', auth='user')
    def admin_settings(self):
        err = self._guard()
        if err:
            return err
        return self._settings()

    @http.route('/kredily/expense/admin/settings/save', type='json', auth='user')
    def admin_settings_save(self, values):
        err = self._guard()
        if err:
            return err
        icp = request.env['ir.config_parameter'].sudo()
        for key, val in (values or {}).items():
            if key not in SETTING_KEYS:
                continue
            param, kind = SETTING_KEYS[key]
            if kind == 'bool':
                icp.set_param(param, '1' if val else '0')
            elif val in (None, ''):
                icp.set_param(param, '')
            else:
                try:
                    num = float(val)
                except (TypeError, ValueError):
                    return {'error': 'Invalid number for %s' % key}
                if key == 'escalation_days' and not (1 <= num <= 90):
                    return {'error': 'Auto-escalation days must be between 1 and 90.'}
                icp.set_param(param, str(int(num)) if kind == 'int' else str(num))
        return {'success': True, 'settings': self._settings()}

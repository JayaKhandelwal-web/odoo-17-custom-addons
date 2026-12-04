from odoo import api, fields, models, tools

# Default monthly Professional Tax slabs (state, [(from, to, amount)]) - to=0
# means "no upper limit". feb = amount charged in February when it differs
# (Maharashtra/Karnataka true-up so the year adds up to the statutory total).
# They are only a starting point: every slab is editable from the PT page.
DEFAULT_PT_SLABS = {
    'Maharashtra': {'female_exempt_upto': 25000, 'feb': 300, 'slabs': [
        (0, 7500, 0), (7501, 10000, 175), (10001, 0, 200)]},
    'Karnataka': {'feb': 300, 'slabs': [(0, 24999, 0), (25000, 0, 200)]},
    'West Bengal': {'slabs': [
        (0, 10000, 0), (10001, 15000, 110), (15001, 25000, 130),
        (25001, 40000, 150), (40001, 0, 200)]},
    'Tamil Nadu': {'slabs': [
        (0, 3500, 0), (3501, 5000, 22.5), (5001, 7500, 52.5),
        (7501, 10000, 115), (10001, 12500, 171), (12501, 0, 208)]},
    'Andhra Pradesh': {'slabs': [(0, 15000, 0), (15001, 20000, 150), (20001, 0, 200)]},
    'Telangana': {'slabs': [(0, 15000, 0), (15001, 20000, 150), (20001, 0, 200)]},
    'Gujarat': {'slabs': [(0, 12000, 0), (12001, 0, 200)]},
    'Madhya Pradesh': {'slabs': [
        (0, 18750, 0), (18751, 25000, 125), (25001, 33333, 167), (33334, 0, 208)]},
    'Odisha': {'slabs': [(0, 13304, 0), (13305, 25000, 125), (25001, 0, 200)]},
    'Assam': {'slabs': [
        (0, 10000, 0), (10001, 15000, 150), (15001, 25000, 180), (25001, 0, 208)]},
    'Jharkhand': {'slabs': [
        (0, 25000, 0), (25001, 41666, 100), (41667, 66666, 150),
        (66667, 83333, 175), (83334, 0, 208)]},
    'Bihar': {'slabs': [
        (0, 25000, 0), (25001, 41666, 83), (41667, 83333, 125), (83334, 0, 208)]},
}


class KredilyPtSlab(models.Model):
    _name = 'kredily.pt.slab'
    _description = 'Kredily Professional Tax Slab'
    _order = 'state_name, salary_from'

    state_name = fields.Char(required=True, index=True)
    salary_from = fields.Float(string='Monthly Gross From')
    salary_to = fields.Float(string='Monthly Gross To', help='0 = no upper limit')
    amount = fields.Float(string='Monthly PT')
    feb_amount = fields.Float(string='February PT', help='0 = same as the monthly amount')
    female_exempt_upto = fields.Float(string='Women exempt up to')

    @api.model
    def _ensure_seeded(self):
        if self.sudo().search_count([]):
            return
        vals = []
        for state, cfg in DEFAULT_PT_SLABS.items():
            for lo, hi, amt in cfg['slabs']:
                feb = cfg.get('feb', 0) if amt >= 200 and hi == 0 else 0
                vals.append({'state_name': state, 'salary_from': lo, 'salary_to': hi,
                             'amount': amt, 'feb_amount': feb,
                             'female_exempt_upto': cfg.get('female_exempt_upto', 0)})
        self.sudo().create(vals)

    @api.model
    def states(self):
        return sorted(name for name, _rows in self._slab_table().values())

    @api.model
    def slabs_for(self, state_name):
        self._ensure_seeded()
        return [{'id': s.id, 'from': s.salary_from, 'to': s.salary_to, 'amount': s.amount,
                 'feb_amount': s.feb_amount, 'female_exempt_upto': s.female_exempt_upto}
                for s in self.sudo().search([('state_name', '=ilike', state_name or '')])]

    @api.model
    @tools.ormcache()
    def _slab_table(self):
        """{lower-cased state: (display name, [(upper limit, amount, feb amount,
        women-exempt-upto)] ordered by lower limit)}. Cached; cleared whenever a
        slab is created, edited or deleted."""
        self._ensure_seeded()
        table = {}
        for sl in self.sudo().search([], order='state_name, salary_from'):
            name, rows = table.setdefault(sl.state_name.strip().lower(), (sl.state_name, []))
            rows.append((sl.salary_to, sl.amount, sl.feb_amount, sl.female_exempt_upto))
        return table

    def _clear_slab_cache(self):
        self.env.registry.clear_cache()

    @api.model_create_multi
    def create(self, vals_list):
        res = super().create(vals_list)
        self._clear_slab_cache()
        return res

    def write(self, vals):
        res = super().write(vals)
        self._clear_slab_cache()
        return res

    def unlink(self):
        res = super().unlink()
        self._clear_slab_cache()
        return res

    @api.model
    def monthly_pt(self, state_name, gross, month=None, gender=None):
        """PT for one month of `gross` salary in `state_name` (0 when the
        state has no slabs)."""
        if not state_name or gross <= 0:
            return 0.0
        entry = self._slab_table().get(state_name.strip().lower())
        if not entry:
            return 0.0
        # The first slab whose upper limit covers the salary: slabs are
        # contiguous, so fractional salaries between two whole-rupee limits
        # (e.g. 25,000.50) still land in a slab.
        for upper, amount, feb, female_exempt in entry[1]:
            if not upper or gross <= upper:
                if gender == 'female' and female_exempt and gross <= female_exempt:
                    return 0.0
                if month == 2 and feb:
                    return feb
                return amount
        return 0.0


class HrEmployeePt(models.Model):
    _inherit = 'hr.employee'

    @api.model
    @tools.ormcache()
    def _payroll_serials(self):
        """{employee id: 1, 2, 3 ...} over the active employees in joining order.
        Archive an employee and everyone after them moves up one place."""
        self.env.cr.execute("SELECT id FROM hr_employee WHERE active ORDER BY id")
        return {row[0]: i for i, row in enumerate(self.env.cr.fetchall(), start=1)}

    def _payroll_id(self, fallback=''):
        """The ID shown in payroll screens: the employee's Employee ID (kredily_employee_code),
        so it always matches the ID on the employee's profile. Running serial is only a fallback."""
        if len(self) == 1 and self.kredily_employee_code:
            return self.kredily_employee_code
        serial = self._payroll_serials().get(self.id) if len(self) == 1 else None
        return str(serial) if serial else (fallback or '')

    @api.model
    def _payroll_id_lookup(self, search):
        """Employee ids whose payroll ID (see _payroll_id) equals the search text."""
        target = (search or '').strip()
        emps = self.env['hr.employee'].sudo().with_context(active_test=False).search([])
        return [e.id for e in emps if e._payroll_id() == target]

    @api.model_create_multi
    def create(self, vals_list):
        res = super().create(vals_list)
        self.env.registry.clear_cache()
        return res

    def write(self, vals):
        res = super().write(vals)
        if 'active' in vals:
            self.env.registry.clear_cache()
        return res

    def unlink(self):
        res = super().unlink()
        self.env.registry.clear_cache()
        return res

    kredily_pt_applicable = fields.Boolean(string='PT Applicable', default=True)
    kredily_pt_state = fields.Char(string='PT State Override')

    def _kredily_pt_state(self, settings):
        """State whose PT slabs apply: the employee's override (only when the
        company allows it), else the state of their work location / work address, else the
        company's state."""
        self.ensure_one()
        if settings.get('allow_pt_state_override', True) and self.kredily_pt_state:
            return self.kredily_pt_state.strip()
        loc = self.work_location_id
        if loc and loc.address_id and loc.address_id.state_id:
            return loc.address_id.state_id.name
        if self.address_id and self.address_id.state_id:
            return self.address_id.state_id.name
        if settings.get('pt_default_state'):
            return settings['pt_default_state']
        company_state = self.company_id.partner_id.state_id
        return company_state.name if company_state else ''

    @api.model
    def import_pt_rows(self, rows):
        """Bulk PT update from an uploaded sheet: Employee ID, PT Applicable, PT State."""
        states = {x.lower(): x for x in self.env['kredily.pt.slab'].states()}
        updated, errors = 0, []
        for i, row in enumerate(rows, start=2):
            emp = self._match_employee(row)
            if not emp:
                errors.append('Row %d: employee "%s" not found' % (i, row.get('employee id') or row.get('name') or ''))
                continue
            vals = {}
            applicable = (row.get('pt applicable') or '').strip().lower()
            if applicable:
                vals['kredily_pt_applicable'] = applicable in ('yes', 'y', 'true', '1')
            state = (row.get('pt state') or '').strip()
            if state:
                if state.lower() not in states:
                    errors.append('Row %d: no PT slabs for state "%s"' % (i, state))
                    continue
                vals['kredily_pt_state'] = states[state.lower()]
            if vals:
                emp.write(vals)
                updated += 1
        return {'updated': updated, 'errors': errors}

    @api.model
    def _match_employee(self, row):
        key = (row.get('employee id') or row.get('id') or row.get('emp id') or '').strip()
        name = (row.get('employee name') or row.get('name') or row.get('employee') or '').strip()
        emp = self.browse()
        if key:
            emp = self.search([('kredily_employee_code', '=ilike', key)], limit=1)
        if not emp and name:
            emp = self.search([('name', '=ilike', name)], limit=1)
        return emp

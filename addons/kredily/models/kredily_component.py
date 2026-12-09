from odoo import fields, models


class HrSalaryRuleKredily(models.Model):
    _inherit = 'kredily.salary.rule'

    kredily_type = fields.Selection([
        ('allowance', 'Allowance'),
        ('reimbursement', 'Reimbursement'),
        ('contribution', 'Contribution'),
        ('deduction', 'Deductions'),
    ], string='Kredily Component Type', default='allowance')

    taxable = fields.Boolean(string='Taxable', default=True)
    annual_limit = fields.Char(string='Annual Limit', default='0')
    individual_override = fields.Boolean(string='Individual Override', default=True)
    proof_required = fields.Boolean(string='Proof Required', default=False)
    esi_applicable = fields.Boolean(string='ESI Applicable', default=False)
    included_in_ctc = fields.Boolean(string='Included in CTC', default=True)
    lop_dependant = fields.Boolean(string='LOP Dependant', default=False)
    calc_type = fields.Selection([
        ('flat', 'Flat'),
        ('percentage', 'Percentage'),
        ('formula', 'Formula'),
    ], string='Calculation Type', default='flat')
    is_user_created = fields.Boolean(string='User Created', default=False)
    is_recurring_comp = fields.Boolean(string='Is Recurring Component', default=False)
    is_variable_comp = fields.Boolean(string='Is Variable Component', default=False)
    is_adhoc_comp = fields.Boolean(string='Is Adhoc Component', default=False)
    adhoc_type = fields.Selection([
        ('earning', 'Earning'),
        ('deduction', 'Deduction'),
    ], string='Adhoc Type', default='earning')
    frequency = fields.Selection([
        ('monthly', 'Monthly'),
        ('quarterly', 'Quarterly'),
        ('annually', 'Annually'),
        ('one_time', 'One Time'),
    ], string='Frequency', default='monthly')
    prorate = fields.Boolean(string='Prorate', default=False)

    def get_adhoc_comp_list(self):
        rules = self.search([('is_adhoc_comp', '=', True)], order='adhoc_type, sequence, id')
        earnings, deductions = [], []
        for r in rules:
            rec = {'id': r.id, 'name': r.name, 'taxable': r.taxable,
                   'included_in_ctc': r.included_in_ctc, 'adhoc_type': r.adhoc_type}
            if r.adhoc_type == 'deduction':
                deductions.append(rec)
            else:
                earnings.append(rec)
        return {'earnings': earnings, 'deductions': deductions}

    def create_adhoc_comp(self, vals):
        vals['is_adhoc_comp'] = True
        vals['is_user_created'] = True
        if 'code' not in vals or not vals.get('code'):
            vals['code'] = 'KADH_{}'.format(self.search_count([]) + 1)
        if 'category_id' not in vals:
            cat = self.env['kredily.salary.rule.category'].search([('code', '=', 'ALW')], limit=1)
            if not cat:
                cat = self.env['kredily.salary.rule.category'].search([], limit=1)
            if cat:
                vals['category_id'] = cat.id
        rule = self.create(vals)
        return {'success': True, 'id': rule.id}

    def update_adhoc_comp(self, rule_id, vals):
        rule = self.browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Not found'}
        rule.write(vals)
        return {'success': True}

    def delete_adhoc_comp(self, rule_id):
        rule = self.browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Not found'}
        rule.active = False
        return {'success': True}

    def get_variable_list(self, search=''):
        domain = [('is_variable_comp', '=', True)]
        if search:
            domain.append(('name', 'ilike', search))
        rules = self.search(domain, order='sequence, id')
        freq_labels = dict(self._fields['frequency'].selection)
        result = []
        for r in rules:
            result.append({
                'id': r.id,
                'name': r.name,
                'frequency': r.frequency or 'monthly',
                'frequency_label': freq_labels.get(r.frequency or 'monthly', 'Monthly'),
                'taxable': r.taxable,
                'annual_limit': r.annual_limit or '0',
                'individual_override': r.individual_override,
                'esi_applicable': r.esi_applicable,
                'prorate': r.prorate,
                'included_in_ctc': r.included_in_ctc,
                'applied_to': self._count_applied(r.id),
                'active': r.active,
            })
        return result

    def create_variable(self, vals):
        vals['is_variable_comp'] = True
        vals['is_user_created'] = True
        if 'code' not in vals or not vals.get('code'):
            existing = self.search_count([])
            vals['code'] = 'KVAR_{}'.format(existing + 1)
        if 'category_id' not in vals:
            cat = self.env['kredily.salary.rule.category'].search([('code', '=', 'ALW')], limit=1)
            if not cat:
                cat = self.env['kredily.salary.rule.category'].search([], limit=1)
            if cat:
                vals['category_id'] = cat.id
        rule = self.create(vals)
        return {'success': True, 'id': rule.id}

    def update_variable(self, rule_id, vals):
        rule = self.browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Not found'}
        rule.write(vals)
        return {'success': True}

    def delete_variable(self, rule_id):
        rule = self.browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Not found'}
        rule.active = False
        return {'success': True}

    def toggle_variable(self, rule_id):
        rule = self.browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Not found'}
        rule.active = not rule.active
        return {'success': True, 'active': rule.active}

    def get_recurring_list(self, search=''):
        domain = [('is_recurring_comp', '=', True)]
        if search:
            domain.append(('name', 'ilike', search))
        rules = self.search(domain, order='sequence, id')
        result = []
        for r in rules:
            result.append({
                'id': r.id,
                'name': r.name,
                'kredily_type': r.kredily_type or 'allowance',
                'kredily_type_label': dict(r._fields['kredily_type'].selection).get(r.kredily_type or 'allowance', 'Allowance'),
                'taxable': r.taxable,
                'annual_limit': r.annual_limit or '0',
                'amount': r.amount_fix if r.amount_select == 'fix' else 0.0,
                'structure_ids': self.env['kredily.payroll.structure'].search([('rule_ids', 'in', r.id)]).ids,
                'individual_override': r.individual_override,
                'proof_required': r.proof_required,
                'esi_applicable': r.esi_applicable,
                'included_in_ctc': r.included_in_ctc,
                'applied_to': self._count_applied(r.id),
                'active': r.active,
                'is_user_created': r.is_user_created,
            })
        return result

    def _count_applied(self, rule_id):
        try:
            rule = self.browse(rule_id)
            structures = self.env['kredily.payroll.structure'].search([('rule_ids', 'in', [rule_id])])
            if not structures:
                return 0
            contracts = self.env['hr.contract'].search([
                ('kredily_struct_id', 'in', structures.ids),
                ('state', 'not in', ['cancel']),
            ])
            return len(contracts.mapped('employee_id'))
        except Exception:
            return 0

    @staticmethod
    def _amount_vals(vals):
        """The component form's monthly amount becomes the rule's fixed amount."""
        if 'amount' in vals:
            try:
                amount = float(vals.pop('amount') or 0)
            except (TypeError, ValueError):
                amount = 0.0
            vals['amount_select'] = 'fix'
            vals['amount_fix'] = max(amount, 0.0)
        elif (vals.get('calc_type') or 'flat') == 'flat' and 'annual_limit' in vals:
            # "Enter Annual Amount": a plain number is paid as annual / 12 each month.
            try:
                annual = float(vals['annual_limit'])
            except (TypeError, ValueError):
                annual = None
            if annual is not None and annual >= 0:
                vals['amount_select'] = 'fix'
                vals['amount_fix'] = round(annual / 12.0, 2)
        return vals

    def _sync_structures(self, rule, structure_ids):
        """Put the component on exactly the chosen salary structures."""
        wanted = {int(i) for i in structure_ids or []}
        for struct in self.env['kredily.payroll.structure'].search([]):
            if struct.id in wanted:
                struct.write({'rule_ids': [(4, rule.id)]})
            else:
                struct.write({'rule_ids': [(3, rule.id)]})

    def create_recurring(self, vals):
        vals = self._amount_vals(dict(vals))
        structure_ids = vals.pop('structure_ids', None)
        vals['is_recurring_comp'] = True
        vals['is_user_created'] = True
        if 'code' not in vals or not vals.get('code'):
            existing = self.search_count([])
            vals['code'] = 'KRED_{}'.format(existing + 1)
        if 'category_id' not in vals:
            cat = self.env['kredily.salary.rule.category'].search([('code', '=', 'ALW')], limit=1)
            if not cat:
                cat = self.env['kredily.salary.rule.category'].search([], limit=1)
            if cat:
                vals['category_id'] = cat.id
        rule = self.create(vals)
        if structure_ids is not None:
            self._sync_structures(rule, structure_ids)
        return {'success': True, 'id': rule.id}

    def update_recurring(self, rule_id, vals):
        rule = self.browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Not found'}
        vals = self._amount_vals(dict(vals))
        structure_ids = vals.pop('structure_ids', None)
        rule.write(vals)
        if structure_ids is not None:
            self._sync_structures(rule, structure_ids)
        return {'success': True}

    def delete_recurring(self, rule_id):
        rule = self.browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Not found'}
        if not rule.is_user_created:
            return {'success': False, 'error': 'Cannot delete system components'}
        rule.active = False
        return {'success': True}

    def toggle_recurring(self, rule_id):
        rule = self.browse(int(rule_id))
        if not rule.exists():
            return {'success': False, 'error': 'Not found'}
        rule.active = not rule.active
        return {'success': True, 'active': rule.active}

from odoo import fields, models


class HrPayrollStructure(models.Model):
    _inherit = 'kredily.payroll.structure'

    kredily_basic_pct = fields.Float(
        string='Basic % of CTC', default=0.0,
        help='Basic as a percentage of CTC for employees on this structure. '
             '0 uses the company default from Payroll Settings.')

    def kredily_compute_rules(self, wage, employee=None):
        """Evaluate this structure's salary rules (and its parent structure's
        rules) for a given monthly wage, using the same evaluation primitives
        Odoo's real payslip engine uses (kredily.salary.rule._compute_rule /
        _satisfy_condition) - without creating any hr.payslip records.

        Shared by the Assign Structure validation (kredily controller) and
        the Pay Register computation (kredily.pay.register), so both use the
        exact same numbers a real payslip would produce for this structure.

        :return: list of dicts ordered by rule sequence:
            [{'code', 'name', 'amount', 'category_code', 'is_employer_contribution'}]
        """
        self.ensure_one()

        class BrowsableObject(object):
            def __init__(self, dict_):
                self.dict = dict_

            def __getattr__(self, attr):
                return attr in self.dict and self.dict.__getitem__(attr) or 0.0

        class _ContractProxy(object):
            def __init__(self, wage):
                self.wage = wage

        def _sum_salary_rule_category(localdict, category, amount):
            if category.parent_id:
                localdict = _sum_salary_rule_category(localdict, category.parent_id, amount)
            localdict['categories'].dict[category.code] = (
                category.code in localdict['categories'].dict
                and localdict['categories'].dict[category.code] + amount or amount
            )
            return localdict

        localdict = {
            'categories': BrowsableObject({}),
            'rules': BrowsableObject({}),
            'inputs': BrowsableObject({}),
            'worked_days': BrowsableObject({}),
            'payslip': BrowsableObject({}),
            'employee': employee,
            'contract': _ContractProxy(wage),
        }

        rule_ids = self._get_parent_structure().get_all_rules()
        sorted_rules = self.env['kredily.salary.rule'].browse(
            [rid for rid, seq in sorted(rule_ids, key=lambda x: x[1])])

        # Rules aren't guaranteed to be stored in dependency order (e.g. an
        # 'HRA' rule referencing categories.BASIC can sit before the 'Basic'
        # rule itself, since nothing here sets an explicit sequence), so run
        # repeated evaluation passes until every rule's amount stops
        # changing. The category-delta bookkeeping below is idempotent per
        # rule (it subtracts each rule's own previous contribution before
        # adding the new one), so re-running a pass converges instead of
        # double-counting.
        amounts = {}
        for _pass in range(len(sorted_rules) or 1):
            changed = False
            for rule in sorted_rules:
                localdict['result'] = None
                localdict['result_qty'] = 1.0
                localdict['result_rate'] = 100
                try:
                    if not rule._satisfy_condition(localdict):
                        continue
                    amount, qty, rate = rule._compute_rule(localdict)
                except Exception:
                    continue
                tot_rule = amount * qty * rate / 100.0
                previous_amount = rule.code in localdict and localdict[rule.code] or 0.0
                if rule.id not in amounts or abs(amounts[rule.id] - tot_rule) > 1e-6:
                    changed = True
                amounts[rule.id] = tot_rule
                localdict[rule.code] = tot_rule
                localdict = _sum_salary_rule_category(localdict, rule.category_id, tot_rule - previous_amount)
            if not changed:
                break

        results = []
        for rule in sorted_rules:
            if rule.id not in amounts:
                continue
            results.append({
                'rule_id': rule.id,
                'code': rule.code,
                'name': rule.name,
                'amount': amounts[rule.id],
                'category_code': rule.category_id.code,
                'is_employer_contribution': rule.is_employer_contribution,
            })
        return results

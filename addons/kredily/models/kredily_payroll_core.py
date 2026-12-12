# Kredily payroll core: salary rules, structures, categories, registers.
# Standalone replacements for the models Kredily used to borrow from kredily.
from odoo import api, fields, models, _
from odoo.exceptions import UserError, ValidationError
from odoo.tools.safe_eval import safe_eval
from odoo.addons import decimal_precision as dp


class KredilyContributionRegister(models.Model):
    """Create a new model for adding fields."""
    _name = 'kredily.contribution.register'
    _description = 'Contribution Register'

    company_id = fields.Many2one(
        comodel_name='res.company', string='Company',
        help="Choose Company for Register",
        default=lambda self: self.env.company)
    partner_id = fields.Many2one('res.partner', string='Partner',
                                 help="Choose Partner for Register")
    name = fields.Char(required=True, string="Name",
                       help="Contribution Register Name")
    note = fields.Text(string='Description',
                       help="Set Description for Register")


class KredilySalaryRuleCategory(models.Model):
    """Create new model for Salary Rule Category"""
    _name = 'kredily.salary.rule.category'
    _description = 'Salary Rule Category'

    name = fields.Char(required=True, translate=True, string="Name",
                       help="Hr Salary Rule Category Name")
    code = fields.Char(required=True, string="Code",
                       help="Hr Salary Rule Category Code")
    parent_id = fields.Many2one('kredily.salary.rule.category',
                                string='Parent',
                                help="Linking a salary category to its parent"
                                     "is used only for the reporting purpose.")
    children_ids = fields.One2many('kredily.salary.rule.category',
                                   'parent_id',
                                   string='Children',
                                   help="Choose Hr Salary Rule Category")
    note = fields.Text(string='Description',
                       help="Description for Salary Category")
    company_id = fields.Many2one(
        'res.company', string='Company', help="Choose Company",
        default=lambda self: self.env.company)

    @api.constrains('parent_id')
    def _check_parent_id(self):
        """Function to add constrains for parent_id field"""
        if not self._check_recursion():
            raise ValidationError(
                _('Error! You cannot create recursive '
                  'hierarchy of Salary Rule Category.'))


class KredilyRuleInput(models.Model):
    """Create new model for adding some fields"""
    _name = 'kredily.rule.input'
    _description = 'Salary Rule Input'

    name = fields.Char(string='Description', required=True,
                       help="Description for Salary Rule Input")
    code = fields.Char(required=True, string="Code",
                       help="The code that can be used in the salary rules")
    input_id = fields.Many2one('kredily.salary.rule',
                               string='Salary Rule Input',
                               required=True, help="Choose Salary Rule")


class KredilySalaryRule(models.Model):
    """Create new model for Salary Rule"""
    _name = 'kredily.salary.rule'
    _order = 'sequence, id'
    _description = 'Salary Rule'

    name = fields.Char(required=True, translate=True, string="Salary Rule Name",
                       help="Enter Salary Rule Name")
    code = fields.Char(required=True, string="Salary Rule Code",
                       help="The code of salary rules can be used as reference"
                            "in computation of other rules. "
                            "In that case, it is case sensitive.")
    sequence = fields.Integer(required=True, index=True, default=5,
                              help='Use to arrange calculation sequence',
                              string="Sequence")
    quantity = fields.Char(default='1.0',
                           help="It is used in computation for percentage"
                                "and fixed amount. For e.g. A rule for Meal"
                                "Voucher having fixed amount of "
                                u"1€ per worked day can have its quantity"
                                "defined in expression "
                                "like worked_days.WORK100.number_of_days.")
    category_id = fields.Many2one('kredily.salary.rule.category',
                                  string='Category',
                                  help="Choose Salary Rule Category",
                                  required=True)
    active = fields.Boolean(default=True,
                            help="If the active field is set to false, "
                                 "it will allow you to hide the salary"
                                 "rule without removing it.")
    appears_on_payslip = fields.Boolean(string='Appears on Payslip',
                                        default=True,
                                        help="Used to display the salary"
                                             "rule on payslip.")
    is_employer_contribution = fields.Boolean(
        string='Employer Contribution',
        default=False,
        help="Check this if the rule is an employer contribution "
             "(shown in Part 2 — Employer Contributions on the payslip).")
    parent_rule_id = fields.Many2one('kredily.salary.rule',
                                     string='Parent Salary Rule', index=True,
                                     help="Choose Hr Salary Rule")
    company_id = fields.Many2one('res.company', string='Company',
                                 help="Choose Company",
                                 default=lambda self: self.env.company)
    condition_select = fields.Selection([
        ('none', 'Always True'),
        ('range', 'Range'),
        ('python', 'Python Expression')
    ], string="Condition Based on", default='none', required=True,
        help="Choose Condition for Salary Rule")
    condition_range = fields.Char(string='Range Based on',
                                  default='contract.wage',
                                  help='This will be used to compute the % '
                                       'fields values; in general it is on '
                                       'basic, but you can also use categories '
                                       'code fields in lowercase as a variable'
                                       ' names (hra, ma, lta, etc.) and the '
                                       'variable basic.')
    condition_python = fields.Text(string='Python Condition', required=True,
                                   default='''
    # Available variables:
    #----------------------
    # payslip: object containing the payslips
    # employee: hr.employee object
    # contract: hr.contract object
    # rules: object containing the rules code (previously computed)
    # categories: object containing the computed salary rule categories 
    # (sum of amount of all rules belonging to that category).
    # worked_days: object containing the computed worked days
    # inputs: object containing the computed inputs

    # Note: returned value have to be set in the variable 'result'

    result = rules.NET > categories.NET * 0.10''',
                   help='Applied this rule for calculation'
                        ' if condition is true. You can specify'
                        ' condition like basic > 1000.')
    condition_range_min = fields.Float(string='Minimum Range',
                                       help="The minimum amount, applied for"
                                            " this rule.")
    condition_range_max = fields.Float(string='Maximum Range',
                                       help="The maximum amount, applied for"
                                            " this rule.")
    amount_select = fields.Selection([
        ('percentage', 'Percentage (%)'),
        ('fix', 'Fixed Amount'),
        ('code', 'Python Code'),
    ], string='Amount Type', index=True, required=True, default='fix',
        help="The computation method for the rule amount.")
    amount_fix = fields.Float(string='Fixed Amount',
                              digits=dp.get_precision('Kredily Payroll'),
                              help="Set a Fixed Amount")
    amount_percentage = fields.Float(string='Percentage (%)',
                                     digits=dp.get_precision('Kredily Payroll Rate'),
                                     help='For example, enter 50.0 to apply '
                                          'a percentage of 50%')
    amount_python_compute = fields.Text(string='Python Code',
                                        default='''
            # Available variables:
            #----------------------
            # payslip: object containing the payslips
            # employee: hr.employee object
            # contract: hr.contract object
            # rules: object containing the rules code (previously computed)
            # categories: object containing the computed salary rule categories 
            # (sum of amount of all rules belonging to that category).
            # worked_days: object containing the computed worked days.
            # inputs: object containing the computed inputs.

            # Note: returned value have to be set in the variable 'result'

            result = contract.wage * 0.10''')
    amount_percentage_base = fields.Char(string='Percentage based on',
                                         help='result will be affected to a '
                                              'variable')
    child_ids = fields.One2many('kredily.salary.rule',
                                'parent_rule_id',
                                string='Child Salary Rule', copy=True)
    register_id = fields.Many2one('kredily.contribution.register',
                                  string='Contribution Register',
                                  help="Eventual third party involved in the"
                                       " salary payment of the employees.")
    input_ids = fields.One2many('kredily.rule.input',
                                'input_id', string='Inputs',
                                copy=True, help="Choose Hr Rule Input")
    note = fields.Text(string='Description', help="Description for Salary Rule")

    @api.constrains('parent_rule_id')
    def _check_parent_rule_id(self):
        """Function to adding constrains for parent_rule_id field"""
        if not self._check_recursion(parent='parent_rule_id'):
            raise ValidationError(
                _('Error! You cannot create recursive hierarchy '
                  'of Salary Rules.'))

    def _recursive_search_of_rules(self):
        """
        @return: returns a list of tuple (id, sequence) which are all the
        children of the passed rule_ids
        """
        children_rules = []
        for rule in self.filtered(lambda rule: rule.child_ids):
            children_rules += rule.child_ids._recursive_search_of_rules()
        return [(rule.id, rule.sequence) for rule in self] + children_rules

    # TODO should add some checks on the type of result (should be float)
    def _compute_rule(self, localdict):
        """
        :param localdict: dictionary containing the environement in which to compute the rule
        :return: returns a tuple build as the base/amount computed, the quantity and the rate
        :rtype: (float, float, float)
        """
        for rec in self:
            rec.ensure_one()
            if rec.amount_select == 'fix':
                try:
                    return rec.amount_fix, float(
                        safe_eval(rec.quantity, localdict)), 100.0
                except:
                    raise UserError(
                        _('Wrong quantity defined for salary rule %s (%s).') % (
                            rec.name, rec.code))
            elif rec.amount_select == 'percentage':
                try:
                    return (
                        float(safe_eval(rec.amount_percentage_base, localdict)),
                        float(safe_eval(rec.quantity, localdict)),
                        rec.amount_percentage)
                except:
                    raise UserError(
                        _('Wrong percentage base or quantity defined '
                          'for salary rule %s (%s).') % (
                            rec.name, rec.code))
            else:
                try:
                    safe_eval(rec.amount_python_compute, localdict, mode='exec',
                              nocopy=True)
                    return (float(localdict['result']),
                            'result_qty' in localdict and
                            localdict['result_qty'] or 1.0, 'result_rate'
                            in localdict and localdict['result_rate'] or 100.0)
                except:
                    raise UserError(
                        _('Wrong python code defined for salary '
                          'rule %s (%s).') % (
                            rec.name, rec.code))

    def _satisfy_condition(self, localdict):
        """
        @param contract_id: id of hr_contract to be tested
        @return: returns True if the given rule match the condition for the
        given contract. Return False otherwise.
        """
        self.ensure_one()
        if self.condition_select == 'none':
            return True
        elif self.condition_select == 'range':
            try:
                result = safe_eval(self.condition_range, localdict)
                return (self.condition_range_min <= result and result <=
                        self.condition_range_max or False)
            except:
                raise UserError(
                    _('Wrong range condition defined for '
                      'salary rule %s (%s).') % (
                        self.name, self.code))
        else:  # python code
            try:
                safe_eval(self.condition_python, localdict, mode='exec',
                          nocopy=True)
                return 'result' in localdict and localdict['result'] or False
            except:
                raise UserError(
                    _('Wrong python condition defined for '
                      'salary rule %s (%s).') % (
                        self.name, self.code))


class KredilyPayrollStructure(models.Model):
    """
    Salary structure used to defined
    - Basic
    - Allowances
    - Deductions
    """
    _name = 'kredily.payroll.structure'
    _description = 'Salary Structure'

    @api.model
    def _get_parent(self):
        """Function for return parent."""
        return self.env.ref('kredily.structure_base', False)

    name = fields.Char(required=True, string="Name",
                       help="Name for Payroll Structure")
    code = fields.Char(string='Reference', required=True,
                       help="Code for Payroll Structure")
    company_id = fields.Many2one(
        comodel_name='res.company', string='Company', required=True,
        help="Choose Company for Payroll Structure", copy=False,
        default=lambda self: self.env.company)
    note = fields.Text(string='Description',
                       help="Description for Payroll Structure")
    parent_id = fields.Many2one('kredily.payroll.structure',
                                string='Parent',
                                default=_get_parent,
                                help="Choose Payroll Structure")
    children_ids = fields.One2many('kredily.payroll.structure',
                                   'parent_id',
                                   string='Children', copy=True,
                                   help="Choose Payroll Structure")
    rule_ids = fields.Many2many('kredily.salary.rule',
                                'kredily_structure_salary_rule_rel',
                                'struct_id',
                                'rule_id', string='Salary Rules',
                                help="Choose Salary Rule")

    @api.constrains('parent_id')
    def _check_parent_id(self):
        """Function for check parent in Payroll Structure"""
        if not self._check_recursion():
            raise ValidationError(
                _('You cannot create a recursive salary structure.'))

    @api.returns('self', lambda value: value.id)
    def copy(self, default=None):
        """Function for return Payroll Structure"""
        self.ensure_one()
        default = dict(default or {}, code=_("%s (copy)") % (self.code))
        return super(KredilyPayrollStructure, self).copy(default)

    def get_all_rules(self):
        """
        @return: returns a list of tuple (id, sequence) of rules that are maybe
        to apply
        """
        all_rules = []
        for struct in self:
            all_rules += struct.rule_ids._recursive_search_of_rules()
        return all_rules

    def _get_parent_structure(self):
        """Function for getting Parent Structure"""
        parent = self.mapped('parent_id')
        if parent:
            parent = parent._get_parent_structure()
        return parent + self


class HrContractKredily(models.Model):
    _inherit = 'hr.contract'

    kredily_struct_id = fields.Many2one('kredily.payroll.structure', string='Kredily Salary Structure')

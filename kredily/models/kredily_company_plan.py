from odoo import models, fields, api


class KredilyCompanyPlan(models.Model):
    """Subscription plan record for a company, shown in Company Profile > My Plan.
    There is no payment integration: the CEO / HR admin records the plan here."""
    _name = 'kredily.company.plan'
    _description = 'Kredily Company Plan'
    _rec_name = 'plan'

    company_id = fields.Many2one('res.company', required=True, default=lambda self: self.env.company,
                                 ondelete='cascade', index=True)
    plan = fields.Selection([
        ('free', 'Free Forever'),
        ('professional', 'Professional'),
        ('enterprise', 'Enterprise'),
    ], string='Plan', default='enterprise', required=True)
    seats_total = fields.Integer(string='Seats Purchased', default=125)
    active_since = fields.Date(string='Active Since')
    valid_till = fields.Date(string='Valid Till')

    _sql_constraints = [
        ('company_unique', 'unique(company_id)', 'Each company has a single plan record.'),
    ]

    @api.model
    def get_for_company(self, company):
        """Return the plan record for a company, creating it on first use."""
        rec = self.sudo().search([('company_id', '=', company.id)], limit=1)
        if not rec:
            rec = self.sudo().create({'company_id': company.id})
        return rec

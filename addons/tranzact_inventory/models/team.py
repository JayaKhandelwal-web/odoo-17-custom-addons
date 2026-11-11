from odoo import models, fields, api


class TranzactTeam(models.Model):
    _name = 'tranzact.team'
    _description = 'TranZact Team'
    _order = 'name'

    name = fields.Char(string='Team Name', required=True)
    description = fields.Text(string='Description')
    member_ids = fields.Many2many(
        'res.users',
        'tranzact_team_user_rel',
        'team_id', 'user_id',
        string='Members',
        domain=[('share', '=', False), ('active', '=', True)],
    )
    member_count = fields.Integer(
        string='Users',
        compute='_compute_member_count',
        store=True,
    )

    @api.depends('member_ids')
    def _compute_member_count(self):
        for rec in self:
            rec.member_count = len(rec.member_ids)

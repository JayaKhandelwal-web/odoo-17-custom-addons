from odoo import api, fields, models


class TranzactLocation(models.Model):
    _name = 'tranzact.location'
    _description = 'TranZact Storage Location'
    _order = 'complete_name'

    name = fields.Char(string='Location Name', required=True)
    code = fields.Char(string='Location Code')
    description = fields.Text(string='Description')
    active = fields.Boolean(default=True)

    store_id = fields.Many2one('tranzact.store', string='Store', ondelete='set null')

    parent_id = fields.Many2one(
        'tranzact.location', string='Parent Location',
        index=True, ondelete='restrict'
    )
    child_ids = fields.One2many('tranzact.location', 'parent_id', string='Sub-locations')

    complete_name = fields.Char(
        string='Full Path', compute='_compute_complete_name', store=True, recursive=True
    )

    @api.depends('name', 'parent_id.complete_name')
    def _compute_complete_name(self):
        for loc in self:
            if loc.parent_id:
                loc.complete_name = f"{loc.parent_id.complete_name} / {loc.name}"
            else:
                loc.complete_name = loc.name

    def name_get(self):
        return [(rec.id, rec.complete_name or rec.name) for rec in self]

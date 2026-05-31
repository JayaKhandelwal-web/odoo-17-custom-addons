from odoo import models, fields, api

class TransportRoute(models.Model):
    _name = 'transport.route'
    _description = 'Transport Route'
    _inherit = ['mail.thread', 'mail.activity.mixin']

    name = fields.Char(string='Route Name', required=True, tracking=True)
    source = fields.Char(string='Source Location', required=True, tracking=True)
    destination = fields.Char(string='Destination Location', required=True, tracking=True)
    distance = fields.Float(string='Distance (km)', tracking=True)
    estimated_time = fields.Float(string='Est. Time (Hours)', tracking=True)
    stop_ids = fields.One2many('transport.route.stop', 'route_id', string='Route Stops')
    active = fields.Boolean(default=True)
    notes = fields.Text(string='Notes')

    @api.onchange('source', 'destination')
    def _onchange_locations(self):
        if self.source and self.destination:
            self.name = f"{self.source} to {self.destination}"

from odoo import models, fields, api

class TransportTripStop(models.Model):
    _name = 'transport.trip.stop'
    _description = 'Transport Trip Stop'
    _order = 'sequence'

    trip_id = fields.Many2one('transport.trip', string='Trip', ondelete='cascade', required=True)
    stop_id = fields.Many2one('transport.route.stop', string='Route Stop', required=True)
    sequence = fields.Integer(related='stop_id.sequence', store=True, readonly=True)
    name = fields.Char(related='stop_id.name', readonly=True)
    
    planned_arrival = fields.Datetime(string='Planned Arrival')
    actual_arrival = fields.Datetime(string='Actual Arrival')
    
    state = fields.Selection([
        ('pending', 'Pending'),
        ('arrived', 'Arrived'),
        ('skipped', 'Skipped')
    ], string='Status', default='pending')

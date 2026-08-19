from odoo import models, fields


class SimplyFleetTripIncome(models.Model):
    _name = 'simply.fleet.trip.income'
    _description = 'Vehicle Trip Income'
    _order = 'date desc'

    trip_id = fields.Many2one(
        'simply.fleet.trip',
        string='Trip',
        required=True,
        ondelete='cascade',
    )
    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Asset',
        required=True,
    )
    date = fields.Date(string='Date', required=True)
    invoice_number = fields.Char(string='Invoice #')
    billed_to = fields.Char(string='Billed To')
    description = fields.Char(string='Description', required=True)
    amount = fields.Float(string='Amount')
    is_paid = fields.Boolean(string='This income is paid')

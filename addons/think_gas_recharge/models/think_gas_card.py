# -*- coding: utf-8 -*-
from odoo import api, fields, models


class ThinkGasCard(models.Model):
    _name = 'think.gas.card'
    _description = 'Think Gas CNG Card'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _rec_name = 'card_number'
    _order = 'card_number'

    card_number = fields.Char(
        string='Card Number',
        required=True,
        tracking=True,
        copy=False,
    )
    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Vehicle',
        tracking=True,
        ondelete='set null',
    )
    vehicle_reg = fields.Char(
        string='Vehicle Reg No.',
        related='vehicle_id.name',
        store=True,
    )
    card_type = fields.Selection(
        selection=[('smart', 'Smart Card'), ('rfid', 'RFID Card')],
        string='Card Type',
        default='smart',
    )
    state = fields.Selection(
        selection=[('active', 'Active'), ('blocked', 'Blocked'), ('expired', 'Expired')],
        string='Status',
        default='active',
        tracking=True,
    )
    # Limits as shown on Think Gas portal
    txn_limit = fields.Float(string='Per Txn Limit (₹)', default=5000.0)
    daily_limit = fields.Float(string='Daily Limit (₹)', default=5000.0)
    monthly_limit = fields.Float(string='Monthly Limit (₹)', default=40000.0)

    # CCMS pool balance — same for all cards, auto-updated every 6 hours
    card_balance = fields.Float(
        string='CCMS Balance (₹)',
        digits=(10, 2),
        tracking=True,
        readonly=True,
        default=0.0,
    )
    balance_last_updated = fields.Datetime(
        string='Balance Synced At',
        readonly=True,
    )

    notes = fields.Text(string='Notes')

    _sql_constraints = [
        ('card_number_unique', 'UNIQUE(card_number)', 'This card number already exists.'),
    ]

    def name_get(self):
        result = []
        for rec in self:
            name = rec.card_number
            if rec.vehicle_id:
                name = '%s [%s]' % (rec.card_number, rec.vehicle_id.name)
            result.append((rec.id, name))
        return result

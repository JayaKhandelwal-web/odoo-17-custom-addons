from odoo import models, fields, api, _
from odoo.exceptions import UserError
from datetime import date


class SimplyFleetLogbookEntryWizard(models.TransientModel):
    _name = 'simply.fleet.logbook.entry.wizard'
    _description = 'Quick Add Logbook Entry'

    logbook_id = fields.Many2one(
        'simply.fleet.logbook',
        string='Logbook',
        required=True,
        readonly=True,
    )
    logbook_type = fields.Selection(
        related='logbook_id.logbook_type',
        string='Logbook Type',
        readonly=True,
    )
    date = fields.Date(
        string='Date',
        required=True,
        default=fields.Date.today,
    )

    # ── BUS fields ─────────────────────────────────────────────────
    running_km = fields.Float(string='Running K.M.', digits=(10, 1))
    total_trip = fields.Integer(string='Total Trip', default=0)

    # ── CAR fields ─────────────────────────────────────────────────
    driver_id = fields.Many2one('hr.employee', string='Driver')
    from_location = fields.Char(string='From')
    to_location = fields.Char(string='To')
    purpose = fields.Char(string='Purpose')
    start_km = fields.Float(string='Opening K.M.', digits=(10, 1))
    end_km = fields.Float(string='Closing K.M.', digits=(10, 1))

    # ── COMMON ─────────────────────────────────────────────────────
    remarks = fields.Char(string='Remarks')

    def action_add_entry(self):
        self.ensure_one()
        if not self.logbook_id:
            raise UserError(_("No logbook selected."))

        vals = {
            'logbook_id': self.logbook_id.id,
            'date': self.date,
            'remarks': self.remarks or '',
        }

        if self.logbook_id.logbook_type == 'bus':
            vals.update({
                'running_km': self.running_km,
                'total_trip': self.total_trip,
            })
        else:
            vals.update({
                'driver_id': self.driver_id.id if self.driver_id else False,
                'from_location': self.from_location or '',
                'to_location': self.to_location or '',
                'purpose': self.purpose or '',
                'start_km': self.start_km,
                'end_km': self.end_km,
            })

        # Update if date already exists, otherwise create
        existing = self.env['simply.fleet.logbook.line'].search([
            ('logbook_id', '=', self.logbook_id.id),
            ('date', '=', self.date),
        ], limit=1)
        if existing:
            existing.write(vals)
        else:
            self.env['simply.fleet.logbook.line'].create(vals)

        return {'type': 'ir.actions.act_window_close'}

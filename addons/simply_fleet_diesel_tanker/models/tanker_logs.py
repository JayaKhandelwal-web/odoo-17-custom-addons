from odoo import models, fields, api
from odoo.exceptions import UserError
from datetime import datetime

class SimplyFleetTankerRefill(models.Model):
    _name = 'simply.fleet.tanker.refill'
    _description = 'Diesel Tanker Refill'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'date desc'
    
    name = fields.Char(string='Reference', readonly=True, copy=False, default='New')
    tanker_id = fields.Many2one('simply.fleet.diesel.tanker', string='Tanker', required=True, ondelete='cascade')
    date = fields.Datetime(string='Refill Date', required=True, default=fields.Datetime.now)
    quantity_before_refill = fields.Float(string='Quantity Before Refill (Liters)', 
                                         readonly=True,
                                         help="Fuel level in the tanker before this refill")
    quantity = fields.Float(string='Refill Quantity (Liters)', required=True, help="Amount of fuel actually delivered by the pump in this refill")
    is_full_refill = fields.Boolean(
        string='Tank Filled to Full', default=False,
        help="Tick when the tanker was filled right up to its capacity. The tanker then shows as full "
             "and the difference between the balance space and the quantity delivered is noted as the gap.")
    balance_quantity = fields.Float(
        string='Balance to Fill (Liters)', readonly=True, copy=False,
        help="Free space in the tanker at the time of this refill (capacity minus the level before it)")
    gap_quantity = fields.Float(
        string='Gap (Liters)', compute='_compute_gap_quantity', store=True,
        help="Balance space that the delivered quantity did not cover. Only noted for a full-tank refill.")
    quantity_after_refill = fields.Float(string='Quantity After Refill (Liters)', compute='_compute_quantity_after_refill', store=True, help="Total fuel level after refill")
    vendor = fields.Char(string='Vendor')
    cost = fields.Float(string='Cost')
    notes = fields.Text(string='Notes')
    created_by = fields.Many2one('res.users', string='Created By', default=lambda self: self.env.user.id, readonly=True)
    attachment_ids = fields.Many2many('ir.attachment', string='Attachments')

    @api.onchange('tanker_id')
    def _onchange_tanker_id(self):
        """Update before quantity when tanker is selected (for form display only)"""
        if self.tanker_id:
            self.quantity_before_refill = self.tanker_id.current_fuel_level
        else:
            self.quantity_before_refill = 0.0

    @api.depends('is_full_refill', 'balance_quantity', 'quantity')
    def _compute_gap_quantity(self):
        for record in self:
            if record.is_full_refill:
                record.gap_quantity = max(record.balance_quantity - record.quantity, 0.0)
            else:
                record.gap_quantity = 0.0

    @api.depends('quantity_before_refill', 'quantity', 'is_full_refill', 'balance_quantity')
    def _compute_quantity_after_refill(self):
        for record in self:
            if record.is_full_refill:
                # filled right up to the top: before + the whole balance space
                record.quantity_after_refill = record.quantity_before_refill + record.balance_quantity
            else:
                record.quantity_after_refill = record.quantity_before_refill + record.quantity

    @staticmethod
    def _fmt_l(value):
        return ('%.2f' % value).rstrip('0').rstrip('.')

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            # Vendor and cost must be recorded for every new refill (older records may lack them).
            if not (vals.get('vendor') or '').strip():
                raise UserError("Vendor is required for a tanker refill.")
            if not (vals.get('cost') or 0) > 0:
                raise UserError("Cost is required for a tanker refill - please enter the amount paid.")
            if vals.get('name', 'New') == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('simply.fleet.tanker.refill') or 'New'

            tanker = self.env['simply.fleet.diesel.tanker'].browse(vals.get('tanker_id'))
            if tanker:
                current_level = tanker.current_fuel_level
                balance = max(tanker.capacity - current_level, 0.0)
                quantity = vals.get('quantity', 0)
                # The pump can never deliver more than the free space left in the tanker.
                if quantity > balance + 1e-6:
                    raise UserError(
                        "The refill quantity (%s L) cannot be more than the balance left to fill (%s L)."
                        % (self._fmt_l(quantity), self._fmt_l(balance)))
                vals['quantity_before_refill'] = current_level
                vals['balance_quantity'] = balance
                added = balance if vals.get('is_full_refill') else quantity
                tanker.write({'current_fuel_level': current_level + added})

        return super().create(vals_list)

    def write(self, vals):
        """Keep the tanker level in step when a refill is edited."""
        watched = {'quantity', 'is_full_refill', 'tanker_id'}
        if not (watched & set(vals)):
            return super().write(vals)
        before_state = {r.id: (r.tanker_id, r.quantity_after_refill - r.quantity_before_refill) for r in self}
        tanker_changed = 'tanker_id' in vals
        for record in self:
            if tanker_changed and vals['tanker_id'] != record.tanker_id.id:
                # fuel goes back to the old tanker; the refill is re-based on the new one
                new_tanker = self.env['simply.fleet.diesel.tanker'].browse(vals['tanker_id'])
                record.tanker_id.current_fuel_level -= before_state[record.id][1]
                vals = dict(vals,
                            quantity_before_refill=new_tanker.current_fuel_level,
                            balance_quantity=max(new_tanker.capacity - new_tanker.current_fuel_level, 0.0))
                before_state[record.id] = (new_tanker, 0.0)
        res = super().write(vals)
        for record in self:
            tanker, old_added = before_state[record.id]
            new_added = record.quantity_after_refill - record.quantity_before_refill
            if record.is_full_refill:
                space = record.balance_quantity
            else:
                space = max(record.balance_quantity, record.quantity)
            if record.quantity > space + 1e-6 and record.balance_quantity:
                raise UserError(
                    "The refill quantity (%s L) cannot be more than the balance left to fill (%s L)."
                    % (self._fmt_l(record.quantity), self._fmt_l(record.balance_quantity)))
            tanker.current_fuel_level += new_added - old_added
        return res

    def unlink(self):
        """Handle deletion of refill records: take the refilled fuel back out."""
        for record in self:
            if record.tanker_id:
                record.tanker_id.current_fuel_level -= (record.quantity_after_refill - record.quantity_before_refill)
        return super().unlink()

    def action_view_related_dispensing(self):
        """Show dispensing logs that occurred after this refill"""
        self.ensure_one()
        
        # Find next refill (if any)
        next_refill = self.env['simply.fleet.tanker.refill'].search([
            ('tanker_id', '=', self.tanker_id.id),
            ('date', '>', self.date)
        ], order='date asc', limit=1)
        
        # Create domain for dispensing logs
        domain = [
            ('tanker_id', '=', self.tanker_id.id),
            ('date', '>=', self.date)
        ]
        
        # If there's a next refill, only show dispensing logs up to that refill
        if next_refill:
            domain.append(('date', '<', next_refill.date))
            
        # Return action to view dispensing logs
        return {
            'name': f'Dispensing Logs After {self.name}',
            'type': 'ir.actions.act_window',
            'res_model': 'simply.fleet.tanker.dispensing',
            'view_mode': 'tree,form',
            'domain': domain,
            'context': {'create': False},
            'target': 'current',
        }


class SimplyFleetTankerDispensing(models.Model):
    _name = 'simply.fleet.tanker.dispensing'
    _description = 'Diesel Tanker Dispensing'
    _order = 'date desc'
    
    name = fields.Char(string='Reference', readonly=True, copy=False, default='New')
    tanker_id = fields.Many2one('simply.fleet.diesel.tanker', string='Tanker', required=True, ondelete='cascade')
    date = fields.Datetime(string='Dispensing Date', required=True, default=fields.Datetime.now)
    vehicle_id = fields.Many2one('simply.fleet.vehicle', string='Vehicle', required=True)
    quantity = fields.Float(string='Quantity (Liters)', required=True)
    odometer = fields.Float(string='Vehicle Odometer', required=True)
    notes = fields.Text(string='Notes')
    created_by = fields.Many2one('res.users', string='Created By', default=lambda self: self.env.user.id, readonly=True)
    fuel_log_id = fields.Many2one('simply.fleet.fuel.log', string='Related Fuel Log', readonly=True)
    
    # Add related refill field to easily filter dispensing logs by refill
    related_refill_id = fields.Many2one('simply.fleet.tanker.refill', string='Related Refill', 
                                        compute='_compute_related_refill', store=True)
    
    @api.depends('tanker_id', 'date')
    def _compute_related_refill(self):
        """Determine which refill this dispensing is related to"""
        for record in self:
            # Find the most recent refill before this dispensing
            refill = self.env['simply.fleet.tanker.refill'].search([
                ('tanker_id', '=', record.tanker_id.id),
                ('date', '<=', record.date)
            ], order='date desc', limit=1)
            
            record.related_refill_id = refill.id if refill else False
    
    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('simply.fleet.tanker.dispensing') or 'New'
                
            # Update the tanker's fuel level
            tanker = self.env['simply.fleet.diesel.tanker'].browse(vals.get('tanker_id'))
            quantity = vals.get('quantity', 0)
            
            if tanker:
                # Check if we have enough fuel
                if tanker.current_fuel_level < quantity:
                    raise UserError(f"Not enough fuel in tanker. Current level: {tanker.current_fuel_level} L")
                
                # Update tanker fuel level - this is now handled in the fuel_log create method
                # to avoid double reduction when created from a fuel log
                if not self.env.context.get('from_fuel_log'):
                    tanker.write({
                        'current_fuel_level': tanker.current_fuel_level - quantity
                    })
                
                # Create fuel log entry only if not created from a fuel log
                vehicle_id = vals.get('vehicle_id')
                if vehicle_id and not self.env.context.get('from_fuel_log'):
                    # Get previous odometer
                    vehicle = self.env['simply.fleet.vehicle'].browse(vehicle_id)
                    previous_log = self.env['simply.fleet.fuel.log'].search([
                        ('vehicle_id', '=', vehicle_id),
                        ('odometer', '!=', False)
                    ], order='datetime desc, id desc', limit=1)
                    
                    previous_odometer = previous_log.odometer if previous_log else vehicle.initial_odometer or 0.0
                    
                    # Create fuel log
                    fuel_log = self.env['simply.fleet.fuel.log'].with_context(from_dispensing=True).create({
                        'vehicle_id': vehicle_id,
                        # "Filled By" is left out so it defaults to the user creating this entry; the vehicle's
                        # assigned driver (if it has one) is recorded as the Driver of the fill-up.
                        'vehicle_driver_id': vehicle.driver_id.id or False,
                        'datetime': vals.get('date'),
                        'liters': quantity,
                        'odometer': vals.get('odometer'),
                        'previous_odometer': previous_odometer,
                        'price_per_liter': 0,  # Could be updated with actual price if needed
                        'total_amount': 0,      # Could be calculated based on price
                        'fuel_type': 'diesel',
                        'fill_type': 'full',
                        'station_type': 'diesel_tanker',
                        'notes': vals.get('notes', ''),
                        'diesel_tanker_id': tanker.id
                    })
                    
                    # Link fuel log to dispensing record
                    vals['fuel_log_id'] = fuel_log.id
                
        records = super().create(vals_list)
        # The fill-up made above was created first, so point it back at its dispensing entry
        # (internal link only - done with sudo so it is not treated as a user editing a saved fill-up).
        for rec in records:
            if rec.fuel_log_id and not rec.fuel_log_id.tanker_dispensing_id:
                rec.fuel_log_id.sudo().with_context(from_dispensing=True).write({'tanker_dispensing_id': rec.id})
        return records
    
    def write(self, vals):
        for record in self:
            # Handle quantity changes when not coming from fuel log
            if 'quantity' in vals and not self.env.context.get('from_fuel_log'):
                old_quantity = record.quantity
                new_quantity = vals.get('quantity')
                quantity_difference = new_quantity - old_quantity
                
                if quantity_difference != 0:
                    tanker = record.tanker_id
                    
                    # If increasing the amount (taking more fuel from tanker)
                    if quantity_difference > 0:
                        if tanker.current_fuel_level < quantity_difference:
                            raise UserError(f"Not enough fuel in tanker. Current level: {tanker.current_fuel_level} L, Additional needed: {quantity_difference} L")
                        tanker.current_fuel_level -= quantity_difference
                    # If decreasing the amount (returning fuel to tanker)
                    else:
                        tanker.current_fuel_level -= quantity_difference  # Negative difference means adding back
                        
                    # Update the related fuel log if it exists
                    if record.fuel_log_id:
                        # internal sync of the linked fill-up (sudo: a user editing a dispensing entry is not
                        # editing a saved fill-up by hand)
                        record.fuel_log_id.sudo().with_context(from_dispensing=True).write({
                            'liters': new_quantity
                        })
                        
        return super().write(vals)

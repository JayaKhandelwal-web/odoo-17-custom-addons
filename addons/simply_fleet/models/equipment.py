from odoo import models, fields, api


class EquipmentVehicleLink(models.Model):
    _name = 'simply.fleet.equipment.vehicle.link'
    _description = 'Equipment-Vehicle Link History'
    _order = 'start_date desc'

    equipment_id = fields.Many2one('simply.fleet.equipment', required=True, ondelete='cascade')
    vehicle_id = fields.Many2one('simply.fleet.vehicle', required=True, ondelete='cascade')
    start_date = fields.Datetime(default=fields.Datetime.now, required=True)
    end_date = fields.Datetime()
    linked_by = fields.Many2one('res.users', default=lambda self: self.env.user)


class EquipmentType(models.Model):
    _name = 'simply.fleet.equipment.type'
    _description = 'Small Equipment Type'
    _order = 'name'

    name = fields.Char(string='Type Name', required=True)
    code = fields.Char(string='Code')
    description = fields.Text(string='Description')
    active = fields.Boolean(default=True)

    _sql_constraints = [
        ('code_uniq', 'unique (code)', 'Equipment Type Code must be unique!')
    ]


class Equipment(models.Model):
    _name = 'simply.fleet.equipment'
    _description = 'Small Equipment'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'name'

    name = fields.Char(string='Equipment Name', required=True, tracking=True)
    image_1920 = fields.Image(string='Photo', max_width=1920, max_height=1920)
    equipment_type_id = fields.Many2one(
        'simply.fleet.equipment.type',
        string='Equipment Type',
        required=True,
        tracking=True,
        help='Type of the equipment'
    )
    brand = fields.Char(string='Brand', tracking=True)
    model = fields.Char(string='Model', tracking=True)
    year = fields.Integer(string='Year')
    license_number = fields.Char(string='License #', tracking=True)
    serial_number = fields.Char(string='VIN / Serial #', tracking=True)
    primary_meter = fields.Selection([
        ('km', 'Kilometers'),
        ('miles', 'Miles'),
        ('hours', 'Hours'),
    ], string='Primary Meter', default='km', tracking=True)
    group_id = fields.Many2one(
        'simply.fleet.vehicle.group',
        string='Group',
        tracking=True,
        help='Fleet group this equipment belongs to (shared with Vehicles)'
    )
    linked_vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Linked Vehicle',
        tracking=True,
        help='Vehicle this equipment is attached to or associated with'
    )
    purchase_price = fields.Float(string='Purchase Price', tracking=True)
    assigned_user_ids = fields.Many2many(
        'res.users',
        'simply_fleet_equipment_assigned_user_rel',
        'equipment_id',
        'user_id',
        string='Assigned Users',
        help='Users who have access to this equipment'
    )
    active = fields.Boolean(default=True)
    state = fields.Selection([
        ('active', 'Active'),
        ('maintenance', 'In Maintenance'),
        ('inactive', 'Inactive')
    ], string='Status', default='active', tracking=True)
    notes = fields.Text(string='Notes')

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        records.filtered('group_id')._sf_sync_group_users()
        for equipment, vals in zip(records, vals_list):
            if vals.get('linked_vehicle_id'):
                self.env['simply.fleet.equipment.vehicle.link'].create({
                    'equipment_id': equipment.id,
                    'vehicle_id': vals['linked_vehicle_id'],
                })
        return records

    def write(self, vals):
        if 'linked_vehicle_id' in vals:
            LinkHistory = self.env['simply.fleet.equipment.vehicle.link']
            new_vehicle_id = vals['linked_vehicle_id']
            for equipment in self:
                old_vehicle_id = equipment.linked_vehicle_id.id
                if old_vehicle_id != new_vehicle_id:
                    if old_vehicle_id:
                        open_link = LinkHistory.search([
                            ('equipment_id', '=', equipment.id),
                            ('vehicle_id', '=', old_vehicle_id),
                            ('end_date', '=', False),
                        ], limit=1)
                        if open_link:
                            open_link.end_date = fields.Datetime.now()
                    if new_vehicle_id:
                        LinkHistory.create({
                            'equipment_id': equipment.id,
                            'vehicle_id': new_vehicle_id,
                        })
        result = super().write(vals)
        if 'group_id' in vals:
            self.filtered('group_id')._sf_sync_group_users()
        return result

    def _sf_sync_group_users(self):
        """Users assigned to a whole group also get every asset that is (or
        later becomes) part of that group."""
        for rec in self:
            users = rec.group_id.assigned_user_ids
            missing = users - rec.assigned_user_ids
            if missing:
                rec.sudo().write({'assigned_user_ids': [(4, u.id) for u in missing]})


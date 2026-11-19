from odoo import models, fields, api
from odoo.exceptions import UserError


class KredilyAssetCategory(models.Model):
    _name = 'kredily.asset.category'
    _description = 'Kredily Asset Category'
    _order = 'name'

    name = fields.Char(string='Category', required=True)
    active = fields.Boolean(default=True)
    asset_count = fields.Integer(string='Assets', compute='_compute_asset_count')

    def _compute_asset_count(self):
        for cat in self:
            cat.asset_count = self.env['kredily.asset'].search_count([('category_id', '=', cat.id)])


class KredilyAsset(models.Model):
    _name = 'kredily.asset'
    _description = 'Kredily Company Asset'
    _order = 'id desc'

    name = fields.Char(string='Asset Name', required=True)
    category_id = fields.Many2one('kredily.asset.category', string='Category', required=True)
    serial_number = fields.Char(string='Serial Number', required=True, index=True)
    purchase_cost = fields.Float(string='Purchase Cost (₹)', default=0.0)
    purchase_date = fields.Date(string='Purchase Date')
    warranty_until = fields.Date(string='Warranty Until')
    condition = fields.Selection([
        ('new', 'New'), ('good', 'Good'), ('fair', 'Fair'), ('poor', 'Poor'),
    ], string='Condition', default='good')
    location = fields.Char(string='Location')
    status = fields.Selection([
        ('available', 'Available'), ('assigned', 'Assigned'),
        ('in_repair', 'In Repair'), ('retired', 'Retired'),
    ], string='Status', default='available', required=True, index=True)
    employee_id = fields.Many2one('hr.employee', string='Assigned To')
    assigned_date = fields.Date(string='Assigned On')
    history_ids = fields.One2many('kredily.asset.history', 'asset_id', string='History')
    book_value = fields.Float(string='Book Value (₹)', compute='_compute_book_value', store=True)

    _sql_constraints = [
        ('serial_unique', 'unique(serial_number)', 'This serial number is already registered.'),
    ]

    @api.depends('purchase_cost', 'status')
    def _compute_book_value(self):
        for asset in self:
            asset.book_value = 0.0 if asset.status == 'retired' else asset.purchase_cost

    def _log(self, action, employee=False):
        self.env['kredily.asset.history'].create({
            'asset_id': self.id, 'action': action,
            'employee_id': employee.id if employee else False,
            'date': fields.Date.context_today(self), 'user_id': self.env.user.id,
        })

    def action_assign(self, employee):
        self.ensure_one()
        if self.status == 'retired':
            raise UserError('A retired asset cannot be assigned.')
        if self.status == 'in_repair':
            raise UserError('Finish the repair before assigning this asset.')
        if self.status == 'assigned':
            raise UserError('This asset is already assigned to %s. Return it first.' % self.employee_id.name)
        self.write({'status': 'assigned', 'employee_id': employee.id,
                    'assigned_date': fields.Date.context_today(self)})
        self._log('Assigned', employee)

    def action_open_assign(self):
        self.ensure_one()
        return {
            'type': 'ir.actions.act_window', 'res_model': 'kredily.asset.assign.wizard',
            'view_mode': 'form', 'target': 'new', 'context': {'default_asset_id': self.id},
        }

    def action_return(self):
        self.ensure_one()
        if self.status != 'assigned':
            raise UserError('Only an assigned asset can be returned.')
        previous = self.employee_id
        self.write({'status': 'available', 'employee_id': False, 'assigned_date': False})
        self._log('Returned', previous)

    def action_repair(self):
        self.ensure_one()
        if self.status == 'retired':
            raise UserError('A retired asset cannot go to repair.')
        self.write({'status': 'in_repair', 'employee_id': False, 'assigned_date': False})
        self._log('Sent to repair')

    def action_repaired(self):
        self.ensure_one()
        if self.status != 'in_repair':
            raise UserError('Only an asset in repair can be marked repaired.')
        self.write({'status': 'available'})
        self._log('Repaired')

    def action_retire(self):
        self.ensure_one()
        if self.status == 'assigned':
            raise UserError('Return the asset before retiring it.')
        self.write({'status': 'retired'})
        self._log('Retired')


class KredilyAssetHistory(models.Model):
    _name = 'kredily.asset.history'
    _description = 'Kredily Asset History'
    _order = 'id desc'

    asset_id = fields.Many2one('kredily.asset', required=True, ondelete='cascade', index=True)
    action = fields.Char(string='Action', required=True)
    employee_id = fields.Many2one('hr.employee', string='Employee')
    date = fields.Date(string='Date')
    user_id = fields.Many2one('res.users', string='By')


class KredilyAssetRequest(models.Model):
    _name = 'kredily.asset.request'
    _description = 'Kredily Asset Request'
    _order = 'id desc'

    employee_id = fields.Many2one('hr.employee', required=True)
    category_id = fields.Many2one('kredily.asset.category', string='Category', required=True)
    reason = fields.Char(string='Reason')
    request_date = fields.Date(default=fields.Date.context_today)
    state = fields.Selection([
        ('pending', 'Pending'), ('approved', 'Approved'), ('rejected', 'Rejected'),
    ], default='pending', required=True)
    asset_id = fields.Many2one('kredily.asset', string='Asset Given')

    def action_approve(self):
        for req in self:
            if req.state != 'pending':
                raise UserError('Only a pending request can be approved.')
            asset = self.env['kredily.asset'].search([
                ('category_id', '=', req.category_id.id), ('status', '=', 'available')], limit=1)
            if not asset:
                raise UserError('No %s is available. Add one to the register first.' % req.category_id.name)
            asset.action_assign(req.employee_id)
            req.write({'state': 'approved', 'asset_id': asset.id})

    def action_reject(self):
        self.write({'state': 'rejected'})


class KredilyAssetAssignWizard(models.TransientModel):
    _name = 'kredily.asset.assign.wizard'
    _description = 'Assign Asset'

    asset_id = fields.Many2one('kredily.asset', required=True)
    employee_id = fields.Many2one('hr.employee', string='Assign To', required=True)

    def action_confirm(self):
        self.ensure_one()
        self.asset_id.action_assign(self.employee_id)
        return {'type': 'ir.actions.act_window_close'}

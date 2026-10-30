from odoo import models, fields, api


class TranzactItemApproval(models.Model):
    _name = 'tranzact.item.approval'
    _description = 'TranZact Inventory Approval'
    _order = 'approval_id desc'

    approval_id = fields.Char(string='Approval ID', required=True, copy=False, readonly=True, default='New')
    document_type = fields.Char(string='Document Type')
    document_number = fields.Char(string='Document Number')
    document_action = fields.Char(string='Document Action', default='Document Created')
    approval_status = fields.Selection([
        ('approved', 'Approved'),
        ('pending', 'Pending'),
        ('rejected', 'Rejected'),
    ], string='Approval Status', default='pending')
    created_by = fields.Many2one('res.users', string='Created By', default=lambda self: self.env.user)
    date = fields.Date(string='Date', default=fields.Date.today)
    action_by = fields.Many2one('res.users', string='Action By')
    action_date = fields.Date(string='Action Date')
    barcode_added = fields.Boolean(string='Barcode Added', default=False)

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('approval_id', 'New') == 'New':
                last = self.search([], order='id desc', limit=1)
                if last and last.approval_id and last.approval_id.startswith('IAP'):
                    try:
                        num = int(last.approval_id[3:]) + 1
                    except ValueError:
                        num = 1
                else:
                    num = 1
                vals['approval_id'] = 'IAP%05d' % num
        return super().create(vals_list)

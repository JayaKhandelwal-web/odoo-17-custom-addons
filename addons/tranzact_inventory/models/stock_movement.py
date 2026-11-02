from odoo import api, fields, models

MOVEMENT_TYPE_PREFIX = {
    'manual_adjustment': 'MAJ',
    'stock_transfer': 'STF',
    'physical_stock_reconciliation': 'PSR',
}


class TranzactStockMovement(models.Model):
    _name = 'tranzact.stock.movement'
    _description = 'TranZact Stock Movement'
    _order = 'date desc, id desc'

    name = fields.Char(string='Document Number', required=True, copy=False,
                       readonly=True, default='New', index=True)
    from_store_id = fields.Many2one('tranzact.store', string='From Store')
    to_store_id = fields.Many2one('tranzact.store', string='To Store')
    item_count = fields.Integer(string='Number of Items', default=0)
    date = fields.Date(string='Date', default=fields.Date.today)
    user_id = fields.Many2one('res.users', string='User',
                              default=lambda self: self.env.user)
    movement_type = fields.Selection([
        ('manual_adjustment', 'Manual Adjustment'),
        ('stock_transfer', 'Stock Transfer'),
        ('physical_stock_reconciliation', 'Physical Stock Reconciliation'),
    ], string='Movement Type', default='manual_adjustment')
    status = fields.Selection([
        ('approved', 'Approved'),
        ('pending', 'Pending'),
        ('rejected', 'Rejected'),
    ], string='Status', default='pending')

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                mv_type = vals.get('movement_type', 'manual_adjustment')
                prefix = MOVEMENT_TYPE_PREFIX.get(mv_type, 'MOV')
                last = self.search([('name', 'like', prefix)], order='id desc', limit=1)
                num = 1
                if last and last.name and last.name.startswith(prefix):
                    try:
                        num = int(last.name[len(prefix):]) + 1
                    except ValueError:
                        num = 1
                vals['name'] = f'{prefix}{str(num).zfill(5)}'
        return super().create(vals_list)

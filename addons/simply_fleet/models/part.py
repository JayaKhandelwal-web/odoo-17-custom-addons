from odoo import models, fields, api


class SimplyFleetPartBatch(models.Model):
    _name = 'simply.fleet.part.batch'
    _description = 'Part Batch'
    _order = 'id'

    product_id = fields.Many2one('product.product', string='Part', required=True, ondelete='cascade')
    name = fields.Char(string='Batch ID')
    location = fields.Char(string='Warehouse Location')
    store_room = fields.Char(string='Store Room')
    rack_no = fields.Char(string='Rack #')
    vendor = fields.Char(string='Vendor')
    quantity = fields.Float(string='Available Quantity', default=0)
    purchase_quantity = fields.Float(string='Purchase Quantity', default=0)
    cost_per_unit = fields.Float(string='Cost/unit', default=0)
    purchase_cost = fields.Float(string='Purchase Cost', default=0)
    discount = fields.Float(string='Discount', default=0)
    tax = fields.Float(string='Tax', default=0)
    purchase_date = fields.Date(string='Purchase Date')
    comments = fields.Text(string='Comments')
    custom_field_ids = fields.One2many('simply.fleet.part.batch.field', 'batch_id', string='Custom Fields')
    txn_ids = fields.One2many('simply.fleet.part.qty.txn', 'batch_id', string='Quantity Transactions')

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for rec in records:
            if rec.purchase_quantity:
                self.env['simply.fleet.part.qty.txn'].create({
                    'batch_id': rec.id,
                    'change_qty': rec.purchase_quantity,
                    'reason': 'purchased',
                    'date': rec.purchase_date or fields.Date.context_today(self),
                    'notes': 'New batch purchased',
                })
        return records


class SimplyFleetPartBatchField(models.Model):
    _name = 'simply.fleet.part.batch.field'
    _description = 'Part Batch Custom Field'

    batch_id = fields.Many2one('simply.fleet.part.batch', required=True, ondelete='cascade')
    title = fields.Char(string='Detail Title')
    detail = fields.Char(string='Detail')


class SimplyFleetPartQtyTxn(models.Model):
    _name = 'simply.fleet.part.qty.txn'
    _description = 'Part Quantity Transaction'
    _order = 'date desc, id desc'

    batch_id = fields.Many2one('simply.fleet.part.batch', required=True, ondelete='cascade')
    product_id = fields.Many2one('product.product', related='batch_id.product_id', store=True, string='Part')
    batch_name = fields.Char(related='batch_id.name', store=True, string='Batch ID')
    location = fields.Char(related='batch_id.location', store=True, string='Location')
    vendor = fields.Char(related='batch_id.vendor', store=True, string='Vendor')
    cost_per_unit = fields.Float(related='batch_id.cost_per_unit', store=True)
    balance_quantity = fields.Float(related='batch_id.quantity', store=True, string='Balance Quantity')
    change_qty = fields.Float(string='Quantity Change')
    reason = fields.Selection([
        ('purchased', 'Purchased'),
        ('consumed', 'Consumed'),
        ('damaged', 'Damaged'),
        ('stolen', 'Stolen'),
        ('returned', 'Returned'),
        ('sold', 'Sold'),
        ('correction', 'Stock Reconciliation'),
    ], string='Reason for Quantity Change')
    notes = fields.Text(string='Notes')
    date = fields.Date(string='Date', default=fields.Date.context_today)


class ProductProductPartFields(models.Model):
    _inherit = 'product.product'

    sf_batch_ids = fields.One2many('simply.fleet.part.batch', 'product_id', string='Batches')
    sf_quantity = fields.Float(string='Quantity', compute='_compute_sf_rollup', store=True)
    sf_avg_cost_per_unit = fields.Float(string='Avg. Cost/unit', compute='_compute_sf_rollup', store=True)
    sf_warehouse_location = fields.Char(string='Warehouse Location', compute='_compute_sf_rollup', store=True)
    sf_location_count = fields.Integer(string='Location Count', compute='_compute_sf_rollup', store=True)
    sf_last_purchase_date = fields.Date(string='Last Purchase Date', compute='_compute_sf_rollup', store=True)
    sf_vendor = fields.Char(string='Vendor', compute='_compute_sf_rollup', store=True)
    sf_assigned_vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Assigned Assets',
    )

    @api.depends('sf_batch_ids.quantity', 'sf_batch_ids.cost_per_unit', 'sf_batch_ids.location', 'sf_batch_ids.vendor', 'sf_batch_ids.purchase_date')
    def _compute_sf_rollup(self):
        for rec in self:
            batches = rec.sf_batch_ids
            total_qty = sum(batches.mapped('quantity'))
            rec.sf_quantity = total_qty
            if total_qty:
                total_cost = sum(b.quantity * b.cost_per_unit for b in batches)
                rec.sf_avg_cost_per_unit = total_cost / total_qty
            else:
                rec.sf_avg_cost_per_unit = 0
            locations = sorted(set(batches.filtered(lambda b: b.location).mapped('location')))
            rec.sf_location_count = len(locations)
            rec.sf_warehouse_location = locations[0] if len(locations) == 1 else False
            vendors = sorted(set(batches.filtered(lambda b: b.vendor).mapped('vendor')))
            rec.sf_vendor = vendors[0] if len(vendors) == 1 else False
            dates = [d for d in batches.mapped('purchase_date') if d]
            rec.sf_last_purchase_date = max(dates) if dates else False

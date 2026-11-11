from odoo import models, fields, api
from datetime import date


class TranzactDocument(models.Model):
    _name = 'tranzact.document'
    _description = 'TranZact Sales & Purchase Document'
    _order = 'write_date desc, id desc'

    name = fields.Char(string='Document Number', readonly=True, copy=False)
    company_id = fields.Many2one('tranzact.network.company', string='Company', required=True, ondelete='restrict')
    transaction_type = fields.Selection([
        ('sales_order', 'Sales Order'),
        ('purchase_order', 'Purchase Order'),
        ('sales_invoice', 'Sales Invoice'),
        ('purchase_invoice', 'Purchase Invoice'),
        ('sales_return', 'Sales Return'),
        ('purchase_return', 'Purchase Return'),
        ('delivery_challan', 'Delivery Challan'),
        ('proforma_invoice', 'Proforma Invoice'),
        ('quotation', 'Quotation'),
    ], string='Transaction Type', required=True, default='sales_order')
    transaction_details = fields.Char(string='Transaction Details')
    invoice_status = fields.Selection([
        ('invoice_created', 'Invoice Created'),
        ('invoice_pending', 'Invoice Pending'),
        ('no_invoice', 'No Invoice'),
        ('cancelled', 'Cancelled'),
    ], string='Invoice Status', default='invoice_pending')
    goods_status = fields.Selection([
        ('pending', 'Pending'),
        ('dispatched', 'Dispatched'),
        ('received', 'Received'),
        ('not_received', 'Not Received'),
        ('cancelled', 'Cancelled'),
    ], string='Goods Status', default='pending')
    status = fields.Selection([
        ('live', 'Live'),
        ('draft', 'Draft'),
        ('cancelled', 'Cancelled'),
    ], string='Transaction Status', default='live')
    total_amount = fields.Float(string='Total Amount', default=0.0)
    notes = fields.Text(string='Notes')
    active = fields.Boolean(default=True)
    write_date = fields.Datetime(string='Last Modified', readonly=True)

    # Extended fields for full document form
    title = fields.Char(string='Title')
    document_date = fields.Date(string='Document Date', default=fields.Date.today)
    delivery_date = fields.Date(string='Delivery Date')
    oc_number = fields.Char(string='OC Number')
    oc_date = fields.Date(string='OC Date')
    indent_number = fields.Char(string='Indent Number')
    indent_date = fields.Date(string='Indent Date')
    payment_term_id = fields.Many2one('tranzact.payment.term', string='Payment Term')
    store_id = fields.Many2one('tranzact.store', string='Store')
    kind_attention = fields.Text(string='Kind Attention')
    place_of_supply_city = fields.Char(string='Place of Supply City')
    place_of_supply_state = fields.Char(string='Place of Supply State')
    place_of_supply_country = fields.Char(string='Place of Supply Country', default='India')
    additional_discount = fields.Float(string='Additional Discount', default=0.0)
    advance_to_pay = fields.Float(string='Advance to Pay', default=0.0)
    line_ids = fields.One2many('tranzact.document.line', 'document_id', string='Line Items')

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if not vals.get('name'):
                vals['name'] = self._generate_document_number(vals.get('transaction_type', 'sales_order'))
        return super().create(vals_list)

    def _generate_document_number(self, transaction_type):
        prefix_map = {
            'sales_order': ('SO', 'SO'),
            'purchase_order': ('PO', 'PO'),
            'sales_invoice': ('INV', 'TXIN'),
            'purchase_invoice': ('PINV', 'TXIN'),
            'sales_return': ('SR', 'SR'),
            'purchase_return': ('PR', 'PR'),
            'delivery_challan': ('DC', 'DC'),
            'proforma_invoice': ('PI', 'PI'),
            'quotation': ('QT', 'QT'),
        }
        seq_prefix, doc_prefix = prefix_map.get(transaction_type, ('DOC', 'DOC'))
        last = self.search([('name', 'like', doc_prefix + '%')], order='id desc', limit=1)
        if last and last.name:
            try:
                num = int(last.name.split(doc_prefix)[-1]) + 1
            except Exception:
                num = 1
        else:
            num = 1
        return f'{doc_prefix}{num:05d}'


class TranzactDocumentLine(models.Model):
    _name = 'tranzact.document.line'
    _description = 'TranZact Document Line Item'
    _order = 'sequence, id'

    document_id = fields.Many2one('tranzact.document', string='Document', ondelete='cascade', required=True)
    sequence = fields.Integer(string='Sequence', default=10)
    item_id = fields.Many2one('tranzact.item', string='Item')
    item_name = fields.Char(string='Item Name')
    description = fields.Char(string='Description')
    hsn_sac_code = fields.Char(string='HSN/SAC Code')
    quantity = fields.Float(string='Quantity', default=1.0)
    unit = fields.Char(string='Unit')
    current_stock = fields.Float(string='Current Stock', default=0.0)
    price = fields.Float(string='Price', default=0.0)
    tax_percent = fields.Float(string='Tax %', default=0.0)
    total_before_tax = fields.Float(string='Total Before Tax', compute='_compute_total', store=True)

    @api.depends('quantity', 'price')
    def _compute_total(self):
        for line in self:
            line.total_before_tax = line.quantity * line.price

from odoo import api, fields, models


class TranzactDocumentSeries(models.Model):
    _name = 'tranzact.document.series'
    _description = 'TranZact Document Number Series'
    _order = 'document_type, sequence, id'

    document_type = fields.Selection([
        ('purchase_order',                'Purchase Order'),
        ('service_order',                 'Service Order'),
        ('order_confirmation',            'Order Confirmation'),
        ('service_confirmation',          'Service Confirmation'),
        ('invoice',                       'Invoice'),
        ('sales_quotation',               'Sales Quotation'),
        ('inward_document',               'Inward Document'),
        ('grn_quality_report',            'GRN / Quality Report'),
        ('challan',                       'Challan'),
        ('proforma',                      'Proforma Invoice'),
        ('credit_note',                   'Credit Note'),
        ('debit_note',                    'Debit Note'),
        ('advance_receipt_voucher',       'Advance Receipt Voucher'),
        ('purchase_return_challan',       'Purchase Return Challan'),
        ('request_for_quotation',         'Request for Quotation'),
        ('indent',                        'Indent'),
        ('payment_voucher',               'Payment Voucher'),
        ('receipt_voucher',               'Receipt Voucher'),
        ('product',                       'Product'),
        ('inventory_document_approval',   'Inventory Document Approval'),
        ('manual_adjustment',             'Manual Adjustment'),
        ('physical_stock_reconciliation', 'Physical Stock Reconciliation'),
        ('bill_of_material',              'Bill of Material'),
        ('process',                       'Process'),
        ('test_certificate',              'Test Certificate'),
        ('barcode_item_in',               'Barcode Item In'),
        ('barcode_item_out',              'Barcode Item Out'),
        ('stock_transfer',                'Stock Transfer'),
        ('sales_enquiry',                 'Sales Enquiry'),
        ('sales_return',                  'Sales Return'),
    ], required=True, string='Document Type')

    name      = fields.Char(string='Series Name', required=True)
    prefix    = fields.Char(string='Prefix / Template', required=True)
    next_number = fields.Integer(string='Next Number', default=1)
    padding   = fields.Integer(string='Padding (digits)', default=5)
    reset_type = fields.Selection([
        ('never',   'Never'),
        ('yearly',  'Yearly'),
        ('monthly', 'Monthly'),
    ], string='Reset Type', default='never')
    is_auto   = fields.Boolean(string='Auto Numbering', default=True)
    sequence  = fields.Integer(default=10)

    @api.depends('prefix', 'next_number', 'padding')
    def _compute_next_doc_number(self):
        for rec in self:
            rec.next_doc_number = f"{rec.prefix or ''}{str(rec.next_number).zfill(rec.padding or 5)}"

    next_doc_number = fields.Char(
        string='Next Document Number',
        compute='_compute_next_doc_number',
        store=False,
    )

    def get_next_number_and_increment(self):
        """Return the next document number string and increment the counter."""
        self.ensure_one()
        num = f"{self.prefix or ''}{str(self.next_number).zfill(self.padding or 5)}"
        self.next_number += 1
        return num

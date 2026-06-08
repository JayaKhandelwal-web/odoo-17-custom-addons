# -*- coding: utf-8 -*-
from odoo import models, fields, api


class TaxInvoice(models.Model):
    _name = 'tax.invoice'
    _description = 'Tax Invoice'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'id desc'

    # ── Reference ──────────────────────────────────────────────
    name = fields.Char(
        string='Invoice No.', required=True, copy=False,
        readonly=True, default='New', tracking=True)
    invoice_date = fields.Date(
        string='Dated', required=True,
        default=fields.Date.context_today, tracking=True)
    delivery_note = fields.Char(string='Delivery Note')
    reference_no = fields.Char(string='Reference No.')
    reference_date = fields.Date(string='Reference Date')
    other_references = fields.Char(string='Other References')
    due_date = fields.Date(string='Due Date')

    # ── Buyer's Order Info ─────────────────────────────────────
    buyer_order_no = fields.Char(string="Buyer's Order No.")
    buyer_order_date = fields.Date(string="Buyer's Order Dated")
    dispatch_doc_no = fields.Char(string='Dispatch Doc No.')
    delivery_note_date = fields.Date(string='Delivery Note Date')
    dispatched_through = fields.Char(string='Dispatched Through')
    destination = fields.Char(string='Destination')

    # ── Seller / Supplier ──────────────────────────────────────
    seller_name = fields.Char(string='Seller Name', required=True, default='Annapurna Tour & Travels')
    seller_address = fields.Text(string='Seller Address', default='Kalpana Nagar')
    seller_gstin = fields.Char(string='GSTIN/UIN', default='23ABXFA4396D126')
    seller_state_name = fields.Char(string='State Name', default='Madhya Pradesh')
    seller_state_code = fields.Char(string='State Code', default='23')
    seller_cin = fields.Char(string='CIN')
    seller_pan = fields.Char(string='PAN', default='ABA.2823')
    seller_email = fields.Char(string='E-Mail', default='info@annapurnatravels.co.in')

    # ── Consignee (Ship To) ────────────────────────────────────
    consignee_name = fields.Char(string='Consignee Name')
    consignee_address = fields.Text(string='Consignee Address')
    consignee_gstin = fields.Char(string='Consignee GSTIN/UIN')
    consignee_pan = fields.Char(string='Consignee PAN/IT No.')
    consignee_state = fields.Char(string='Consignee State')

    # ── Buyer (Bill To) ────────────────────────────────────────
    buyer_name = fields.Char(string='Buyer Name', required=True)
    buyer_address = fields.Text(string='Buyer Address')
    buyer_gstin = fields.Char(string='Buyer GSTIN/UIN')
    buyer_pan = fields.Char(string='Buyer PAN/IT No.')
    buyer_state = fields.Char(string='Buyer State')

    # ── Line Items ─────────────────────────────────────────────
    line_ids = fields.One2many(
        'tax.invoice.line', 'invoice_id', string='Service Lines')

    # ── GST ────────────────────────────────────────────────────
    gst_type = fields.Selection([
        ('igst', 'IGST (Inter-State)'),
        ('cgst_sgst', 'CGST + SGST (Intra-State)'),
    ], string='GST Type', default='cgst_sgst', required=True, tracking=True)

    cgst_rate = fields.Float(string='CGST Rate (%)', default=9.0)
    sgst_rate = fields.Float(string='SGST Rate (%)', default=9.0)
    igst_rate = fields.Float(string='IGST Rate (%)', default=18.0)

    # ── Computed Totals ────────────────────────────────────────
    taxable_value = fields.Float(
        string='Taxable Value', compute='_compute_totals', store=True)
    cgst_amount = fields.Float(
        string='CGST Amount', compute='_compute_totals', store=True)
    sgst_amount = fields.Float(
        string='SGST Amount', compute='_compute_totals', store=True)
    igst_amount = fields.Float(
        string='IGST Amount', compute='_compute_totals', store=True)
    total_tax = fields.Float(
        string='Total Tax', compute='_compute_totals', store=True)
    round_off = fields.Float(
        string='Round Off', compute='_compute_totals', store=True)
    grand_total = fields.Float(
        string='Total (₹)', compute='_compute_totals', store=True)
    grand_total_words = fields.Char(
        string='Amount Chargeable (in words)',
        compute='_compute_totals', store=True)
    tax_amount_words = fields.Char(
        string='Tax Amount (in words)',
        compute='_compute_totals', store=True)

    # ── Bank Details ───────────────────────────────────────────
    bank_account_holder = fields.Char(
        string="A/c Holder's Name")
    bank_name = fields.Char(string='Bank Name')
    bank_account_no = fields.Char(string='A/c No.')
    bank_branch_ifsc = fields.Char(string='Branch & IFS Code')
    bank_swift = fields.Char(string='SWIFT Code')
    company_pan = fields.Char(string="Company's PAN")

    # ── Sign-off ───────────────────────────────────────────────
    authorised_signatory = fields.Char(string='Authorised Signatory')

    # ── Status ─────────────────────────────────────────────────
    state = fields.Selection([
        ('draft', 'Draft'),
        ('confirmed', 'Confirmed'),
        ('paid', 'Paid'),
        ('cancelled', 'Cancelled'),
    ], string='Status', default='draft', tracking=True)

    # ── Sequence ───────────────────────────────────────────────
    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = (
                    self.env['ir.sequence'].next_by_code('tax.invoice') or 'New')
        return super().create(vals_list)

    # ── Compute ────────────────────────────────────────────────
    @api.depends('line_ids.amount', 'gst_type',
                 'cgst_rate', 'sgst_rate', 'igst_rate')
    def _compute_totals(self):
        for rec in self:
            taxable = sum(rec.line_ids.mapped('amount'))
            if rec.gst_type == 'igst':
                igst = round(taxable * rec.igst_rate / 100, 2)
                cgst = sgst = 0.0
                tax_total = igst
            else:
                cgst = round(taxable * rec.cgst_rate / 100, 2)
                sgst = round(taxable * rec.sgst_rate / 100, 2)
                igst = 0.0
                tax_total = cgst + sgst

            raw_total = taxable + tax_total
            rounded = round(raw_total)
            rec.taxable_value = taxable
            rec.cgst_amount = cgst
            rec.sgst_amount = sgst
            rec.igst_amount = igst
            rec.total_tax = tax_total
            rec.round_off = rounded - raw_total
            rec.grand_total = rounded
            rec.grand_total_words = rec._amount_to_words(rounded)
            rec.tax_amount_words = rec._amount_to_words_paise(tax_total)

    def _amount_to_words(self, amount):
        ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven',
                'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
                'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen',
                'Nineteen']
        tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty',
                'Sixty', 'Seventy', 'Eighty', 'Ninety']

        def w(n):
            if n == 0:
                return ''
            elif n < 20:
                return ones[n]
            elif n < 100:
                return tens[n // 10] + ((' ' + ones[n % 10]) if n % 10 else '')
            else:
                return ones[n // 100] + ' Hundred' + (
                    (' ' + w(n % 100)) if n % 100 else '')

        n = int(amount)
        if n == 0:
            return 'INR Zero Only'
        result = 'INR '
        crore = n // 10000000
        n %= 10000000
        lakh = n // 100000
        n %= 100000
        thousand = n // 1000
        n %= 1000
        if crore:
            result += w(crore) + ' Crore '
        if lakh:
            result += w(lakh) + ' Lakh '
        if thousand:
            result += w(thousand) + ' Thousand '
        if n:
            result += w(n)
        return result.strip() + ' Only'

    def _amount_to_words_paise(self, amount):
        rupees = int(amount)
        paise = round((amount - rupees) * 100)
        result = self._amount_to_words(rupees).replace(' Only', '')
        if paise:
            ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven',
                    'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
                    'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen',
                    'Nineteen', 'Twenty', 'Twenty One', 'Twenty Two',
                    'Twenty Three', 'Twenty Four', 'Twenty Five', 'Twenty Six',
                    'Twenty Seven', 'Twenty Eight', 'Twenty Nine', 'Thirty']
            result += (' and ' + ones[paise] + ' paise') if paise < 31 else (
                ' and ' + str(paise) + ' paise')
        return result + ' Only'

    # ── Actions ────────────────────────────────────────────────
    def action_confirm(self):
        self.state = 'confirmed'

    def action_mark_paid(self):
        self.state = 'paid'

    def action_cancel(self):
        self.state = 'cancelled'

    def action_reset_draft(self):
        self.state = 'draft'

    def action_print_invoice(self):
        return self.env.ref(
            'tax_invoice.action_report_tax_invoice').report_action(self)


class TaxInvoiceLine(models.Model):
    _name = 'tax.invoice.line'
    _description = 'Tax Invoice Line'

    invoice_id = fields.Many2one(
        'tax.invoice', string='Invoice', ondelete='cascade')
    sequence = fields.Integer(string='#', default=10)
    particulars = fields.Text(
        string='Particulars', required=True,
        help='Service description including period/dates')
    hsn_sac = fields.Char(string='HSN/SAC')
    qty = fields.Float(string='Qty', default=1.0)
    rate = fields.Float(string='Rate (₹)', digits=(16, 2))
    amount = fields.Float(
        string='Amount (₹)', digits=(16, 2),
        compute='_compute_amount', store=True, readonly=False)

    @api.depends('qty', 'rate')
    def _compute_amount(self):
        for line in self:
            if line.rate:
                line.amount = line.qty * line.rate

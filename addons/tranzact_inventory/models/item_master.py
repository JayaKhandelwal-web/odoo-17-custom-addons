import random
import base64
from io import BytesIO
from odoo import api, fields, models


class TranzactStore(models.Model):
    _name = 'tranzact.store'
    _description = 'TranZact Store'

    name = fields.Char(string='Store Name', required=True)
    active = fields.Boolean(default=True)
    address = fields.Char(string='Address')
    store_type = fields.Selection([
        ('in_stock', 'In Stock'),
        ('rejected', 'Rejected'),
    ], string='Store Type', default='in_stock')
    is_default = fields.Boolean(string='Default Store', default=False)


class TranzactItemCategory(models.Model):
    _name = 'tranzact.item.category'
    _description = 'TranZact Item Category'

    name = fields.Char(string='Category Name', required=True)
    active = fields.Boolean(default=True)


class TranzactItem(models.Model):
    _name = 'tranzact.item'
    _description = 'TranZact Item Master'
    _order = 'item_id desc'

    item_id = fields.Char(
        string='Item ID', required=True, copy=False,
        readonly=True, default='New', index=True
    )
    name = fields.Char(string='Item Name', required=True)
    product_type = fields.Selection([
        ('product', 'Product'),
        ('service', 'Service'),
    ], default='product', string='Product/Service')
    buy_sell_both = fields.Selection([
        ('buy', 'Buy'),
        ('sell', 'Sell'),
        ('both', 'Both'),
    ], default='buy', string='Buy/Sell/Both')
    uom = fields.Char(string='Unit of Measurement (UoM)')
    category_id = fields.Many2one('tranzact.item.category', string='Item Category')
    store_id = fields.Many2one('tranzact.store', string='Store')
    status = fields.Selection([
        ('active', 'Active'),
        ('inactive', 'Inactive'),
    ], default='active', string='Status')
    current_stock = fields.Float(string='Current Stock', default=0.0)
    default_price = fields.Float(string='Default Price', default=0.0)
    regular_buying_price = fields.Float(string='Regular Buying Price', default=0.0)
    wholesale_buying_price = fields.Float(string='Wholesale Buying Price', default=0.0)
    regular_selling_price = fields.Float(string='Regular Selling Price', default=0.0)
    mrp = fields.Float(string='MRP', default=0.0)
    dealer_price = fields.Float(string='Dealer Price', default=0.0)
    distributor_price = fields.Float(string='Distributor Price', default=0.0)
    hsn_code = fields.Char(string='HSN Code')
    barcode = fields.Char(string='Barcode', readonly=True, copy=False, index=True)
    tax = fields.Char(string='Tax')
    min_stock_qty = fields.Float(string='Minimum Stock Level', default=0.0)
    max_stock_qty = fields.Float(string='Maximum Stock Level', default=0.0)
    reject_stock = fields.Float(string='Reject Stock', default=0.0)
    # Custom fields
    location_id = fields.Many2one('tranzact.location', string='Location')
    vehicle = fields.Char(string='Vehicle')
    parts_purchased_from = fields.Char(string='Parts to be Purchased From')
    description = fields.Text(string='Description')

    # --- Code128B patterns (11 bits) + stop (13 bits) ---
    _CODE128_PATTERNS = [
        '11011001100','11001101100','11001100110','10010011000','10010001100',
        '10001001100','10011001000','10011000100','10001100100','11001001000',
        '11001000100','11000100100','10110011100','10011011100','10011001110',
        '10111001100','10011101100','10011100110','11001110010','11001011100',
        '11001001110','11011100100','11001110100','11101101110','11101001100',
        '11100101100','11100100110','11101100100','11100110100','11100110010',
        '11011011000','11011000110','11000110110','10100011000','10001011000',
        '10001000110','10110001000','10001101000','10001100010','11010001000',
        '11000101000','11000100010','10110111000','10110001110','10001101110',
        '10111011000','10111000110','10001110110','11101110110','11010001110',
        '11000101110','11011101000','11011100010','11011101110','11101011000',
        '11101000110','11100010110','11101101000','11101100010','11100011010',
        '11101111010','11001000010','11110001010','10100110000','10100001100',
        '10010110000','10010000110','10000101100','10000100110','10110010000',
        '10110000100','10011010000','10011000010','10000110100','10000110010',
        '11000010010','11001010000','11110111010','11000010100','10001111010',
        '10100111100','10010111100','10010011110','10111100100','10011110100',
        '10011110010','11110100100','11110010100','11110010010','11011011110',
        '11011110110','11110110110','10101111000','10100011110','10001011110',
        '10111101000','10111100010','11110101000','11110100010','10111011110',
        '10111101110','11101011110','11110101110','11010000100','11010010000',
        '11010011100','1100011101011',
    ]
    _CODE128_B = {chr(i + 32): i for i in range(96)}
    _CODE128_START_B = 104
    _CODE128_STOP = 106

    def get_barcode_image_b64(self):
        """Return Code128 barcode as base64 PNG using Pillow — no HTTP roundtrip."""
        if not self.barcode:
            return False
        try:
            from PIL import Image, ImageDraw
            data = self.barcode
            codes = [self._CODE128_START_B]
            check = self._CODE128_START_B
            for i, ch in enumerate(data):
                val = self._CODE128_B.get(ch, 0)
                codes.append(val)
                check += val * (i + 1)
            codes.append(check % 103)
            codes.append(self._CODE128_STOP)
            # Build bit string
            bits = '0' * 10  # quiet zone
            for c in codes:
                bits += self._CODE128_PATTERNS[min(c, len(self._CODE128_PATTERNS) - 1)]
            bits += '0' * 10  # quiet zone
            bar_w, height = 3, 80
            width = len(bits) * bar_w
            img = Image.new('RGB', (width, height), 'white')
            draw = ImageDraw.Draw(img)
            for i, bit in enumerate(bits):
                if bit == '1':
                    draw.rectangle([i * bar_w, 0, (i + 1) * bar_w - 1, height - 1], fill='black')
            buf = BytesIO()
            img.save(buf, format='PNG')
            return base64.b64encode(buf.getvalue()).decode('ascii')
        except Exception:
            return False

    def _generate_barcode(self):
        for _ in range(100):
            number = ''.join([str(random.randint(0, 9)) for _ in range(12)])
            total = sum(int(d) * (1 if i % 2 == 0 else 3) for i, d in enumerate(number))
            check = (10 - (total % 10)) % 10
            barcode = number + str(check)
            if not self.search_count([('barcode', '=', barcode)]):
                return barcode
        return None

    def _get_product_series(self):
        """Return the first active tranzact.document.series for document_type='product'."""
        return self.env['tranzact.document.series'].search(
            [('document_type', '=', 'product')], order='sequence, id', limit=1
        )

    @api.model_create_multi
    def create(self, vals_list):
        series = self._get_product_series()
        for vals in vals_list:
            if vals.get('item_id', 'New') == 'New':
                if series and series.is_auto:
                    vals['item_id'] = series.get_next_number_and_increment()
                else:
                    # Fallback to ir.sequence if no document series exists
                    vals['item_id'] = self.env['ir.sequence'].next_by_code('tranzact.item') or 'New'
            if not vals.get('barcode'):
                vals['barcode'] = self._generate_barcode()
        return super().create(vals_list)

    @api.model
    def get_next_item_id(self):
        """Return a preview of the next item ID (does NOT increment the counter)."""
        series = self._get_product_series()
        if series:
            return series.next_doc_number or 'New'
        # Fallback to ir.sequence
        seq = self.env['ir.sequence'].search([('code', '=', 'tranzact.item')], limit=1)
        if seq:
            prefix = seq.prefix or 'AT'
            padding = seq.padding or 5
            next_num = seq.number_next_actual
            return f"{prefix}{str(next_num).zfill(padding)}"
        return 'AT00001'


class TranzactItemStoreLevel(models.Model):
    _name = 'tranzact.item.store.level'
    _description = 'TranZact Item Store Stock Level'

    item_id = fields.Many2one('tranzact.item', string='Item', required=True, ondelete='cascade')
    store_id = fields.Many2one('tranzact.store', string='Store', required=True)
    min_qty = fields.Float(string='Minimum Stock Level', default=0.0)
    max_qty = fields.Float(string='Maximum Stock Level', default=0.0)

    _sql_constraints = [
        ('item_store_unique', 'unique(item_id, store_id)', 'Store level already exists for this item.')
    ]


class TranzactItemInsight(models.Model):
    _name = 'tranzact.item.insight'
    _description = 'TranZact Item Insight'
    _order = 'date desc'

    item_id = fields.Many2one('tranzact.item', string='Item', required=True, ondelete='cascade')
    insight_type = fields.Selection([
        ('purchase', 'Purchase'),
        ('sales', 'Sales'),
    ], string='Type', required=True, default='purchase')
    buyer_supplier_name = fields.Char(string='Buyer/Supplier Name')
    ordered_qty = fields.Float(string='Ordered Quantity', default=0.0)
    uom_ordered_qty = fields.Char(string='UoM of Ordered Quantity')
    price_per_unit = fields.Float(string='Price per Unit', default=0.0)
    price_per_unit_base = fields.Float(string='Price per Unit in Base UoM', default=0.0)
    base_uom = fields.Char(string='Base UoM')
    date = fields.Datetime(string='Date', default=fields.Datetime.now)


class TranzactItemBatch(models.Model):
    _name = 'tranzact.item.batch'
    _description = 'TranZact Item Batch'
    _order = 'creation_date desc'

    item_id = fields.Many2one('tranzact.item', string='Item', required=True, ondelete='cascade')
    barcode_number = fields.Char(string='Barcode Number')
    approval_doc_number = fields.Char(string='Approval Document Number')
    qty_in = fields.Float(string='Quantity In', default=0.0)
    qty_out = fields.Float(string='Quantity Out', default=0.0)
    qty_consumed = fields.Float(string='Quantity Consumed', default=0.0)
    balance_qty = fields.Float(string='Balance Quantity', default=0.0)
    return_qty = fields.Float(string='Return Quantity', default=0.0)
    created_by = fields.Many2one('res.users', string='Created By', default=lambda self: self.env.user)
    creation_date = fields.Datetime(string='Creation Date', default=fields.Datetime.now)
    manufacturing_date = fields.Date(string='Manufacturing Date')
    expiry_date = fields.Date(string='Expiry Date')
    info1 = fields.Char(string='Info 1')
    info2 = fields.Char(string='Info 2')
    from_store_id = fields.Many2one('tranzact.store', string='From Store')
    to_store_id = fields.Many2one('tranzact.store', string='To Store')
    last_modified_by = fields.Many2one('res.users', string='Last Modified By', default=lambda self: self.env.user)
    last_modified_date = fields.Datetime(string='Last Modified Date', default=fields.Datetime.now)


class TranzactItemHistory(models.Model):
    _name = 'tranzact.item.history'
    _description = 'TranZact Item History'
    _order = 'date desc'

    item_id = fields.Many2one('tranzact.item', string='Item', required=True, ondelete='cascade')
    date = fields.Datetime(string='Date', default=fields.Datetime.now)
    changed_via = fields.Char(string='Changed Via')
    reference = fields.Char(string='Reference')
    previous_qty = fields.Float(string='Previous Quantity', default=0.0)
    change_qty = fields.Float(string='Change Quantity', default=0.0)
    new_qty = fields.Float(string='New Quantity', default=0.0)
    stock_valuation_price = fields.Float(string='Stock Valuation Price', default=0.0)
    transaction_price = fields.Float(string='Transaction Price', default=0.0)
    comment = fields.Char(string='Comment')
    updated_by = fields.Many2one('res.users', string='Updated By', default=lambda self: self.env.user)
    store_id = fields.Many2one('tranzact.store', string='Store')
    uom = fields.Char(string='UoM')

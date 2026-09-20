from odoo import http
from odoo.http import request


class TranzactInventoryController(http.Controller):

    @http.route('/tranzact/inventory/items', type='json', auth='user', methods=['POST'])
    def get_items(self, product_type=None, store_id=None, status=None,
                  search_id=None, search_name=None,
                  search_category=None, search_type=None, search_hsn=None,
                  search_location=None, search_vehicle=None, search_parts=None,
                  **kwargs):
        domain = []
        if product_type and product_type != 'all':
            domain.append(('product_type', '=', product_type))
        if store_id:
            domain.append(('store_id', '=', int(store_id)))
        if status and status not in ('all', 'low_stock', 'excess_stock', 'negative_stock'):
            domain.append(('status', '=', status))
        if search_id:
            domain.append(('item_id', 'ilike', search_id))
        if search_name:
            domain.append(('name', 'ilike', search_name))
        if search_category:
            domain.append(('category_id.name', 'ilike', search_category))
        if search_type:
            domain.append(('buy_sell_both', 'ilike', search_type))
        if search_hsn:
            domain.append(('hsn_code', 'ilike', search_hsn))
        if search_location:
            domain.append(('location_id.name', 'ilike', search_location))
        if search_vehicle:
            domain.append(('vehicle', 'ilike', search_vehicle))
        if search_parts:
            domain.append(('parts_purchased_from', 'ilike', search_parts))

        items = request.env['tranzact.item'].search(domain, order='item_id desc')
        # Post-filter for stock-level statuses
        if status == 'low_stock':
            items = items.filtered(
                lambda i: i.min_stock_qty > 0 and i.current_stock < i.min_stock_qty
            )
        elif status == 'excess_stock':
            items = items.filtered(
                lambda i: i.max_stock_qty > 0 and i.current_stock > i.max_stock_qty
            )
        elif status == 'negative_stock':
            items = items.filtered(lambda i: i.current_stock < 0)
        return {
            'items': [{
                'id': item.id,
                'item_id': item.item_id,
                'name': item.name,
                'uom': item.uom or 'Nos',
                'product_type': item.product_type,
                'buy_sell_both': item.buy_sell_both or 'buy',
                'category': item.category_id.name if item.category_id else '',
                'store': item.store_id.name if item.store_id else '',
                'status': item.status,
                'current_stock': item.current_stock,
                'default_price': item.default_price,
                'regular_buying_price': item.regular_buying_price,
                'wholesale_buying_price': item.wholesale_buying_price,
                'regular_selling_price': item.regular_selling_price,
                'mrp': item.mrp,
                'dealer_price': item.dealer_price,
                'distributor_price': item.distributor_price,
                'hsn_code': item.hsn_code or '',
                'barcode': item.barcode or '',
                'tax': item.tax or '',
                'min_stock_qty': item.min_stock_qty,
                'max_stock_qty': item.max_stock_qty,
                'location': item.location_id.complete_name or item.location_id.name if item.location_id else '',
                'location_id': item.location_id.id if item.location_id else '',
                'vehicle': item.vehicle or '',
                'parts_purchased_from': item.parts_purchased_from or '',
            } for item in items]
        }

    @http.route('/tranzact/inventory/analytics', type='json', auth='user', methods=['POST'])
    def get_analytics(self, **kwargs):
        Item = request.env['tranzact.item']
        all_items = Item.search([])
        negative = sum(1 for i in all_items if i.current_stock < 0)
        low = sum(1 for i in all_items if i.min_stock_qty > 0 and i.current_stock < i.min_stock_qty)
        excess = sum(1 for i in all_items if i.max_stock_qty > 0 and i.current_stock > i.max_stock_qty)
        return {
            'negative_stock': negative,
            'low_stock': low,
            'excess_stock': excess,
        }

    @http.route('/tranzact/inventory/approvals', type='json', auth='user', methods=['POST'])
    def get_approvals(self, approval_status=None, page=1, per_page=15,
                      sort_field='approval_id', sort_dir='desc',
                      search_approval_id=None, search_document_number=None,
                      search_created_by=None, search_action_by=None, **kwargs):
        domain = []
        if approval_status and approval_status != 'all':
            domain.append(('approval_status', '=', approval_status))
        if search_approval_id:
            domain.append(('approval_id', 'ilike', search_approval_id))
        if search_document_number:
            domain.append(('document_number', 'ilike', search_document_number))
        if search_created_by:
            domain.append(('created_by.name', 'ilike', search_created_by))
        if search_action_by:
            domain.append(('action_by.name', 'ilike', search_action_by))

        allowed_sort = ['approval_id', 'document_type', 'document_number',
                        'document_action', 'approval_status', 'date', 'action_date']
        if sort_field not in allowed_sort:
            sort_field = 'approval_id'
        order = f'{sort_field} {sort_dir}'

        Approval = request.env['tranzact.item.approval']
        total = Approval.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        records = Approval.search(domain, order=order, limit=int(per_page), offset=offset)

        def fmt_user(user):
            if not user:
                return {'name': '', 'initials': ''}
            name = user.name or ''
            initials = ''.join(w[0].upper() for w in name.split()[:2])
            return {'name': name, 'initials': initials}

        return {
            'total': total,
            'approvals': [{
                'id': r.id,
                'approval_id': r.approval_id,
                'document_type': r.document_type or '',
                'document_number': r.document_number or '',
                'document_action': r.document_action or '',
                'approval_status': r.approval_status or 'pending',
                'created_by': fmt_user(r.created_by),
                'date': r.date.strftime('%d/%m/%Y') if r.date else '',
                'action_by': fmt_user(r.action_by),
                'action_date': r.action_date.strftime('%d/%m/%Y') if r.action_date else '',
                'barcode_added': r.barcode_added,
            } for r in records]
        }

    @http.route('/tranzact/inventory/stores', type='json', auth='user', methods=['POST'])
    def get_stores(self, **kwargs):
        stores = request.env['tranzact.store'].search([])
        return {'stores': [{'id': s.id, 'name': s.name} for s in stores]}

    @http.route('/tranzact/inventory/categories', type='json', auth='user', methods=['POST'])
    def get_categories(self, **kwargs):
        cats = request.env['tranzact.item.category'].search([])
        return {'categories': [{'id': c.id, 'name': c.name} for c in cats]}

    # ── Document Number Format ───────────────────────────────────────────────

    _DOC_TYPES = [
        ('inventory_location',            'Inventory Location'),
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
    ]

    @http.route('/tranzact/settings/doc_series', type='json', auth='user', methods=['POST'])
    def get_doc_series(self, **kwargs):
        Series = request.env['tranzact.document.series']
        all_series = Series.search([])
        result = {}
        for key, label in self._DOC_TYPES:
            rows = all_series.filtered(lambda s: s.document_type == key)
            result[key] = {
                'label': label,
                'series': [{
                    'id': s.id,
                    'name': s.name,
                    'prefix': s.prefix or '',
                    'next_number': str(s.next_number).zfill(s.padding or 5),
                    'next_number_raw': s.next_number,
                    'padding': s.padding or 5,
                    'reset_type': s.reset_type or 'never',
                    'is_auto': s.is_auto,
                    'next_doc_number': f"{s.prefix or ''}{str(s.next_number).zfill(s.padding or 5)}",
                } for s in rows],
            }
        return result

    @http.route('/tranzact/settings/doc_series/create', type='json', auth='user', methods=['POST'])
    def create_doc_series(self, document_type, name, prefix, next_number=1,
                          padding=5, reset_type='never', is_auto=True, **kwargs):
        if not name or not prefix:
            return {'success': False, 'error': 'Name and Prefix are required'}
        rec = request.env['tranzact.document.series'].create({
            'document_type': document_type,
            'name': name,
            'prefix': prefix,
            'next_number': int(next_number or 1),
            'padding': int(padding or 5),
            'reset_type': reset_type or 'never',
            'is_auto': bool(is_auto),
        })
        return {'success': True, 'id': rec.id,
                'next_doc_number': f"{rec.prefix}{str(rec.next_number).zfill(rec.padding)}"}

    @http.route('/tranzact/settings/doc_series/update', type='json', auth='user', methods=['POST'])
    def update_doc_series(self, series_id, name=None, prefix=None, next_number=None,
                          padding=None, reset_type=None, is_auto=None, **kwargs):
        rec = request.env['tranzact.document.series'].browse(int(series_id))
        if not rec.exists():
            return {'success': False, 'error': 'Not found'}
        vals = {}
        if name is not None:       vals['name'] = name
        if prefix is not None:     vals['prefix'] = prefix
        if next_number is not None: vals['next_number'] = int(next_number)
        if padding is not None:    vals['padding'] = int(padding)
        if reset_type is not None: vals['reset_type'] = reset_type
        if is_auto is not None:    vals['is_auto'] = bool(is_auto)
        rec.write(vals)
        return {'success': True,
                'next_doc_number': f"{rec.prefix}{str(rec.next_number).zfill(rec.padding)}"}

    @http.route('/tranzact/settings/doc_series/delete', type='json', auth='user', methods=['POST'])
    def delete_doc_series(self, series_id, **kwargs):
        rec = request.env['tranzact.document.series'].browse(int(series_id))
        if rec.exists():
            rec.unlink()
            return {'success': True}
        return {'success': False, 'error': 'Not found'}

    @http.route('/tranzact/inventory/locations', type='json', auth='user', methods=['POST'])
    def get_locations(self, **kwargs):
        # Only return leaf locations (no children) — if a location has sub-locations,
        # the parent is hidden and only its children are selectable.
        all_locs = request.env['tranzact.location'].search([], order='complete_name asc')
        parent_ids = {l.parent_id.id for l in all_locs if l.parent_id}
        leaf_locs = [l for l in all_locs if l.id not in parent_ids]
        return {'locations': [
            {
                'id': l.id,
                'name': l.complete_name or l.name,
                'code': l.code or '',
                'parent_id': l.parent_id.id if l.parent_id else False,
                'is_sub': bool(l.parent_id),
            }
            for l in leaf_locs
        ]}

    @http.route('/tranzact/inventory/location/create', type='json', auth='user', methods=['POST'])
    def create_location(self, name, code='', parent_id=None, store_id=None, **kwargs):
        if not name or not name.strip():
            return {'success': False, 'error': 'Location name is required'}
        vals = {'name': name.strip(), 'code': code or False}
        if parent_id:
            vals['parent_id'] = int(parent_id)
        if store_id:
            vals['store_id'] = int(store_id)
        loc = request.env['tranzact.location'].create(vals)
        return {'success': True, 'id': loc.id, 'name': loc.name, 'complete_name': loc.complete_name}

    @http.route('/tranzact/inventory/location/update', type='json', auth='user', methods=['POST'])
    def update_location(self, location_id, name=None, code=None, store_id=None, **kwargs):
        loc = request.env['tranzact.location'].browse(int(location_id))
        if not loc.exists():
            return {'success': False, 'error': 'Not found'}
        vals = {}
        if name is not None: vals['name'] = name.strip()
        if code is not None: vals['code'] = code or False
        if store_id is not None: vals['store_id'] = int(store_id) if store_id else False
        loc.write(vals)
        return {'success': True, 'id': loc.id, 'name': loc.name, 'code': loc.code or ''}

    @http.route('/tranzact/inventory/location/delete', type='json', auth='user', methods=['POST'])
    def delete_location(self, location_id, **kwargs):
        loc = request.env['tranzact.location'].browse(int(location_id))
        if not loc.exists():
            return {'success': False, 'error': 'Not found'}
        if loc.child_ids:
            return {'success': False, 'error': 'Cannot delete a location that has sub-locations. Delete sub-locations first.'}
        loc.unlink()
        return {'success': True}

    @http.route('/tranzact/inventory/category/create', type='json', auth='user', methods=['POST'])
    def create_category(self, name, **kwargs):
        cat = request.env['tranzact.item.category'].create({'name': name})
        return {'success': True, 'id': cat.id, 'name': cat.name}

    @http.route('/tranzact/inventory/next_item_id', type='json', auth='user', methods=['POST'])
    def get_next_item_id(self, **kwargs):
        next_id = request.env['tranzact.item'].get_next_item_id()
        return {'next_id': next_id}

    @http.route('/tranzact/inventory/item/create', type='json', auth='user', methods=['POST'])
    def create_item(self, name, product_type='product', buy_sell_both='buy',
                    uom=None, category_id=None, store_id=None,
                    current_stock=0.0, default_price=0.0, hsn_code=None,
                    tax=None, min_stock_qty=0.0, max_stock_qty=0.0,
                    location=None, vehicle=None, parts_purchased_from=None,
                    description=None, **kwargs):
        vals = {
            'name': name,
            'product_type': product_type,
            'buy_sell_both': buy_sell_both,
            'current_stock': float(current_stock or 0),
            'default_price': float(default_price or 0),
            'min_stock_qty': float(min_stock_qty or 0),
            'max_stock_qty': float(max_stock_qty or 0),
        }
        if uom:
            vals['uom'] = uom
        if category_id:
            vals['category_id'] = int(category_id)
        if store_id:
            vals['store_id'] = int(store_id)
        if hsn_code:
            vals['hsn_code'] = hsn_code
        if tax:
            vals['tax'] = tax
        if location:
            vals['location_id'] = int(location)
        if vehicle:
            vals['vehicle'] = vehicle
        if parts_purchased_from:
            vals['parts_purchased_from'] = parts_purchased_from
        if description:
            vals['description'] = description
        item = request.env['tranzact.item'].create(vals)
        return {'success': True, 'id': item.id, 'item_id': item.item_id}

    @http.route('/tranzact/inventory/item/update', type='json', auth='user', methods=['POST'])
    def update_item(self, item_id, **kwargs):
        item = request.env['tranzact.item'].browse(int(item_id))
        if not item.exists():
            return {'success': False, 'error': 'Item not found'}
        allowed = [
            'name', 'product_type', 'buy_sell_both', 'uom', 'status',
            'current_stock', 'default_price', 'hsn_code', 'tax',
            'min_stock_qty', 'max_stock_qty', 'vehicle',
            'parts_purchased_from', 'description',
            'regular_buying_price', 'wholesale_buying_price',
            'regular_selling_price', 'mrp', 'dealer_price', 'distributor_price',
        ]
        vals = {k: v for k, v in kwargs.items() if k in allowed}
        if 'category_id' in kwargs:
            vals['category_id'] = int(kwargs['category_id']) if kwargs['category_id'] else False
        if 'store_id' in kwargs:
            vals['store_id'] = int(kwargs['store_id']) if kwargs['store_id'] else False
        if 'location_id' in kwargs:
            vals['location_id'] = int(kwargs['location_id']) if kwargs['location_id'] else False
        for num_field in ['current_stock', 'default_price', 'min_stock_qty', 'max_stock_qty',
                          'regular_buying_price', 'wholesale_buying_price',
                          'regular_selling_price', 'mrp', 'dealer_price', 'distributor_price']:
            if num_field in vals:
                vals[num_field] = float(vals[num_field] or 0)
        item.write(vals)
        return {'success': True}

    @http.route('/tranzact/inventory/item/delete', type='json', auth='user', methods=['POST'])
    def delete_item(self, item_id, **kwargs):
        item = request.env['tranzact.item'].browse(int(item_id))
        if not item.exists():
            return {'success': False, 'error': 'Item not found'}
        item.unlink()
        return {'success': True}

    @http.route('/tranzact/inventory/item/generate_barcode', type='json', auth='user', methods=['POST'])
    def generate_item_barcode(self, item_id, **kwargs):
        item = request.env['tranzact.item'].browse(int(item_id))
        if not item.exists():
            return {'success': False, 'error': 'Item not found'}
        if item.barcode:
            return {'success': True, 'barcode': item.barcode}
        barcode = item._generate_barcode()
        if not barcode:
            return {'success': False, 'error': 'Could not generate unique barcode'}
        item.barcode = barcode
        return {'success': True, 'barcode': barcode}

    @http.route('/tranzact/inventory/item/detail', type='json', auth='user', methods=['POST'])
    def get_item_detail(self, item_id, **kwargs):
        item = request.env['tranzact.item'].browse(int(item_id))
        if not item.exists():
            return {'success': False, 'error': 'Item not found'}
        return {
            'success': True,
            'item': {
                'id': item.id,
                'item_id': item.item_id,
                'name': item.name,
                'product_type': item.product_type,
                'product_type_label': dict(item._fields['product_type'].selection).get(item.product_type, ''),
                'buy_sell_both': item.buy_sell_both,
                'buy_sell_both_label': dict(item._fields['buy_sell_both'].selection).get(item.buy_sell_both, ''),
                'uom': item.uom or 'Nos',
                'category': item.category_id.name if item.category_id else '',
                'category_id': item.category_id.id if item.category_id else '',
                'store': item.store_id.name if item.store_id else '',
                'store_id': item.store_id.id if item.store_id else '',
                'status': item.status,
                'current_stock': item.current_stock,
                'default_price': item.default_price,
                'regular_buying_price': item.regular_buying_price,
                'wholesale_buying_price': item.wholesale_buying_price,
                'regular_selling_price': item.regular_selling_price,
                'mrp': item.mrp,
                'dealer_price': item.dealer_price,
                'distributor_price': item.distributor_price,
                'hsn_code': item.hsn_code or '',
                'barcode': item.barcode or '',
                'tax': item.tax or '',
                'min_stock_qty': item.min_stock_qty,
                'max_stock_qty': item.max_stock_qty,
                'reject_stock': item.reject_stock,
                'location': item.location_id.complete_name or item.location_id.name if item.location_id else '',
                'location_id': item.location_id.id if item.location_id else '',
                'vehicle': item.vehicle or '',
                'parts_purchased_from': item.parts_purchased_from or '',
                'description': item.description or '',
            }
        }

    @http.route('/tranzact/inventory/item/duplicate', type='json', auth='user', methods=['POST'])
    def duplicate_item(self, item_id, **kwargs):
        item = request.env['tranzact.item'].browse(int(item_id))
        if not item.exists():
            return {'success': False, 'error': 'Item not found'}
        new_item = item.copy({'item_id': 'New'})
        return {'success': True, 'id': new_item.id, 'item_id': new_item.item_id}

    @http.route('/tranzact/inventory/item/attachments', type='json', auth='user', methods=['POST'])
    def get_attachments(self, item_id, **kwargs):
        attachments = request.env['ir.attachment'].search([
            ('res_model', '=', 'tranzact.item'),
            ('res_id', '=', int(item_id)),
        ], order='id desc')
        def _view_url(a):
            mime = a.mimetype or ''
            if mime.startswith('image/'):
                return f'/web/image/{a.id}'
            # PDF and text types open inline in browser
            if mime in ('application/pdf', 'text/plain', 'text/csv'):
                return f'/web/content/{a.id}'
            # Everything else: open inline but browser decides
            return f'/web/content/{a.id}'

        return {
            'attachments': [{
                'id': a.id,
                'name': a.name,
                'mimetype': a.mimetype or '',
                'file_size': a.file_size or 0,
                'download_url': f'/web/content/{a.id}?download=true',
                'view_url': _view_url(a),
                'ext': a.name.rsplit('.', 1)[-1].upper() if '.' in (a.name or '') else 'FILE',
            } for a in attachments]
        }

    @http.route('/tranzact/inventory/item/attachment/upload', type='json', auth='user', methods=['POST'])
    def upload_attachment(self, item_id, filename, data, mimetype='application/octet-stream', **kwargs):
        attachment = request.env['ir.attachment'].create({
            'name': filename,
            'res_model': 'tranzact.item',
            'res_id': int(item_id),
            'datas': data,
            'mimetype': mimetype,
        })
        mime = attachment.mimetype or ''
        view_url = f'/web/image/{attachment.id}' if mime.startswith('image/') else f'/web/content/{attachment.id}'
        return {
            'success': True,
            'id': attachment.id,
            'name': attachment.name,
            'mimetype': mime,
            'download_url': f'/web/content/{attachment.id}?download=true',
            'view_url': view_url,
            'ext': filename.rsplit('.', 1)[-1].upper() if '.' in filename else 'FILE',
        }

    @http.route('/tranzact/inventory/item/insights', type='json', auth='user', methods=['POST'])
    def get_item_insights(self, item_id, **kwargs):
        Insight = request.env['tranzact.item.insight']
        def _rows(insight_type):
            recs = Insight.search([
                ('item_id', '=', int(item_id)),
                ('insight_type', '=', insight_type),
            ], order='date desc', limit=10)
            return [{
                'id': r.id,
                'buyer_supplier_name': r.buyer_supplier_name or '',
                'ordered_qty': r.ordered_qty,
                'uom_ordered_qty': r.uom_ordered_qty or '',
                'price_per_unit': r.price_per_unit,
                'price_per_unit_base': r.price_per_unit_base,
                'base_uom': r.base_uom or '',
            } for r in recs]
        return {
            'purchase': _rows('purchase'),
            'sales': _rows('sales'),
        }

    @http.route('/tranzact/inventory/item/batches', type='json', auth='user', methods=['POST'])
    def get_item_batches(self, item_id, search_barcode=None, search_approval_doc=None,
                         search_item_name=None, search_created_by=None,
                         search_info1=None, search_info2=None,
                         search_from_store=None, search_to_store=None,
                         search_last_modified_by=None,
                         sort_field='creation_date', sort_dir='desc',
                         page=1, per_page=20, **kwargs):
        domain = [('item_id', '=', int(item_id))]
        if search_barcode:
            domain.append(('barcode_number', 'ilike', search_barcode))
        if search_approval_doc:
            domain.append(('approval_doc_number', 'ilike', search_approval_doc))
        if search_created_by:
            domain.append(('created_by.name', 'ilike', search_created_by))
        if search_info1:
            domain.append(('info1', 'ilike', search_info1))
        if search_info2:
            domain.append(('info2', 'ilike', search_info2))
        if search_from_store:
            domain.append(('from_store_id.name', 'ilike', search_from_store))
        if search_to_store:
            domain.append(('to_store_id.name', 'ilike', search_to_store))
        if search_last_modified_by:
            domain.append(('last_modified_by.name', 'ilike', search_last_modified_by))
        allowed_sort = ['barcode_number', 'approval_doc_number', 'qty_in', 'qty_out',
                        'qty_consumed', 'balance_qty', 'return_qty', 'creation_date',
                        'manufacturing_date', 'expiry_date', 'last_modified_date']
        if sort_field not in allowed_sort:
            sort_field = 'creation_date'
        order = f'{sort_field} {sort_dir}'
        Batch = request.env['tranzact.item.batch']
        total = Batch.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        records = Batch.search(domain, order=order, limit=int(per_page), offset=offset)
        item = request.env['tranzact.item'].browse(int(item_id))
        return {
            'total': total,
            'item_id_str': item.item_id,
            'item_name': item.name,
            'records': [{
                'id': r.id,
                'barcode_number': r.barcode_number or '',
                'approval_doc_number': r.approval_doc_number or '',
                'item_id_str': item.item_id,
                'item_name': item.name,
                'qty_in': r.qty_in,
                'qty_out': r.qty_out,
                'qty_consumed': r.qty_consumed,
                'balance_qty': r.balance_qty,
                'return_qty': r.return_qty,
                'created_by': r.created_by.name if r.created_by else '',
                'creation_date': r.creation_date.strftime('%d/%m/%Y %H:%M') if r.creation_date else '',
                'manufacturing_date': r.manufacturing_date.strftime('%d/%m/%Y') if r.manufacturing_date else '',
                'expiry_date': r.expiry_date.strftime('%d/%m/%Y') if r.expiry_date else '',
                'info1': r.info1 or '',
                'info2': r.info2 or '',
                'from_store': r.from_store_id.name if r.from_store_id else '',
                'to_store': r.to_store_id.name if r.to_store_id else '',
                'last_modified_by': r.last_modified_by.name if r.last_modified_by else '',
                'last_modified_date': r.last_modified_date.strftime('%d/%m/%Y %H:%M') if r.last_modified_date else '',
            } for r in records]
        }

    @http.route('/tranzact/inventory/item/store_levels', type='json', auth='user', methods=['POST'])
    def get_store_levels(self, item_id, **kwargs):
        item = request.env['tranzact.item'].browse(int(item_id))
        all_stores = request.env['tranzact.store'].search([])
        levels = {
            sl.store_id.id: sl
            for sl in request.env['tranzact.item.store.level'].search([('item_id', '=', int(item_id))])
        }
        return {
            'store_levels': [{
                'store_id': s.id,
                'store_name': s.name,
                'min_qty': levels[s.id].min_qty if s.id in levels else 0.0,
                'max_qty': levels[s.id].max_qty if s.id in levels else 0.0,
            } for s in all_stores]
        }

    @http.route('/tranzact/inventory/item/store_levels/save', type='json', auth='user', methods=['POST'])
    def save_store_levels(self, item_id, overall_min, overall_max, store_levels, **kwargs):
        item_id = int(item_id)
        request.env['tranzact.item'].browse(item_id).write({
            'min_stock_qty': float(overall_min or 0),
            'max_stock_qty': float(overall_max or 0),
        })
        StoreLevel = request.env['tranzact.item.store.level']
        for sl in store_levels:
            sid = int(sl['store_id'])
            existing = StoreLevel.search([('item_id', '=', item_id), ('store_id', '=', sid)], limit=1)
            vals = {'min_qty': float(sl.get('min_qty') or 0), 'max_qty': float(sl.get('max_qty') or 0)}
            if existing:
                existing.write(vals)
            else:
                StoreLevel.create({'item_id': item_id, 'store_id': sid, **vals})
        return {'success': True}

    @http.route('/tranzact/inventory/item/history/create', type='json', auth='user', methods=['POST'])
    def create_history(self, item_id, changed_via='', reference='', previous_qty=0,
                       change_qty=0, new_qty=0, stock_valuation_price=0,
                       transaction_price=0, comment='', store_id=None, uom='', **kwargs):
        vals = {
            'item_id': int(item_id),
            'changed_via': changed_via,
            'reference': reference,
            'previous_qty': float(previous_qty or 0),
            'change_qty': float(change_qty or 0),
            'new_qty': float(new_qty or 0),
            'stock_valuation_price': float(stock_valuation_price or 0),
            'transaction_price': float(transaction_price or 0),
            'comment': comment,
            'uom': uom,
        }
        if store_id:
            vals['store_id'] = int(store_id)
        request.env['tranzact.item.history'].create(vals)
        return {'success': True}

    @http.route('/tranzact/inventory/item/history', type='json', auth='user', methods=['POST'])
    def get_item_history(self, item_id, store_id=None, search_changed_via=None,
                         search_reference=None, search_comment=None,
                         page=1, per_page=20, **kwargs):
        domain = [('item_id', '=', int(item_id))]
        if store_id:
            domain.append(('store_id', '=', int(store_id)))
        if search_changed_via:
            domain.append(('changed_via', 'ilike', search_changed_via))
        if search_reference:
            domain.append(('reference', 'ilike', search_reference))
        if search_comment:
            domain.append(('comment', 'ilike', search_comment))
        History = request.env['tranzact.item.history']
        total = History.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        records = History.search(domain, order='date desc', limit=int(per_page), offset=offset)
        return {
            'total': total,
            'records': [{
                'id': r.id,
                'date': r.date.strftime('%d/%m/%Y %H:%M') if r.date else '',
                'changed_via': r.changed_via or '',
                'reference': r.reference or '',
                'previous_qty': r.previous_qty,
                'change_qty': r.change_qty,
                'new_qty': r.new_qty,
                'stock_valuation_price': r.stock_valuation_price,
                'transaction_price': r.transaction_price,
                'comment': r.comment or '-',
                'updated_by': r.updated_by.name if r.updated_by else '',
                'uom': r.uom or '',
                'store': r.store_id.name if r.store_id else '',
            } for r in records]
        }

    @http.route('/tranzact/inventory/item/attachment/delete', type='json', auth='user', methods=['POST'])
    def delete_attachment(self, attachment_id, **kwargs):
        att = request.env['ir.attachment'].browse(int(attachment_id))
        if att.exists():
            att.unlink()
            return {'success': True}
        return {'success': False, 'error': 'Not found'}

    # ── Settings ─────────────────────────────────────────────────────

    @http.route('/tranzact/settings/users', type='json', auth='user', methods=['POST'])
    def get_settings_users(self, page=1, per_page=7, sort_field='name', sort_dir='asc',
                           search_name=None, search_email=None, search_phone=None,
                           search_team=None, **kwargs):
        domain = [('share', '=', False), ('active', '=', True)]
        if search_name:
            domain.append(('name', 'ilike', search_name))
        if search_email:
            domain.append(('login', 'ilike', search_email))
        if search_phone:
            domain.append(('partner_id.phone', 'ilike', search_phone))

        allowed_sort = ['name', 'login']
        if sort_field not in allowed_sort:
            sort_field = 'name'
        order = f'{sort_field} {sort_dir}'

        User = request.env['res.users']
        total = User.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        users = User.search(domain, order=order, limit=int(per_page), offset=offset)

        # Build a map of user_id → team name from tranzact.team
        all_teams = request.env['tranzact.team'].search([])
        user_team_map = {}
        for team in all_teams:
            for member in team.member_ids:
                if member.id not in user_team_map:
                    user_team_map[member.id] = team.name

        return {
            'total': total,
            'users': [{
                'id': u.id,
                'name': u.name or '',
                'email': u.login or '',
                'phone': u.partner_id.phone or u.partner_id.mobile or '',
                'team': user_team_map.get(u.id, ''),
                'initials': ''.join(w[0].upper() for w in (u.name or '').split()[:2]),
            } for u in users]
        }

    @http.route('/tranzact/settings/teams', type='json', auth='user', methods=['POST'])
    def get_settings_teams(self, page=1, per_page=7, sort_field='name', sort_dir='asc',
                           search_name=None, search_description=None, **kwargs):
        domain = []
        if search_name:
            domain.append(('name', 'ilike', search_name))
        if search_description:
            domain.append(('description', 'ilike', search_description))

        allowed_sort = ['name', 'description', 'member_count']
        if sort_field not in allowed_sort:
            sort_field = 'name'
        order = f'{sort_field} {sort_dir}'

        Team = request.env['tranzact.team']
        total = Team.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        teams = Team.search(domain, order=order, limit=int(per_page), offset=offset)

        return {
            'total': total,
            'teams': [{
                'id': t.id,
                'name': t.name or '',
                'description': t.description or '-',
                'member_count': t.member_count,
            } for t in teams]
        }

    @http.route('/tranzact/settings/team/create', type='json', auth='user', methods=['POST'])
    def create_team(self, name, description='', **kwargs):
        team = request.env['tranzact.team'].create({
            'name': name,
            'description': description or False,
        })
        return {'success': True, 'id': team.id}

    @http.route('/tranzact/settings/team/delete', type='json', auth='user', methods=['POST'])
    def delete_team(self, team_id, **kwargs):
        team = request.env['tranzact.team'].browse(int(team_id))
        if team.exists():
            team.unlink()
            return {'success': True}
        return {'success': False, 'error': 'Not found'}

    @http.route('/tranzact/settings/addresses', type='json', auth='user', methods=['POST'])
    def get_addresses(self, address_type='billing', **kwargs):
        domain = [('address_type', '=', address_type)]
        records = request.env['tranzact.address'].search(domain, order='name')
        company = request.env.company
        return {
            'company_name': company.name,
            'addresses': [{
                'id': r.id,
                'name': r.name or '',
                'address_line_1': r.address_line_1 or '',
                'address_line_2': r.address_line_2 or '',
                'pincode': r.pincode or '',
                'city': r.city or '',
                'state_name': r.state_name or '',
                'country_name': r.country_name or 'India',
                'gst_number': r.gst_number or '',
                'gst_type': r.gst_type or 'Regular',
            } for r in records]
        }

    @http.route('/tranzact/settings/address/create', type='json', auth='user', methods=['POST'])
    def create_address(self, name, address_type='billing', address_line_1='', address_line_2='',
                       pincode='', city='', state_name='', country_name='India',
                       gst_number='', gst_type='Regular', **kwargs):
        vals = {
            'name': name,
            'address_type': address_type,
            'address_line_1': address_line_1 or False,
            'address_line_2': address_line_2 or False,
            'pincode': pincode or False,
            'city': city or False,
            'state_name': state_name or False,
            'country_name': country_name or 'India',
            'gst_number': gst_number or False,
            'gst_type': gst_type or 'Regular',
        }
        rec = request.env['tranzact.address'].create(vals)
        return {'success': True, 'id': rec.id}

    @http.route('/tranzact/settings/address/update', type='json', auth='user', methods=['POST'])
    def update_address(self, address_id, name, address_line_1='', address_line_2='',
                       pincode='', city='', state_name='', country_name='India',
                       gst_number='', gst_type='Regular', **kwargs):
        rec = request.env['tranzact.address'].browse(int(address_id))
        if rec.exists():
            rec.write({
                'name': name,
                'address_line_1': address_line_1 or False,
                'address_line_2': address_line_2 or False,
                'pincode': pincode or False,
                'city': city or False,
                'state_name': state_name or False,
                'country_name': country_name or 'India',
                'gst_number': gst_number or False,
                'gst_type': gst_type or 'Regular',
            })
        return {'success': True}

    @http.route('/tranzact/settings/address/delete', type='json', auth='user', methods=['POST'])
    def delete_address(self, address_id, **kwargs):
        rec = request.env['tranzact.address'].browse(int(address_id))
        if rec.exists():
            rec.unlink()
            return {'success': True}
        return {'success': False, 'error': 'Not found'}

    # ── Bank Details ─────────────────────────────────────────────────────────
    @http.route('/tranzact/settings/bank_details', type='json', auth='user', methods=['POST'])
    def get_bank_details(self, page=1, per_page=7, sort_field='id', sort_asc=False,
                         search_ac_name='', search_ac_number='', search_bank_name='',
                         search_branch='', search_swift='', search_ifsc='',
                         search_micr='', search_address='', **kwargs):
        domain = []
        if search_ac_name:    domain.append(('ac_name',    'ilike', search_ac_name))
        if search_ac_number:  domain.append(('ac_number',  'ilike', search_ac_number))
        if search_bank_name:  domain.append(('bank_name',  'ilike', search_bank_name))
        if search_branch:     domain.append(('branch',     'ilike', search_branch))
        if search_swift:      domain.append(('swift_code', 'ilike', search_swift))
        if search_ifsc:       domain.append(('ifsc',       'ilike', search_ifsc))
        if search_micr:       domain.append(('micr',       'ilike', search_micr))
        if search_address:    domain.append(('address',    'ilike', search_address))

        valid_fields = {'id', 'ac_name', 'ac_number', 'bank_name', 'branch', 'swift_code', 'ifsc', 'micr', 'address'}
        order_field = sort_field if sort_field in valid_fields else 'id'
        order_dir   = 'asc' if sort_asc else 'desc'
        order       = f'{order_field} {order_dir}'

        BankDetail = request.env['tranzact.bank.detail']
        total  = BankDetail.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        recs   = BankDetail.search(domain, order=order, limit=int(per_page), offset=offset)
        return {
            'total': total,
            'records': [{
                'id':         r.id,
                'ac_name':    r.ac_name or '',
                'ac_number':  r.ac_number or '',
                'bank_name':  r.bank_name or '',
                'branch':     r.branch or '',
                'swift_code': r.swift_code or '',
                'ifsc':       r.ifsc or '',
                'micr':       r.micr or '',
                'address':    r.address or '',
            } for r in recs],
        }

    @http.route('/tranzact/settings/bank_details/create', type='json', auth='user', methods=['POST'])
    def create_bank_detail(self, ac_name='', ac_number='', bank_name='', branch='',
                           swift_code='', ifsc='', micr='', address='', is_default=False, **kwargs):
        if not bank_name or not ac_name or not ac_number or not branch or not ifsc:
            return {'success': False, 'error': 'Bank Name, Account Name, Account No, Branch and IFSC are required'}
        rec = request.env['tranzact.bank.detail'].create({
            'ac_name':    ac_name,
            'ac_number':  ac_number,
            'bank_name':  bank_name,
            'branch':     branch,
            'swift_code': swift_code or False,
            'ifsc':       ifsc,
            'micr':       micr or False,
            'address':    address or False,
            'is_default': bool(is_default),
        })
        return {'success': True, 'id': rec.id}

    @http.route('/tranzact/settings/bank_details/delete', type='json', auth='user', methods=['POST'])
    def delete_bank_detail(self, bank_detail_id, **kwargs):
        rec = request.env['tranzact.bank.detail'].browse(int(bank_detail_id))
        if rec.exists():
            rec.unlink()
            return {'success': True}
        return {'success': False, 'error': 'Not found'}

    # ── Payment Terms ────────────────────────────────────────────────────────
    @http.route('/tranzact/settings/payment_terms', type='json', auth='user', methods=['POST'])
    def get_payment_terms(self, page=1, per_page=7, sort_field='id', sort_asc=False,
                          search_name='', search_description='', **kwargs):
        domain = []
        if search_name:        domain.append(('name',        'ilike', search_name))
        if search_description: domain.append(('description', 'ilike', search_description))
        valid = {'id', 'name', 'description', 'days'}
        order = f"{sort_field if sort_field in valid else 'id'} {'asc' if sort_asc else 'desc'}"
        PT    = request.env['tranzact.payment.term']
        total = PT.search_count(domain)
        recs  = PT.search(domain, order=order, limit=int(per_page), offset=(int(page)-1)*int(per_page))
        return {
            'total': total,
            'records': [{'id': r.id, 'name': r.name or '', 'description': r.description or '', 'days': r.days} for r in recs],
        }

    @http.route('/tranzact/settings/payment_terms/create', type='json', auth='user', methods=['POST'])
    def create_payment_term(self, name='', description='', days=0, **kwargs):
        if not name:
            return {'success': False, 'error': 'Term Name is required'}
        rec = request.env['tranzact.payment.term'].create({
            'name': name, 'description': description or False, 'days': int(days) if days else 0,
        })
        return {'success': True, 'id': rec.id}

    @http.route('/tranzact/settings/payment_terms/update', type='json', auth='user', methods=['POST'])
    def update_payment_term(self, payment_term_id, name='', description='', days=0, **kwargs):
        rec = request.env['tranzact.payment.term'].browse(int(payment_term_id))
        if not rec.exists():
            return {'success': False, 'error': 'Not found'}
        if not name:
            return {'success': False, 'error': 'Term Name is required'}
        rec.write({'name': name, 'description': description or False, 'days': int(days) if days else 0})
        return {'success': True}

    @http.route('/tranzact/settings/payment_terms/delete', type='json', auth='user', methods=['POST'])
    def delete_payment_term(self, payment_term_id, **kwargs):
        rec = request.env['tranzact.payment.term'].browse(int(payment_term_id))
        if rec.exists():
            rec.unlink()
            return {'success': True}
        return {'success': False, 'error': 'Not found'}

    @http.route('/tranzact/settings/split_options', type='json', auth='user', methods=['POST'])
    def get_split_options(self, page=1, per_page=7, sort_field='id', sort_asc=False,
                          search_name='', search_created_by='', **kwargs):
        domain = []
        if search_name:
            domain.append(('name', 'ilike', search_name))
        if search_created_by:
            domain.append(('create_uid.name', 'ilike', search_created_by))
        order = '%s %s' % (sort_field if sort_field in ('id', 'name', 'create_date') else 'id',
                           'asc' if sort_asc else 'desc')
        Model = request.env['tranzact.split.option']
        total = Model.search_count(domain)
        recs = Model.search(domain, order=order, limit=int(per_page), offset=(int(page) - 1) * int(per_page))
        return {
            'total': total,
            'records': [{
                'id': r.id,
                'name': r.name,
                'created_by': r.create_uid.name if r.create_uid else '-',
                'created_at': r.create_date.strftime('%d-%m-%Y') if r.create_date else '-',
            } for r in recs],
        }

    @http.route('/tranzact/settings/split_options/create', type='json', auth='user', methods=['POST'])
    def create_split_option(self, name, **kwargs):
        if not name or not name.strip():
            return {'success': False, 'error': 'Name is required'}
        rec = request.env['tranzact.split.option'].create({'name': name.strip()})
        return {'success': True, 'id': rec.id}

    @http.route('/tranzact/settings/split_options/delete', type='json', auth='user', methods=['POST'])
    def delete_split_option(self, split_option_id, **kwargs):
        rec = request.env['tranzact.split.option'].browse(int(split_option_id))
        if rec.exists():
            rec.unlink()
            return {'success': True}
        return {'success': False, 'error': 'Not found'}

    @http.route('/tranzact/settings/inv_stores', type='json', auth='user', methods=['POST'])
    def get_inv_stores(self, tab='in_stock', **kwargs):
        domain = []
        if tab == 'in_stock':
            domain = [('store_type', '!=', 'rejected'), ('active', '=', True)]
        elif tab == 'rejected':
            domain = [('store_type', '=', 'rejected'), ('active', '=', True)]
        elif tab == 'inactive':
            domain = [('active', '=', False)]
        stores = request.env['tranzact.store'].with_context(active_test=False).search(domain, order='id asc')
        return {
            'stores': [{
                'id': s.id,
                'name': s.name,
                'address': s.address or '',
                'store_type': s.store_type if hasattr(s, 'store_type') else 'in_stock',
                'is_default': s.is_default if hasattr(s, 'is_default') else False,
            } for s in stores]
        }

    @http.route('/tranzact/settings/inv_locations/children', type='json', auth='user', methods=['POST'])
    def get_inv_location_children(self, parent_id, **kwargs):
        locs = request.env['tranzact.location'].search(
            [('parent_id', '=', int(parent_id))], order='name asc'
        )
        return {'locations': [{
            'id': l.id,
            'name': l.name,
            'code': l.code or '',
            'store_id': l.store_id.id if l.store_id else False,
            'store_name': l.store_id.name if l.store_id else '',
        } for l in locs]}

    @http.route('/tranzact/settings/inv_locations', type='json', auth='user', methods=['POST'])
    def get_inv_locations(self, **kwargs):
        locs = request.env['tranzact.location'].search([], order='complete_name asc')
        return {
            'locations': [{
                'id': l.id,
                'name': l.name,
                'code': l.code or '',
                'parent_id': l.parent_id.id if l.parent_id else False,
                'has_children': bool(l.child_ids),
                'store_id': l.store_id.id if l.store_id else False,
                'store_name': l.store_id.name if l.store_id else '',
            } for l in locs]
        }

    @http.route('/tranzact/settings/tax_options', type='json', auth='user', methods=['POST'])
    def get_tax_options(self, **kwargs):
        recs = request.env['tranzact.tax.option'].search([], order='sequence, id')
        return {'taxes': [{'id': r.id, 'name': r.name, 'is_enabled': r.is_enabled} for r in recs]}

    @http.route('/tranzact/settings/tax_options/toggle', type='json', auth='user', methods=['POST'])
    def toggle_tax_option(self, tax_id, is_enabled, **kwargs):
        rec = request.env['tranzact.tax.option'].browse(int(tax_id))
        if rec.exists():
            rec.write({'is_enabled': bool(is_enabled)})
            return {'success': True}
        return {'success': False, 'error': 'Not found'}

    # ── Shared helper: build the permission tree definition ──────────────────
    def _build_permission_tree(self):
        def L(b, m, f, c):
            return {'basic': bool(b), 'moderate': bool(m), 'full': bool(f), 'critical': bool(c)}
        T = True; F = False
        doc_sale_leaves = [
            {'name': 'Sales Quotation',    'key': 'sq',    'levels': L(F,T,T,T), 'children': []},
            {'name': 'Order Confirmation', 'key': 'oc',    'levels': L(F,T,T,T), 'children': []},
            {'name': 'Proforma',           'key': 'pf',    'levels': L(F,T,T,T), 'children': []},
            {'name': 'ARV',                'key': 'arv',   'levels': L(F,T,T,T), 'children': []},
            {'name': 'Invoice',            'key': 'inv_s', 'levels': L(F,T,T,T), 'children': []},
            {'name': 'Challan',            'key': 'chl_s', 'levels': L(F,T,T,T), 'children': []},
            {'name': 'Sales Enquiry',      'key': 'se',    'levels': L(F,T,T,T), 'children': []},
        ]
        doc_pur_leaves = [
            {'name': 'RFQ',            'key': 'rfq',   'levels': L(F,T,T,T), 'children': []},
            {'name': 'Purchase Order', 'key': 'po',    'levels': L(F,T,T,T), 'children': []},
            {'name': 'Inward',         'key': 'inw',   'levels': L(F,T,T,T), 'children': []},
            {'name': 'QIR',            'key': 'qir',   'levels': L(F,T,T,T), 'children': []},
            {'name': 'Challan',        'key': 'chl_p', 'levels': L(F,T,T,T), 'children': []},
            {'name': 'Invoice',        'key': 'inv_p', 'levels': L(F,T,T,T), 'children': []},
        ]
        doc_children = [
            {'name': 'Sales',    'key': 'doc_sales', 'levels': L(T,T,T,T), 'children': doc_sale_leaves, 'expanded_default': True},
            {'name': 'Purchase', 'key': 'doc_pur',   'levels': L(T,T,T,T), 'children': doc_pur_leaves,  'expanded_default': True},
            {
                'name': 'All Documents', 'key': 'all_docs', 'levels': L(T,F,T,F),
                'expanded_default': True,
                'children': [
                    {'name': 'All Sales Documents',    'key': 'all_sales', 'levels': L(T,F,F,F), 'children': []},
                    {'name': 'All Purchase Documents', 'key': 'all_pur',   'levels': L(T,F,F,F), 'children': []},
                ],
            },
        ]
        # ── Reports sub-tree (from TranZact screenshots) ──────────
        rpt_sales_leaves = [
            {'name': 'Sales Invoice',  'key': 'rpt_sales_inv',  'levels': L(T,F,F,F), 'children': []},
            {'name': 'SQ & SE',        'key': 'rpt_sq_se',      'levels': L(T,F,F,F), 'children': []},
        ]
        rpt_pur_leaves = [
            {'name': 'Purchase Invoice', 'key': 'rpt_pur_inv',  'levels': L(T,F,F,F), 'children': []},
            {'name': 'Indent Reports',   'key': 'rpt_indent',   'levels': L(T,F,F,F), 'children': []},
        ]
        rpt_acc_leaves = [
            {'name': 'Financial Reporting', 'key': 'rpt_fin',  'levels': L(T,F,F,F), 'children': []},
            {'name': 'GST Reporting',       'key': 'rpt_gst',  'levels': L(T,F,F,F), 'children': []},
        ]
        rpt_inv_leaves = [
            {'name': 'Product Master',         'key': 'rpt_prod_master',  'levels': L(T,F,F,F), 'children': []},
            {'name': 'Dispatch',               'key': 'rpt_dispatch',     'levels': L(T,F,F,F), 'children': []},
            {'name': 'Barcode',                'key': 'rpt_barcode',      'levels': L(T,F,F,F), 'children': []},
            {'name': 'Stock Detailed Analysis','key': 'rpt_stock_detail', 'levels': L(T,F,F,F), 'children': []},
            {'name': 'Quality',                'key': 'rpt_quality',      'levels': L(T,F,F,F), 'children': []},
            {'name': 'Store',                  'key': 'rpt_store',        'levels': L(T,F,F,F), 'children': []},
        ]
        rpt_gen_leaves = [
            {'name': 'Company Master',   'key': 'rpt_company',   'levels': L(T,F,F,F), 'children': []},
            {'name': 'Production',       'key': 'rpt_prod',      'levels': L(T,F,F,F), 'children': []},
            {'name': 'Sub-Contract',     'key': 'rpt_subcon',    'levels': L(T,F,F,F), 'children': []},
            {'name': 'Recurring Reports','key': 'rpt_recurring', 'levels': L(T,F,T,F), 'children': []},
        ]
        reports_children = [
            {'name': 'Sales',     'key': 'rpt_sales', 'levels': L(T,F,F,F), 'children': rpt_sales_leaves, 'expanded_default': True},
            {'name': 'Purchase',  'key': 'rpt_pur',   'levels': L(T,F,F,F), 'children': rpt_pur_leaves,   'expanded_default': True},
            {'name': 'Accounts',  'key': 'rpt_acc',   'levels': L(T,F,F,F), 'children': rpt_acc_leaves,   'expanded_default': True},
            {'name': 'Inventory', 'key': 'rpt_inv',   'levels': L(T,F,F,F), 'children': rpt_inv_leaves,   'expanded_default': True},
            {'name': 'General',   'key': 'rpt_gen',   'levels': L(T,F,F,F), 'children': rpt_gen_leaves,   'expanded_default': True},
        ]

        # ── Resource Planning sub-tree ──────────────────────────
        rp_children = [
            {'name': 'Indent',            'key': 'rp_indent',  'levels': L(T,T,T,F), 'children': []},
            {'name': 'Resource Planning', 'key': 'rp_rp',      'levels': L(T,F,F,F), 'children': []},
        ]

        # ── Inventory sub-tree ─────────────────────────────────
        inv_children = [
            {'name': 'Approvals',                'key': 'inv_approvals', 'levels': L(T,T,F,F), 'children': []},
            {'name': 'Inventory Products',       'key': 'inv_products',  'levels': L(T,T,T,T), 'children': []},
            {'name': 'Barcode',                  'key': 'inv_barcode',   'levels': L(T,T,F,T), 'children': []},
            {'name': 'Inventory Stock Movement', 'key': 'inv_stock_mv',  'levels': L(T,F,T,F), 'children': []},
        ]

        # ── Production sub-tree ────────────────────────────────
        prod_children = [
            {'name': 'BOM',          'key': 'prod_bom',   'levels': L(T,T,T,T), 'children': []},
            {'name': 'Process',      'key': 'prod_proc',  'levels': L(T,T,T,T), 'children': []},
            {'name': 'Testing',      'key': 'prod_test',  'levels': L(F,T,F,F), 'children': []},
            {'name': 'Work Order',   'key': 'prod_wo',    'levels': L(T,F,F,F), 'children': []},
            {'name': 'Sub-Contract', 'key': 'prod_sub',   'levels': L(T,F,F,F), 'children': []},
            {'name': 'Costing',      'key': 'prod_cost',  'levels': L(T,F,F,F), 'children': []},
        ]

        # ── Buyers and Suppliers sub-tree ──────────────────────
        bs_children = [
            {'name': 'Buyers',    'key': 'bs_buyers',    'levels': L(T,F,T,F), 'children': []},
            {'name': 'Suppliers', 'key': 'bs_suppliers', 'levels': L(T,F,T,F), 'children': []},
            {'name': 'Both',      'key': 'bs_both',      'levels': L(T,F,T,F), 'children': []},
        ]

        root_children = [
            {'name': 'Documents',            'key': 'documents',   'levels': L(T,T,T,T), 'children': doc_children,      'expanded_default': True},
            {'name': 'Reports',              'key': 'reports',     'levels': L(T,F,T,F), 'children': reports_children,  'expanded_default': True},
            {'name': 'Resource Planning',    'key': 'resource',    'levels': L(T,F,F,F), 'children': rp_children,       'expanded_default': True},
            {'name': 'Buyers and Suppliers', 'key': 'buyers',      'levels': L(T,F,T,F), 'children': bs_children,       'expanded_default': True},
            {
                'name': 'Payments', 'key': 'payments', 'levels': L(T,T,T,F),
                'expanded_default': True,
                'children': [
                    {'name': 'Collection', 'key': 'pay_collection', 'levels': L(F,F,T,F), 'children': []},
                    {'name': 'Payout',     'key': 'pay_payout',     'levels': L(F,T,T,F), 'children': []},
                ],
            },
            {
                'name': 'Settings', 'key': 'settings_p', 'levels': L(T,T,F,F),
                'expanded_default': True,
                'children': [
                    {'name': 'Company Profile',       'key': 'set_company',   'levels': L(T,T,F,F), 'children': []},
                    {'name': 'General',               'key': 'set_general',   'levels': L(T,T,F,F), 'children': []},
                    {'name': 'User',                  'key': 'set_user',      'levels': L(T,T,F,F), 'children': []},
                    {'name': 'Communication',         'key': 'set_comm',      'levels': L(T,F,F,F), 'children': []},
                    {'name': 'Tags',                  'key': 'set_tags',      'levels': L(F,T,F,F), 'children': []},
                    {'name': 'TranZact Subscription', 'key': 'set_sub',       'levels': L(T,T,F,F), 'children': []},
                ],
            },
            {'name': 'Inventory',            'key': 'inventory',   'levels': L(T,T,T,T), 'children': inv_children,      'expanded_default': True},
            {'name': 'Production',           'key': 'production',  'levels': L(T,T,T,T), 'children': prod_children,     'expanded_default': True},
            {
                'name': 'Approval', 'key': 'approval', 'levels': L(T,F,T,F),
                'expanded_default': True,
                'children': [
                    {'name': 'Approval Rules', 'key': 'appr_rules', 'levels': L(F,F,T,F), 'children': []},
                ],
            },
            {
                'name': 'Business Intelligence', 'key': 'bi', 'levels': L(T,F,F,F),
                'expanded_default': True,
                'children': [
                    {'name': 'Sales',       'key': 'bi_sales',  'levels': L(T,F,F,F), 'children': []},
                    {'name': 'Purchase',    'key': 'bi_pur',    'levels': L(T,F,F,F), 'children': []},
                    {'name': 'Inventory',   'key': 'bi_inv',    'levels': L(T,F,F,F), 'children': []},
                    {'name': 'Accounts',    'key': 'bi_acc',    'levels': L(T,F,F,F), 'children': []},
                    {'name': 'Production',  'key': 'bi_prod',   'levels': L(T,F,F,F), 'children': []},
                    {'name': 'Audit Trails','key': 'audit',     'levels': L(T,F,F,F), 'children': []},
                    {'name': 'AI Data Agent','key': 'ai_agent', 'levels': L(F,F,T,F), 'children': []},
                ],
            },
            {
                'name': 'Quality Control', 'key': 'quality', 'levels': L(T,F,F,F),
                'expanded_default': True,
                'children': [
                    {'name': 'Inward / GRN',             'key': 'qc_inward',  'levels': L(T,F,F,F), 'children': []},
                    {'name': 'Production Process Testing','key': 'qc_testing', 'levels': L(T,F,F,F), 'children': []},
                    {'name': 'QC Documents',             'key': 'qc_docs',    'levels': L(T,F,F,F), 'children': []},
                ],
            },
        ]
        return [{
            'name': 'Root', 'key': 'root',
            'levels': L(T,T,T,T),
            'children': root_children,
            'expanded_default': True,
        }]

    @http.route('/tranzact/settings/permissions', type='json', auth='user', methods=['POST'])
    def get_my_permissions(self, user_id=None, **kwargs):
        """Return the permission tree + the saved checked states for the given user (or current user)."""
        uid = int(user_id) if user_id else request.env.uid
        tree = self._build_permission_tree()

        # Load saved checked map from DB
        perm_rec = request.env['tranzact.user.permission'].sudo().search(
            [('user_id', '=', uid)], limit=1
        )
        checked_map = perm_rec.get_checked_map() if perm_rec else {}

        # If no saved data yet, seed from the tree's default levels (first-time defaults)
        if not checked_map:
            def seed(items):
                for item in items:
                    for lvl in ('basic', 'moderate', 'full', 'critical'):
                        checked_map[item['key'] + '_' + lvl] = bool(item['levels'].get(lvl, False))
                    if item.get('children'):
                        seed(item['children'])
            seed(tree)

        user = request.env['res.users'].sudo().browse(uid)
        return {
            'permissions': tree,
            'checked_map': checked_map,
            'user_id': uid,
            'user_name': user.name or '',
        }

    @http.route('/tranzact/stock_movement', type='json', auth='user', methods=['POST'])
    def get_stock_movements(self, page=1, per_page=20,
                            sort_field='date', sort_dir='desc',
                            movement_type=None, status=None,
                            search_name='', search_from_store='',
                            search_to_store='', search_user='',
                            date_from=None, date_to=None, **kwargs):
        domain = []
        if movement_type and movement_type != 'all':
            domain.append(('movement_type', '=', movement_type))
        if status and status != 'all':
            domain.append(('status', '=', status))
        if search_name:
            domain.append(('name', 'ilike', search_name))
        if search_from_store:
            domain.append(('from_store_id.name', 'ilike', search_from_store))
        if search_to_store:
            domain.append(('to_store_id.name', 'ilike', search_to_store))
        if search_user:
            domain.append(('user_id.name', 'ilike', search_user))
        if date_from:
            domain.append(('date', '>=', date_from))
        if date_to:
            domain.append(('date', '<=', date_to))

        allowed_sort = ['date', 'name', 'movement_type', 'status', 'item_count']
        if sort_field not in allowed_sort:
            sort_field = 'date'
        order = f'{sort_field} {sort_dir}'

        SM = request.env['tranzact.stock.movement']
        total = SM.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        records = SM.search(domain, order=order, limit=int(per_page), offset=offset)

        return {
            'total': total,
            'records': [{
                'id': r.id,
                'name': r.name,
                'from_store': r.from_store_id.name if r.from_store_id else '-',
                'to_store': r.to_store_id.name if r.to_store_id else '-',
                'item_count': r.item_count,
                'date': r.date.strftime('%d/%m/%Y') if r.date else '',
                'user_name': r.user_id.name if r.user_id else '-',
                'user_initials': ''.join(w[0].upper() for w in (r.user_id.name or '').split()[:2]) if r.user_id else '?',
                'movement_type': dict(r._fields['movement_type'].selection).get(r.movement_type, '') if r.movement_type else '-',
                'movement_type_raw': r.movement_type or '',
                'status': r.status or 'pending',
            } for r in records]
        }

    @http.route('/tranzact/barcode', type='json', auth='user', methods=['POST'])
    def get_barcodes(self, page=1, per_page=20,
                     sort_field='creation_date', sort_dir='desc',
                     item_status=None,
                     search_barcode='', search_approval_doc='',
                     search_item_id='', search_item_name='',
                     search_created_by='', **kwargs):
        domain = []
        if item_status == 'balance_qty':
            domain.append(('balance_qty', '>', 0))
        elif item_status == 'qty_in':
            domain.append(('qty_in', '>', 0))
        elif item_status == 'qty_out':
            domain.append(('qty_out', '>', 0))
        if search_barcode:
            domain.append(('barcode_number', 'ilike', search_barcode))
        if search_approval_doc:
            domain.append(('approval_doc_number', 'ilike', search_approval_doc))
        if search_item_id:
            domain.append(('item_id.item_id', 'ilike', search_item_id))
        if search_item_name:
            domain.append(('item_id.name', 'ilike', search_item_name))
        if search_created_by:
            domain.append(('created_by.name', 'ilike', search_created_by))

        allowed_sort = ['creation_date', 'barcode_number', 'approval_doc_number',
                        'qty_in', 'qty_out', 'qty_consumed', 'balance_qty', 'return_qty',
                        'manufacturing_date', 'expiry_date', 'last_modified_date']
        if sort_field not in allowed_sort:
            sort_field = 'creation_date'
        order = f'{sort_field} {sort_dir}'

        Batch = request.env['tranzact.item.batch']
        total = Batch.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        records = Batch.search(domain, order=order, limit=int(per_page), offset=offset)

        return {
            'total': total,
            'records': [{
                'id': r.id,
                'barcode_number': r.barcode_number or '',
                'approval_doc_number': r.approval_doc_number or '',
                'item_id_str': r.item_id.item_id if r.item_id else '',
                'item_name': r.item_id.name if r.item_id else '',
                'item_db_id': r.item_id.id if r.item_id else None,
                'qty_in': r.qty_in,
                'qty_out': r.qty_out,
                'qty_consumed': r.qty_consumed,
                'balance_qty': r.balance_qty,
                'return_qty': r.return_qty,
                'created_by': r.created_by.name if r.created_by else '',
                'created_by_initials': ''.join(w[0].upper() for w in (r.created_by.name or '').split()[:2]) if r.created_by else '?',
                'creation_date': r.creation_date.strftime('%d/%m/%Y') if r.creation_date else '',
                'manufacturing_date': r.manufacturing_date.strftime('%d/%m/%Y') if r.manufacturing_date else '',
                'expiry_date': r.expiry_date.strftime('%d/%m/%Y') if r.expiry_date else '',
                'info1': r.info1 or '',
                'info2': r.info2 or '',
            } for r in records]
        }

    @http.route('/tranzact/settings/permissions/save', type='json', auth='user', methods=['POST'])
    def save_permissions(self, user_id=None, checked_map=None, **kwargs):
        """Persist the checked_map for the given user (or current user)."""
        uid = int(user_id) if user_id else request.env.uid
        if checked_map is None:
            return {'success': False, 'error': 'No data provided'}
        try:
            request.env['tranzact.user.permission'].sudo().save_for_user(uid, checked_map)
            return {'success': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    # ── Legacy route aliases (old JS cache compatibility) ────────────────────

    @http.route('/tranzact/items/list', type='json', auth='user', methods=['POST'])
    def get_items_legacy(self, **kwargs):
        return self.get_items(**kwargs)

    @http.route('/tranzact/items/categories', type='json', auth='user', methods=['POST'])
    def get_categories_legacy(self, **kwargs):
        return self.get_categories(**kwargs)

    @http.route('/tranzact/settings/locations', type='json', auth='user', methods=['POST'])
    def get_locations_legacy(self, **kwargs):
        return self.get_locations(**kwargs)

    @http.route('/tranzact/settings/document_series', type='json', auth='user', methods=['POST'])
    def get_doc_series_legacy(self, **kwargs):
        return self.get_doc_series(**kwargs)

    @http.route('/tranzact/stock/movements', type='json', auth='user', methods=['POST'])
    def get_stock_movements_legacy(self, **kwargs):
        return self.get_stock_movements(**kwargs)

    # ── Unit of Measurement (UOM) ────────────────────────────────────────────

    @http.route('/tranzact/uom/list', type='json', auth='user', methods=['POST'])
    def uom_list(self, page=1, per_page=7, sort_field='name', sort_dir='asc',
                 search_name='', search_eway='', search_desc='', **kwargs):
        domain = []
        if search_name:
            domain.append(('name', 'ilike', search_name))
        if search_eway:
            domain.append(('eway_bill_uom', 'ilike', search_eway))
        if search_desc:
            domain.append(('description', 'ilike', search_desc))
        allowed = {'name', 'eway_bill_uom', 'description'}
        order_field = sort_field if sort_field in allowed else 'name'
        order = '%s %s' % (order_field, 'desc' if sort_dir == 'desc' else 'asc')
        UOM = request.env['tranzact.uom'].sudo()
        total = UOM.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        records = UOM.search(domain, order=order, limit=int(per_page), offset=offset)
        return {
            'records': [{'id': r.id, 'name': r.name,
                         'eway_bill_uom': r.eway_bill_uom or '',
                         'description': r.description or ''} for r in records],
            'total': total,
        }

    @http.route('/tranzact/uom/create', type='json', auth='user', methods=['POST'])
    def uom_create(self, name='', eway_bill_uom='', description='', **kwargs):
        if not name or not name.strip():
            return {'success': False, 'error': 'Unit Name is required'}
        try:
            rec = request.env['tranzact.uom'].sudo().create({
                'name': name.strip(),
                'eway_bill_uom': eway_bill_uom.strip() if eway_bill_uom else False,
                'description': description.strip() if description else False,
            })
            return {'success': True, 'id': rec.id}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    @http.route('/tranzact/uom/update', type='json', auth='user', methods=['POST'])
    def uom_update(self, uom_id=None, name='', eway_bill_uom='', description='', **kwargs):
        if not uom_id:
            return {'success': False, 'error': 'ID required'}
        if not name or not name.strip():
            return {'success': False, 'error': 'Unit Name is required'}
        try:
            rec = request.env['tranzact.uom'].sudo().browse(int(uom_id))
            if not rec.exists():
                return {'success': False, 'error': 'Record not found'}
            rec.write({
                'name': name.strip(),
                'eway_bill_uom': eway_bill_uom.strip() if eway_bill_uom else False,
                'description': description.strip() if description else False,
            })
            return {'success': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    @http.route('/tranzact/uom/delete', type='json', auth='user', methods=['POST'])
    def uom_delete(self, uom_id=None, **kwargs):
        if not uom_id:
            return {'success': False, 'error': 'ID required'}
        try:
            rec = request.env['tranzact.uom'].sudo().browse(int(uom_id))
            if rec.exists():
                rec.unlink()
            return {'success': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

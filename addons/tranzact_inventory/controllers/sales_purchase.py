from odoo import http
from odoo.http import request


TRANSACTION_TYPE_LABELS = {
    'sales_order': 'Sales Order',
    'purchase_order': 'Purchase Order',
    'sales_invoice': 'Sales Invoice',
    'purchase_invoice': 'Purchase Invoice',
    'sales_return': 'Sales Return',
    'purchase_return': 'Purchase Return',
    'delivery_challan': 'Delivery Challan',
    'proforma_invoice': 'Proforma Invoice',
    'quotation': 'Quotation',
}

DOC_PREFIX = {
    'sales_order': 'SO',
    'purchase_order': 'PO',
    'sales_invoice': 'Invoice',
    'purchase_invoice': 'Invoice',
    'sales_return': 'SR',
    'purchase_return': 'PR',
    'delivery_challan': 'DC',
    'proforma_invoice': 'PI',
    'quotation': 'QT',
}


class TranzactSalesPurchaseController(http.Controller):

    @http.route('/tranzact/sp/documents', type='json', auth='user', methods=['POST'])
    def get_documents(self, transaction_type='all', invoice_status='all', goods_status='all',
                      transaction_status='all', search='', col_search=None,
                      sort_field='write_date', sort_dir='desc',
                      page=1, per_page=10, **kwargs):
        domain = []
        if transaction_type and transaction_type not in ('all', ''):
            if transaction_type == 'purchase_transaction':
                domain.append(('transaction_type', 'in', ['purchase_order', 'purchase_invoice', 'purchase_return']))
            elif transaction_type == 'sales_transaction':
                domain.append(('transaction_type', 'in', ['sales_order', 'sales_invoice', 'sales_return', 'delivery_challan', 'proforma_invoice', 'quotation']))
            else:
                domain.append(('transaction_type', '=', transaction_type))
        if transaction_status and transaction_status != 'all':
            domain.append(('status', '=', transaction_status))
        if invoice_status and invoice_status != 'all':
            domain.append(('invoice_status', '=', invoice_status))
        if goods_status and goods_status != 'all':
            domain.append(('goods_status', '=', goods_status))
        if search:
            domain += ['|', '|',
                       ('name', 'ilike', search),
                       ('transaction_details', 'ilike', search),
                       ('company_id.name', 'ilike', search)]
        if col_search and isinstance(col_search, dict):
            if col_search.get('companyName'):
                domain.append(('company_id.name', 'ilike', col_search['companyName']))
            if col_search.get('documentNumber'):
                domain.append(('name', 'ilike', col_search['documentNumber']))
            if col_search.get('transactionDetails'):
                domain.append(('transaction_details', 'ilike', col_search['transactionDetails']))
            if col_search.get('invoiceStatus'):
                domain.append(('invoice_status', 'ilike', col_search['invoiceStatus']))
            if col_search.get('goodsStatus'):
                domain.append(('goods_status', 'ilike', col_search['goodsStatus']))

        allowed = {'write_date', 'name', 'transaction_type', 'invoice_status', 'goods_status'}
        if sort_field not in allowed:
            sort_field = 'write_date'
        order = f'{sort_field} {"desc" if sort_dir == "desc" else "asc"}, id desc'

        Model = request.env['tranzact.document']
        total = Model.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        records = Model.search(domain, order=order, limit=int(per_page), offset=offset)

        result = []
        for r in records:
            prefix = DOC_PREFIX.get(r.transaction_type, '')
            display_num = f'{prefix} - {r.name}' if prefix else r.name
            result.append({
                'id': r.id,
                'company_name': r.company_id.name if r.company_id else '',
                'company_id': r.company_id.id if r.company_id else None,
                'document_number': display_num,
                'transaction_type': r.transaction_type,
                'transaction_type_label': TRANSACTION_TYPE_LABELS.get(r.transaction_type, ''),
                'status': r.status,
                'transaction_details': r.transaction_details or '',
                'invoice_status': r.invoice_status,
                'goods_status': r.goods_status,
                'total_amount': r.total_amount,
                'last_modified': r.write_date.strftime('%d/%m/%Y %H:%M') if r.write_date else '',
            })
        return {'documents': result, 'total': total}

    @http.route('/tranzact/sp/form/init', type='json', auth='user', methods=['POST'])
    def form_init(self, transaction_type='purchase_order', **kwargs):
        company = request.env.company
        stores = request.env['tranzact.store'].search([], limit=50, order='name asc')
        payment_terms = request.env['tranzact.payment.term'].search([], limit=50, order='name asc')
        billing_addr = request.env['tranzact.address'].search(
            [('address_type', '=', 'billing')], limit=1, order='id asc'
        )
        delivery_addr = request.env['tranzact.address'].search(
            [('address_type', '=', 'delivery')], limit=1, order='id asc'
        )
        def _addr_dict(addr):
            return {
                'name': addr.name or '',
                'address_line_1': addr.address_line_1 or '',
                'address_line_2': addr.address_line_2 or '',
                'city': addr.city or '',
                'state_name': addr.state_name or '',
                'country_name': addr.country_name or 'India',
                'pincode': addr.pincode or '',
                'gst_number': addr.gst_number or '',
            } if addr else {}
        billing_address = _addr_dict(billing_addr)
        delivery_address = _addr_dict(delivery_addr)
        return {
            'buyer': {
                'name': company.name,
                'street': company.street or '',
                'city': company.city or '',
                'state': company.state_id.name if company.state_id else '',
                'country': company.country_id.name if company.country_id else 'India',
                'zip': company.zip or '',
                'vat': company.vat or '',
            },
            'billing_address': billing_address,
            'delivery_address': delivery_address,
            'stores': [{'id': s.id, 'name': s.name} for s in stores],
            'payment_terms': [{'id': p.id, 'name': p.name} for p in payment_terms],
            'default_store': {'id': stores[0].id, 'name': stores[0].name} if stores else None,
        }

    @http.route('/tranzact/sp/items/search', type='json', auth='user', methods=['POST'])
    def search_items(self, search='', limit=20, **kwargs):
        domain = []
        if search:
            domain = ['|', ('name', 'ilike', search), ('item_id', 'ilike', search)]
        items = request.env['tranzact.item'].search(domain, limit=limit, order='name asc')
        return {'items': [{
            'id': i.id,
            'item_code': i.item_id or '',
            'name': i.name,
            'description': i.description or '',
            'hsn_code': i.hsn_code or '',
            'default_price': i.default_price,
            'unit': i.uom or '',
            'current_stock': i.current_stock,
            'tax': i.tax or '',
        } for i in items]}

    @http.route('/tranzact/sp/document/create', type='json', auth='user', methods=['POST'])
    def create_document(self, company_id, transaction_type, transaction_details='',
                        invoice_status='invoice_pending', goods_status='pending',
                        total_amount=0.0, notes='', title='', document_date=None,
                        delivery_date=None, oc_number='', indent_number='',
                        payment_term_id=None, store_id=None, kind_attention='',
                        place_of_supply_city='', place_of_supply_state='',
                        place_of_supply_country='India', additional_discount=0.0,
                        advance_to_pay=0.0, line_items=None, **kwargs):
        vals = {
            'company_id': int(company_id),
            'transaction_type': transaction_type,
            'transaction_details': transaction_details,
            'invoice_status': invoice_status,
            'goods_status': goods_status,
            'total_amount': total_amount,
            'notes': notes,
            'title': title,
            'oc_number': oc_number,
            'indent_number': indent_number,
            'kind_attention': kind_attention,
            'place_of_supply_city': place_of_supply_city,
            'place_of_supply_state': place_of_supply_state,
            'place_of_supply_country': place_of_supply_country,
            'additional_discount': additional_discount,
            'advance_to_pay': advance_to_pay,
        }
        if document_date:
            vals['document_date'] = document_date
        if delivery_date:
            vals['delivery_date'] = delivery_date
        if payment_term_id:
            vals['payment_term_id'] = int(payment_term_id)
        if store_id:
            vals['store_id'] = int(store_id)
        rec = request.env['tranzact.document'].create(vals)
        if line_items:
            for seq, li in enumerate(line_items, 10):
                line_vals = {
                    'document_id': rec.id,
                    'sequence': seq,
                    'description': li.get('description', ''),
                    'hsn_sac_code': li.get('hsn_sac_code', ''),
                    'quantity': float(li.get('quantity', 1)),
                    'unit': li.get('unit', ''),
                    'price': float(li.get('price', 0)),
                    'tax_percent': float(li.get('tax_percent', 0)),
                }
                if li.get('item_id'):
                    line_vals['item_id'] = int(li['item_id'])
                if li.get('item_name'):
                    line_vals['item_name'] = li['item_name']
                request.env['tranzact.document.line'].create(line_vals)
        prefix = DOC_PREFIX.get(transaction_type, '')
        display_num = f'{prefix} - {rec.name}' if prefix else rec.name
        return {'success': True, 'id': rec.id, 'document_number': display_num, 'name': rec.name}

    @http.route('/tranzact/sp/document/update', type='json', auth='user', methods=['POST'])
    def update_document(self, document_id, **vals):
        rec = request.env['tranzact.document'].browse(int(document_id))
        if rec.exists():
            rec.write(vals)
        return {'success': True}

    @http.route('/tranzact/sp/document/delete', type='json', auth='user', methods=['POST'])
    def delete_document(self, document_id, **kwargs):
        rec = request.env['tranzact.document'].browse(int(document_id))
        if rec.exists():
            rec.unlink()
        return {'success': True}

    @http.route('/tranzact/sp/companies', type='json', auth='user', methods=['POST'])
    def get_companies_for_sp(self, search='', **kwargs):
        domain = [('active', '=', True)]
        if search:
            domain.append(('name', 'ilike', search))
        companies = request.env['tranzact.network.company'].search(domain, limit=50, order='name asc')
        return {'companies': [{'id': c.id, 'name': c.name} for c in companies]}

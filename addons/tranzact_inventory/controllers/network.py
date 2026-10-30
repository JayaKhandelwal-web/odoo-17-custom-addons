import json
import re
import requests as _requests
from odoo import http
from odoo.http import request

GST_STATE_MAP = {
    '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab',
    '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
    '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
    '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram',
    '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
    '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
    '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu',
    '27': 'Maharashtra', '28': 'Andhra Pradesh', '29': 'Karnataka', '30': 'Goa',
    '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
    '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh',
    '38': 'Ladakh',
}


class TranzactNetworkController(http.Controller):

    @http.route('/tranzact/network/companies', type='json', auth='user', methods=['POST'])
    def get_companies(self, category='All', tag_id=None, status='Active',
                      search_name='', search_contact='',
                      sort_field='added_on', sort_dir='desc',
                      page=1, per_page=10, **kwargs):
        domain = []
        if category and category != 'All':
            domain.append(('category', '=', category))
        if tag_id:
            domain.append(('tag_ids', 'in', [int(tag_id)]))
        if status == 'Active':
            domain.append(('active', '=', True))
        elif status == 'Inactive':
            domain += [('active', '=', False)]
        if search_name:
            domain.append(('name', 'ilike', search_name))
        if search_contact:
            domain.append(('contact_number', 'ilike', search_contact))

        allowed = {'name', 'added_on', 'contact_number', 'category', 'city'}
        if sort_field not in allowed:
            sort_field = 'added_on'
        order = f'{sort_field} {"desc" if sort_dir == "desc" else "asc"}, id desc'

        Model = request.env['tranzact.network.company'].with_context(active_test=False)
        total = Model.search_count(domain)
        offset = (int(page) - 1) * int(per_page)
        records = Model.search(domain, order=order, limit=int(per_page), offset=offset)

        result = []
        for r in records:
            result.append({
                'id': r.id,
                'name': r.name,
                'category': r.category or '',
                'city': r.city or '',
                'contact_number': r.contact_number or '',
                'tags': [{'id': t.id, 'name': t.name} for t in r.tag_ids],
                'added_on': r.added_on.strftime('%d/%m/%Y') if r.added_on else '',
                'active': r.active,
            })
        return {'companies': result, 'total': total}

    @http.route('/tranzact/network/company/create', type='json', auth='user', methods=['POST'])
    def create_company(self, **vals):
        tag_ids = vals.pop('tag_ids', [])
        if tag_ids:
            vals['tag_ids'] = [(6, 0, [int(t) for t in tag_ids])]
        rec = request.env['tranzact.network.company'].create(vals)
        return {'id': rec.id, 'success': True}

    @http.route('/tranzact/network/company/delete', type='json', auth='user', methods=['POST'])
    def delete_company(self, company_id, **kwargs):
        rec = request.env['tranzact.network.company'].browse(int(company_id))
        if rec.exists():
            rec.unlink()
        return {'success': True}

    @http.route('/tranzact/network/company/detail', type='json', auth='user', methods=['POST'])
    def get_company_detail(self, company_id, **kwargs):
        rec = request.env['tranzact.network.company'].browse(int(company_id))
        if not rec.exists():
            return {'success': False, 'error': 'Not found'}
        return {
            'success': True,
            'company': {
                'id': rec.id,
                'name': rec.name,
                'category': rec.category,
                'email': rec.email or '',
                'contact_number': rec.contact_number or '',
                'gst_number': rec.gst_number or '',
                'gst_type': rec.gst_type or 'Regular',
                'address_line_1': rec.address_line_1 or '',
                'address_line_2': rec.address_line_2 or '',
                'city': rec.city or '',
                'state_name': rec.state_name or '',
                'pincode': rec.pincode or '',
                'country_name': rec.country_name or 'India',
                'contact_person_name': rec.contact_person_name or '',
                'contact_person_email': rec.contact_person_email or '',
                'contact_person_phone': rec.contact_person_phone or '',
                'reference': rec.reference or '',
                'tcs': rec.tcs or 'none',
                'opening_balance_payable': rec.opening_balance_payable,
                'opening_balance_receivable': rec.opening_balance_receivable,
                'tags': [{'id': t.id, 'name': t.name} for t in rec.tag_ids],
                'billing_addresses': [{
                    'id': a.id, 'label': a.label or '', 'gst_number': a.gst_number or '',
                    'line1': a.line1 or '', 'line2': a.line2 or '', 'city': a.city or '',
                    'state_name': a.state_name or '', 'pincode': a.pincode or '',
                    'country_name': a.country_name or 'India', 'gst_type': a.gst_type or 'Regular',
                } for a in rec.billing_address_ids],
                'delivery_locations': [{
                    'id': a.id, 'label': a.label or '', 'gst_number': a.gst_number or '',
                    'line1': a.line1 or '', 'line2': a.line2 or '', 'city': a.city or '',
                    'state_name': a.state_name or '', 'pincode': a.pincode or '',
                    'country_name': a.country_name or 'India', 'gst_type': a.gst_type or 'Regular',
                } for a in rec.delivery_location_ids],
                'additional_contacts': [{
                    'id': c.id, 'name': c.name, 'last_name': c.last_name or '',
                    'email': c.email or '', 'phone': c.phone or '',
                } for c in rec.additional_contact_ids],
            }
        }

    @http.route('/tranzact/network/company/update', type='json', auth='user', methods=['POST'])
    def update_company(self, company_id, **vals):
        rec = request.env['tranzact.network.company'].browse(int(company_id))
        if not rec.exists():
            return {'success': False}
        tag_ids = vals.pop('tag_ids', None)
        if tag_ids is not None:
            vals['tag_ids'] = [(6, 0, [int(t) for t in tag_ids])]
        rec.write(vals)
        return {'success': True}

    @http.route('/tranzact/network/address/create', type='json', auth='user', methods=['POST'])
    def create_address(self, company_id, address_type, **vals):
        vals['company_id'] = int(company_id)
        vals['address_type'] = address_type
        rec = request.env['tranzact.network.address'].create(vals)
        return {'success': True, 'id': rec.id}

    @http.route('/tranzact/network/address/update', type='json', auth='user', methods=['POST'])
    def update_address(self, address_id, **vals):
        rec = request.env['tranzact.network.address'].browse(int(address_id))
        if rec.exists():
            rec.write(vals)
        return {'success': True}

    @http.route('/tranzact/network/address/delete', type='json', auth='user', methods=['POST'])
    def delete_address(self, address_id, **kwargs):
        rec = request.env['tranzact.network.address'].browse(int(address_id))
        if rec.exists():
            rec.unlink()
        return {'success': True}

    @http.route('/tranzact/network/contact/create', type='json', auth='user', methods=['POST'])
    def create_contact(self, company_id, name, last_name='', email='', phone='', **kwargs):
        rec = request.env['tranzact.network.contact'].create({
            'company_id': int(company_id), 'name': name, 'last_name': last_name,
            'email': email, 'phone': phone,
        })
        return {'success': True, 'id': rec.id}

    @http.route('/tranzact/network/contact/update', type='json', auth='user', methods=['POST'])
    def update_contact(self, contact_id, **vals):
        rec = request.env['tranzact.network.contact'].browse(int(contact_id))
        if rec.exists():
            rec.write(vals)
        return {'success': True}

    @http.route('/tranzact/network/contact/delete', type='json', auth='user', methods=['POST'])
    def delete_contact(self, contact_id, **kwargs):
        rec = request.env['tranzact.network.contact'].browse(int(contact_id))
        if rec.exists():
            rec.unlink()
        return {'success': True}

    @http.route('/tranzact/network/tags', type='json', auth='user', methods=['POST'])
    def get_tags(self, **kwargs):
        tags = request.env['tranzact.network.tag'].search([])
        return {'tags': [{'id': t.id, 'name': t.name} for t in tags]}

    @http.route('/tranzact/network/tag/create', type='json', auth='user', methods=['POST'])
    def create_tag(self, name, **kwargs):
        tag = request.env['tranzact.network.tag'].create({'name': name.strip()})
        return {'id': tag.id, 'name': tag.name}

    @http.route('/tranzact/network/gst/lookup', type='json', auth='user', methods=['POST'])
    def gst_lookup(self, gstin, **kwargs):
        gstin = (gstin or '').strip().upper()
        if not re.match(r'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$', gstin):
            return {'success': False, 'error': 'Invalid GSTIN format.'}

        state_code = gstin[:2]
        state_name = GST_STATE_MAP.get(state_code, '')

        def _split_address(adr_str, state_name):
            # adr format: "SHOP NO. 26, AREA, STREET, CITY, City, State, 462022"
            parts = [p.strip() for p in adr_str.split(',') if p.strip()]
            pincode, city, adr1, adr2 = '', '', '', ''
            # Strip pincode from end
            if parts and re.match(r'^\d{6}$', parts[-1]):
                pincode = parts.pop()
            # Strip state from end (matches known state name)
            if parts and state_name and parts[-1].lower() == state_name.lower():
                parts.pop()
            # Strip duplicate city (proper-case version often follows all-caps city)
            if len(parts) >= 2 and parts[-1].lower() == parts[-2].lower():
                parts.pop()
            # Last remaining part is city
            if parts:
                city = parts.pop()
            # Split remaining into two address lines
            mid = max(1, len(parts) // 2)
            adr1 = ', '.join(parts[:mid])
            adr2 = ', '.join(parts[mid:])
            return adr1, adr2, city, pincode

        # Primary: gst.jamku.app — free, no API key, works from Docker
        try:
            resp = _requests.get(
                f'https://gst.jamku.app/api/gstin/{gstin}',
                headers={'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0'},
                timeout=10,
            )
            if resp.status_code == 200:
                payload = resp.json()
                if payload.get('success') and payload.get('data'):
                    d = payload['data']
                    company_name = d.get('tradeName') or d.get('lgnm', '')
                    adr1, adr2, city, pincode = _split_address(d.get('adr', ''), state_name)
                    return {
                        'success': True,
                        'company_name': company_name,
                        'address_line_1': adr1,
                        'address_line_2': adr2,
                        'city': city,
                        'pincode': pincode or str(d.get('pincode', '')),
                        'state_name': state_name,
                        'gst_type': d.get('dty', 'Regular'),
                        'gst_status': d.get('sts', ''),
                    }
        except Exception:
            pass

        # Fallback: auto-fill state from GSTIN prefix only
        return {
            'success': True,
            'partial': True,
            'state_name': state_name,
            'company_name': '',
            'address_line_1': '',
            'address_line_2': '',
            'city': '',
            'pincode': '',
            'gst_type': 'Regular',
        }

from odoo import http, fields
from odoo.exceptions import UserError, ValidationError
from odoo.http import request


STATUS_LABELS = {'available': 'Available', 'assigned': 'Assigned',
                 'in_repair': 'In Repair', 'retired': 'Retired'}
CONDITION_LABELS = {'new': 'New', 'good': 'Good', 'fair': 'Fair', 'poor': 'Poor'}


def _asset_row(asset):
    return {
        'id': asset.id,
        'name': asset.name or '',
        'category': asset.category_id.name or '',
        'category_id': asset.category_id.id,
        'serial_number': asset.serial_number or '',
        'status': asset.status,
        'status_label': STATUS_LABELS.get(asset.status, asset.status),
        'condition': asset.condition or '',
        'condition_label': CONDITION_LABELS.get(asset.condition, ''),
        'location': asset.location or '',
        'purchase_cost': asset.purchase_cost or 0.0,
        'purchase_date': fields.Date.to_string(asset.purchase_date) if asset.purchase_date else '',
        'warranty_until': fields.Date.to_string(asset.warranty_until) if asset.warranty_until else '',
        'employee_id': asset.employee_id.id or False,
        'employee': asset.employee_id.name or '',
        'assigned_date': fields.Date.to_string(asset.assigned_date) if asset.assigned_date else '',
        'book_value': asset.book_value or 0.0,
    }


class KredilyAssetApi(http.Controller):
    """JSON endpoints behind the Asset Management hub (Kredily-style screens).

    These run with the logged-in user's rights, so the model access rules apply.
    Business errors are returned as {'error': ...} so the UI can show them inline.
    """

    def _error(self, exc):
        msg = exc.args[0] if exc.args else str(exc)
        return {'error': str(msg)}

    @http.route('/kredily/assets/list', type='json', auth='user')
    def assets_list(self, status=None, search=None, category_id=None, limit=200, offset=0):
        domain = []
        if status and status != 'all':
            domain.append(('status', '=', status))
        if category_id:
            domain.append(('category_id', '=', int(category_id)))
        if search:
            domain += ['|', '|', ('name', 'ilike', search), ('serial_number', 'ilike', search),
                       ('employee_id.name', 'ilike', search)]
        Asset = request.env['kredily.asset']
        total = Asset.search_count(domain)
        assets = Asset.search(domain, limit=int(limit), offset=int(offset), order='id desc')
        return {'total': total, 'rows': [_asset_row(a) for a in assets]}

    @http.route('/kredily/assets/categories', type='json', auth='user')
    def assets_categories(self):
        cats = request.env['kredily.asset.category'].search([], order='name')
        return {'rows': [{'id': c.id, 'name': c.name, 'asset_count': c.asset_count} for c in cats]}

    @http.route('/kredily/assets/category/create', type='json', auth='user')
    def assets_category_create(self, name):
        try:
            name = (name or '').strip()
            if not name:
                raise UserError('Enter a category name.')
            cat = request.env['kredily.asset.category'].create({'name': name})
            return {'id': cat.id}
        except (UserError, ValidationError) as e:
            return self._error(e)

    @http.route('/kredily/assets/create', type='json', auth='user')
    def assets_create(self, vals):
        try:
            vals = dict(vals or {})
            if not (vals.get('name') or '').strip():
                raise UserError('Asset name is required.')
            if not (vals.get('serial_number') or '').strip():
                raise UserError('Serial number is required.')
            if not vals.get('category_id'):
                raise UserError('Choose a category.')
            clean = {
                'name': vals['name'].strip(),
                'category_id': int(vals['category_id']),
                'serial_number': vals['serial_number'].strip(),
                'purchase_cost': float(vals.get('purchase_cost') or 0.0),
                'purchase_date': vals.get('purchase_date') or False,
                'warranty_until': vals.get('warranty_until') or False,
                'condition': vals.get('condition') or 'good',
                'location': (vals.get('location') or '').strip() or False,
            }
            asset = request.env['kredily.asset'].create(clean)
            asset._log('Registered')
            return {'row': _asset_row(asset)}
        except (UserError, ValidationError) as e:
            return self._error(e)

    @http.route('/kredily/assets/import', type='json', auth='user')
    def assets_import(self, rows):
        """Bulk create from parsed CSV rows. Each row needs name, category, serial_number."""
        Asset = request.env['kredily.asset']
        Category = request.env['kredily.asset.category']
        created, errors = 0, []
        for i, row in enumerate(rows or [], start=1):
            try:
                with request.env.cr.savepoint():
                    cat_name = (row.get('category') or '').strip()
                    if not cat_name:
                        raise UserError('category is empty')
                    cat = Category.search([('name', '=ilike', cat_name)], limit=1) or \
                        Category.create({'name': cat_name})
                    asset = Asset.create({
                        'name': (row.get('name') or '').strip() or cat_name,
                        'category_id': cat.id,
                        'serial_number': (row.get('serial_number') or '').strip(),
                        'purchase_cost': float(row.get('purchase_cost') or 0.0),
                        'purchase_date': row.get('purchase_date') or False,
                        'warranty_until': row.get('warranty_until') or False,
                        'condition': (row.get('condition') or 'good').strip().lower(),
                        'location': (row.get('location') or '').strip() or False,
                    })
                    asset._log('Imported')
                created += 1
            except Exception as e:  # noqa: BLE001 - report per-row failures, keep going
                msg = e.args[0] if getattr(e, 'args', None) else str(e)
                errors.append({'row': i, 'error': str(msg)})
        return {'created': created, 'errors': errors}

    @http.route('/kredily/assets/action', type='json', auth='user')
    def assets_action(self, asset_id, op, employee_id=None):
        try:
            asset = request.env['kredily.asset'].browse(int(asset_id)).exists()
            if not asset:
                raise UserError('Asset not found.')
            if op == 'assign':
                employee = request.env['hr.employee'].browse(int(employee_id or 0)).exists()
                if not employee:
                    raise UserError('Choose an employee to assign to.')
                asset.action_assign(employee)
            elif op == 'return':
                asset.action_return()
            elif op == 'repair':
                asset.action_repair()
            elif op == 'repaired':
                asset.action_repaired()
            elif op == 'retire':
                asset.action_retire()
            else:
                raise UserError('Unknown action.')
            return {'row': _asset_row(asset)}
        except UserError as e:
            return self._error(e)

    @http.route('/kredily/assets/employees', type='json', auth='user')
    def assets_employees(self, term=None):
        domain = [('active', '=', True)]
        if term:
            domain.append(('name', 'ilike', term))
        emps = request.env['hr.employee'].search(domain, limit=30, order='name')
        return {'rows': [{'id': e.id, 'name': e.name} for e in emps]}

    @http.route('/kredily/assets/requests', type='json', auth='user')
    def assets_requests(self, state=None):
        domain = [('state', '=', state)] if state and state != 'all' else []
        reqs = request.env['kredily.asset.request'].search(domain, limit=200, order='id desc')
        labels = {'pending': 'Pending', 'approved': 'Approved', 'rejected': 'Rejected'}
        return {'rows': [{
            'id': r.id,
            'employee': r.employee_id.name or '',
            'category': r.category_id.name or '',
            'reason': r.reason or '',
            'request_date': fields.Date.to_string(r.request_date) if r.request_date else '',
            'state': r.state,
            'state_label': labels.get(r.state, r.state),
            'asset': r.asset_id.name or '',
        } for r in reqs]}

    @http.route('/kredily/assets/request/action', type='json', auth='user')
    def assets_request_action(self, request_id, op):
        try:
            req = request.env['kredily.asset.request'].browse(int(request_id)).exists()
            if not req:
                raise UserError('Request not found.')
            if op == 'approve':
                req.action_approve()
            elif op == 'reject':
                req.action_reject()
            else:
                raise UserError('Unknown action.')
            return {'ok': True}
        except UserError as e:
            return self._error(e)

from odoo import http
from odoo.http import request
import json


class PayrollSettingsController(http.Controller):

    @http.route('/payroll-settings', type='http', auth='public', website=True)
    def payroll_settings(self, **kwargs):
        return request.render('kredily_payroll.payroll_settings_page', {})

    @http.route('/payroll/declaration', type='http', auth='public', website=True)
    def payroll_declaration(self, **kwargs):
        return request.render('kredily_payroll.declaration_page', {})

    @http.route('/payroll/declaration/audit-history', type='json', auth='user', methods=['POST'])
    def get_audit_history(self, **kwargs):
        cron_records = request.env['ir.cron'].sudo().search([
            ('name', 'ilike', 'salary'),
        ], limit=50)

        rows = []
        for cron in cron_records:
            rows.append({
                'schedule_on': cron.nextcall.strftime('%B %d, %Y, %I:%M %p') if cron.nextcall else '',
                'request_type': cron.name or '',
                'status': 'Active' if cron.active else 'Inactive',
                'pass': 1,
                'fail': 0,
                'actioned_by': cron.user_id.name if cron.user_id else '',
            })

        # Also add ir.actions.server type payroll jobs
        server_actions = request.env['ir.actions.server'].sudo().search([
            ('name', 'ilike', 'salary'),
        ], limit=20)
        for act in server_actions:
            rows.append({
                'schedule_on': '',
                'request_type': act.name or '',
                'status': 'Completed',
                'pass': 1,
                'fail': 0,
                'actioned_by': act.create_uid.name if act.create_uid else '',
            })

        return {'records': rows, 'total': len(rows)}

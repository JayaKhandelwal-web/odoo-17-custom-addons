import logging

from odoo import api, fields, models, SUPERUSER_ID
from odoo.exceptions import AccessDenied
from odoo.http import request

_logger = logging.getLogger(__name__)


class ResUsers(models.Model):
    _inherit = 'res.users'

    # JSON blob for the Edit user page extras (signature, phone link, notifications, daily email, salesperson).
    transporters_prefs = fields.Text(string='Transporters Preferences')

    @classmethod
    def _login(cls, db, login, password, user_agent_env):
        try:
            return super()._login(db, login, password, user_agent_env)
        except AccessDenied:
            cls._transporters_record_failed_login(login, password)
            raise

    @classmethod
    def _transporters_record_failed_login(cls, login, password):
        # Written on its own cursor and committed, because the failed login itself rolls back its transaction.
        ip = request.httprequest.environ.get('REMOTE_ADDR') if request else False
        try:
            with cls.pool.cursor() as cr:
                env = api.Environment(cr, SUPERUSER_ID, {})
                user = env['res.users'].search(env['res.users']._get_login_domain(login or ''), limit=1) if login else env['res.users']
                if not password:
                    reason = 'empty_password'
                elif user:
                    reason = 'bad_password'
                else:
                    reason = 'unknown_user'
                env['transporters.failed.login'].create({
                    'login': (login or '')[:128],
                    'reason': reason,
                    'ip': ip or False,
                    'user_id': user.id or False,
                })
                cr.commit()
        except Exception:
            _logger.exception('Could not record a failed login')

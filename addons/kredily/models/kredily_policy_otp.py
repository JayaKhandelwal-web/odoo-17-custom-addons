import hashlib
import secrets
from datetime import timedelta

from odoo import models, fields, api


class KredilyPolicyOtp(models.Model):
    """One-time code an employee receives by email before accepting a company policy."""
    _name = 'kredily.policy.otp'
    _description = 'Kredily Policy Acceptance OTP'
    _order = 'id desc'

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade', index=True)
    policy_id = fields.Many2one('kredily.company.policy', required=True, ondelete='cascade')
    code_hash = fields.Char(required=True)
    expires_at = fields.Datetime(required=True)
    attempts = fields.Integer(default=0)

    OTP_TTL_MINUTES = 10
    MAX_ATTEMPTS = 5

    @staticmethod
    def _hash(code):
        return hashlib.sha256(code.encode('utf-8')).hexdigest()

    @api.model
    def issue(self, employee, policy):
        """Replace any open code for this employee/policy and return the plain code."""
        self.sudo().search([('employee_id', '=', employee.id), ('policy_id', '=', policy.id)]).unlink()
        code = '%06d' % secrets.randbelow(1000000)
        self.sudo().create({
            'employee_id': employee.id,
            'policy_id': policy.id,
            'code_hash': self._hash(code),
            'expires_at': fields.Datetime.now() + timedelta(minutes=self.OTP_TTL_MINUTES),
        })
        return code

    @api.model
    def check(self, employee, policy, code):
        """Return (ok, message). A correct code is consumed."""
        rec = self.sudo().search([('employee_id', '=', employee.id), ('policy_id', '=', policy.id)],
                                 order='id desc', limit=1)
        if not rec:
            return False, 'No code was requested. Send a new code.'
        if rec.expires_at < fields.Datetime.now():
            rec.unlink()
            return False, 'This code has expired. Request a new one.'
        if rec.attempts >= self.MAX_ATTEMPTS:
            rec.unlink()
            return False, 'Too many wrong attempts. Request a new code.'
        if rec.code_hash != self._hash((code or '').strip()):
            rec.attempts += 1
            return False, 'Wrong code. Check the email and try again.'
        rec.unlink()
        return True, ''

import json
from odoo import models, fields, api


class TranzactUserPermission(models.Model):
    _name = 'tranzact.user.permission'
    _description = 'TranZact User Permission Settings'
    _rec_name = 'user_id'

    user_id = fields.Many2one(
        'res.users', string='User', required=True,
        ondelete='cascade', index=True
    )
    permissions_json = fields.Text(
        string='Permissions (JSON)',
        help='JSON object mapping "key_level" → true/false for each permission'
    )

    _sql_constraints = [
        ('unique_user', 'UNIQUE(user_id)', 'Each user can only have one permission record.')
    ]

    def get_checked_map(self):
        """Return the permissions dict for this record. Empty dict if not set."""
        self.ensure_one()
        if not self.permissions_json:
            return {}
        try:
            return json.loads(self.permissions_json)
        except Exception:
            return {}

    @api.model
    def get_or_create_for_user(self, user_id):
        """Return the permission record for user_id, creating one if absent."""
        rec = self.search([('user_id', '=', user_id)], limit=1)
        if not rec:
            rec = self.create({'user_id': user_id, 'permissions_json': '{}'})
        return rec

    @api.model
    def save_for_user(self, user_id, checked_map):
        """Upsert the permission record for user_id with the given checked_map."""
        rec = self.search([('user_id', '=', user_id)], limit=1)
        data = json.dumps(checked_map)
        if rec:
            rec.write({'permissions_json': data})
        else:
            self.create({'user_id': user_id, 'permissions_json': data})
        return True

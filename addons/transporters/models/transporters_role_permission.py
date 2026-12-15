from odoo import fields, models


class TransportersRolePermission(models.Model):
    """Saved permission set for a Transporters role (Edit role permissions page)."""
    _name = 'transporters.role.permission'
    _description = 'Transporters Role Permissions'
    _rec_name = 'role_name'

    role_name = fields.Char(string='Role', required=True, index=True)
    # JSON: {"superAdmin": bool, "actions": {"orders.view": true, ...}}
    perms = fields.Text(string='Permissions (JSON)', default='{}')

    _sql_constraints = [
        ('role_name_uniq', 'unique(role_name)', 'This role already has a permission record.'),
    ]

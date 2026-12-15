from odoo import api, fields, models, _
from odoo.exceptions import UserError

ROLES = [('none', 'No access'), ('viewer', 'Viewer'), ('manager', 'Manager'), ('admin', 'Administrator')]


class ResUsers(models.Model):
    _inherit = 'res.users'

    cctv_role = fields.Selection(ROLES, string='CCTV access', compute='_compute_cctv_role', inverse='_inverse_cctv_role',
                                 help='Viewer: live view and recordings. Manager: also adds/changes cameras and settings. '
                                      'Administrator: also decides who gets which role.')

    cctv_only = fields.Boolean(string='Only CCTV', compute='_compute_cctv_only', inverse='_inverse_cctv_only',
                               help='Switch on: this user sees only the CCTV app (all other apps are hidden) and lands on the Live Wall.')

    @api.depends('groups_id')
    def _compute_cctv_only(self):
        grp = self.env.ref('jftech_cctv.group_jftech_cctv_only')
        for user in self:
            user.cctv_only = grp in user.groups_id

    def _inverse_cctv_only(self):
        grp = self.env.ref('jftech_cctv.group_jftech_cctv_only')
        wall = self.env.ref('jftech_cctv.action_jftech_live_wall')
        for user in self:
            if user.cctv_only:
                user.sudo().write({'groups_id': [(4, grp.id)], 'action_id': wall.id})
            else:
                vals = {'groups_id': [(3, grp.id)]}
                if user.sudo().action_id.id == wall.id:
                    vals['action_id'] = False
                user.sudo().write(vals)

    def _cctv_groups(self):
        return {'viewer': self.env.ref('jftech_cctv.group_jftech_cctv_user'),
                'manager': self.env.ref('jftech_cctv.group_jftech_cctv_manager'),
                'admin': self.env.ref('jftech_cctv.group_jftech_cctv_admin')}

    @api.depends('groups_id')
    def _compute_cctv_role(self):
        g = self._cctv_groups()
        for user in self:
            ids = set(user.groups_id.ids)
            role = 'none'
            if g['viewer'].id in ids:
                role = 'viewer'
            if g['manager'].id in ids:
                role = 'manager'
            if g['admin'].id in ids:
                role = 'admin'
            user.cctv_role = role

    def _inverse_cctv_role(self):
        g = self._cctv_groups()
        for user in self:
            role = user.cctv_role or 'none'
            keep = {'viewer': [g['viewer']], 'manager': [g['viewer'], g['manager']],
                    'admin': [g['viewer'], g['manager'], g['admin']], 'none': []}[role]
            cmds = [(3, grp.id) for grp in g.values() if grp not in keep] + [(4, grp.id) for grp in keep]
            user.sudo().write({'groups_id': cmds})

    def write(self, vals):
        # Only the CCTV Administrator may change CCTV roles, and a role change does not need rights on all users.
        if 'cctv_role' in vals or 'cctv_only' in vals:
            if not self.env.user.has_group('jftech_cctv.group_jftech_cctv_admin'):
                raise UserError(_('Only a CCTV Administrator can change who has access to CCTV.'))
            if 'cctv_only' in vals and vals['cctv_only'] and self.env.user in self:
                raise UserError(_('You cannot switch on "Only CCTV" for yourself: all your other apps would disappear.'))
            if 'cctv_role' in vals:
                if self.env.user in self and vals['cctv_role'] != 'admin':
                    raise UserError(_('You cannot remove your own Administrator role: you would lock yourself out.'))
                if vals['cctv_role'] != 'admin':
                    admins = self.env.ref('jftech_cctv.group_jftech_cctv_admin').sudo().users.filtered('active')
                    if not (admins - self.sudo()):
                        raise UserError(_('At least one CCTV Administrator must remain.'))
            if set(vals) <= {'cctv_role', 'cctv_only'}:
                return super(ResUsers, self.sudo()).write(vals)
        return super().write(vals)

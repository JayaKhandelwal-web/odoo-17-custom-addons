from odoo import api, models


class IrUiMenu(models.Model):
    _inherit = 'ir.ui.menu'

    @api.model
    def _visible_menu_ids(self, debug=False):
        """For a user in the group "Only CCTV", show the CCTV app and nothing else (all other apps disappear from the
        app list). Everybody else sees exactly what they saw before."""
        visible = super()._visible_menu_ids(debug)
        if self.env.user.has_group('jftech_cctv.group_jftech_cctv_only'):
            root = self.env.ref('jftech_cctv.menu_jftech_root', raise_if_not_found=False)
            if root:
                allowed = set(self.sudo().with_context(**{'ir.ui.menu.full_list': True})
                              .search([('id', 'child_of', root.id)]).ids)
                visible = set(visible) & allowed
        return visible

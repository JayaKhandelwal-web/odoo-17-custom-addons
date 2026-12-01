# -*- coding: utf-8 -*-

from odoo import http
from odoo.http import request


class AnnapurnaProfileController(http.Controller):
    """Website pages that embed the Kredily Company Profile and My Profile screens."""

    def _render_embed(self, title, action_xmlid):
        action = request.env.ref('annapurna_travels.%s' % action_xmlid)
        embed_url = '/web#action=%d' % action.id
        return request.render('annapurna_travels.profile_embed_page', {
            'title': title,
            'embed_url': embed_url,
        })

    @http.route('/annapurna/company-profile', type='http', auth='user', website=True)
    def company_profile(self, **kw):
        return self._render_embed('Company Profile', 'action_annapurna_company_profile')

    @http.route('/annapurna/my-profile', type='http', auth='user', website=True)
    def my_profile(self, **kw):
        return self._render_embed('My Profile', 'action_annapurna_my_profile')

    @http.route('/annapurna/dashboard', type='http', auth='user', website=True)
    def dashboard(self, **kw):
        """Opens the real Kredily dashboard, so logic and data match exactly.

        Full-page redirect rather than an iframe: the browser refuses to frame
        the Odoo backend here, so the embed would show a blank box.
        """
        action = request.env.ref('kredily.action_kredily_dashboard', raise_if_not_found=False)
        if not action:
            return request.redirect('/')
        return request.redirect('/web#action=%d' % action.id)

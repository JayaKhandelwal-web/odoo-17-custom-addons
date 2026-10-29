# -*- coding: utf-8 -*-
from odoo import api, models


class HrEmployeeDocument(models.Model):
    _inherit = 'hr.employee.document'

    def _link_attachments(self):
        """Tie every uploaded file to its document record.

        A file with no record id is readable only by its uploader or a system
        administrator, so other users get an access error on it. Linking it to
        the document makes file access follow the document's own access rules.
        """
        for doc in self:
            unlinked = doc.doc_attachment_ids.filtered(lambda a: not a.res_id)
            if unlinked:
                unlinked.sudo().write({'res_model': self._name, 'res_id': doc.id})

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        records._link_attachments()
        return records

    def write(self, vals):
        result = super().write(vals)
        if 'doc_attachment_ids' in vals:
            self._link_attachments()
        return result

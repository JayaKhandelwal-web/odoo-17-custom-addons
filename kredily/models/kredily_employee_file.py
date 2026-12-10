from odoo import models, fields


class KredilyEmployeeFile(models.Model):
    _name = 'kredily.employee.file'
    _description = 'Kredily Employee File Manager Upload'
    _order = 'id desc'

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade')
    name = fields.Char(string='File Name', required=True)
    attachment = fields.Binary(string='File', required=True)
    attachment_filename = fields.Char(string='Attachment File Name')
    uploaded_by = fields.Char(string='Uploaded By')

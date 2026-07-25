from odoo import models, fields


class KredilyEmployeeDocument(models.Model):
    _name = 'kredily.employee.document'
    _description = 'Kredily Employee Uploaded Document'
    _order = 'id desc'

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade')
    category = fields.Selection([
        ('id_proof', 'ID Proof'),
        ('certification', 'Certification'),
        ('work', 'Work'),
        ('policy', 'Policy'),
    ], string='Category', default='id_proof')
    doc_type = fields.Char(string='Type')
    doc_id_number = fields.Char(string='ID')
    description = fields.Text(string='Description')
    uploaded_by = fields.Char(string='Uploaded By')
    verification = fields.Selection([
        ('pending', 'Pending'),
        ('verified', 'Verified'),
        ('rejected', 'Rejected'),
    ], string='Verification', default='pending')
    use_for_photo_id = fields.Boolean(string='Use as Photo ID')
    use_for_dob = fields.Boolean(string='Use as Date of Birth')
    use_for_current_address = fields.Boolean(string='Use as Current Address')
    use_for_permanent_address = fields.Boolean(string='Use as Permanent Address')
    attachment = fields.Binary(string='File')
    attachment_filename = fields.Char(string='File Name')

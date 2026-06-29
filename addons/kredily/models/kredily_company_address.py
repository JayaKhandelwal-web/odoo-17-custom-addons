from odoo import models, fields


class KredilyCompanyAddress(models.Model):
    _name = 'kredily.company.address'
    _description = 'Kredily Company Address'
    _order = 'sequence asc, id asc'

    company_id = fields.Many2one('res.company', required=True, ondelete='cascade')
    title = fields.Char(string='Title', required=True)
    kind = fields.Selection([
        ('registered', 'Registered Office'),
        ('corporate', 'Corporate Office'),
        ('custom', 'Custom'),
    ], string='Kind', default='custom', required=True)
    sequence = fields.Integer(string='Sequence', default=10)
    address_line1 = fields.Char(string='Address Line 1')
    address_line2 = fields.Char(string='Address Line 2')
    city = fields.Char(string='City')
    state = fields.Char(string='State')
    country = fields.Char(string='Country')
    pincode = fields.Char(string='Pincode')

    def _to_dict(self):
        return {
            'id': self.id,
            'title': self.title,
            'kind': self.kind,
            'address_line1': self.address_line1 or '',
            'address_line2': self.address_line2 or '',
            'city': self.city or '',
            'state': self.state or '',
            'country': self.country or '',
            'pincode': self.pincode or '',
            'deletable': self.kind == 'custom',
        }

from odoo import models, fields


class KredilyAnnouncement(models.Model):
    _name = 'kredily.announcement'
    _description = 'Kredily Company Announcement'
    _order = 'create_date desc'

    company_id = fields.Many2one('res.company', required=True, ondelete='cascade')
    message = fields.Text(string='Message', required=True)
    posted_by = fields.Char(string='Posted By')
    active = fields.Boolean(string='Active', default=True)

    def _to_dict(self):
        return {
            'id': self.id,
            'message': self.message or '',
            'posted_by': self.posted_by or '',
            'create_date': self.create_date.strftime('%d %b %Y, %I:%M %p') if self.create_date else '',
            'created_iso': self.create_date.strftime('%Y-%m-%dT%H:%M:%SZ') if self.create_date else '',
        }

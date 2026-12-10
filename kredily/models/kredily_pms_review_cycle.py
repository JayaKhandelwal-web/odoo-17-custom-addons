from odoo import fields, models


class KredilyPmsReviewCycle(models.Model):
    _name = 'kredily.pms.review.cycle'
    _description = 'Kredily PMS Review Cycle'
    _order = 'evaluation_start desc, id desc'

    name = fields.Char(string='Review Cycle Name', required=True)
    status = fields.Selection([
        ('draft', 'Draft'),
        ('active', 'Active'),
        ('closed', 'Closed'),
    ], string='Status', default='draft', required=True)
    evaluation_start = fields.Date(string='Evaluation Cycle Start')
    evaluation_end = fields.Date(string='Evaluation Cycle End')

    def _to_dict(self):
        status_label = dict(self._fields['status'].selection).get(self.status, self.status)
        return {
            'id': self.id,
            'name': self.name,
            'status': status_label,
            'evaluation_start': self.evaluation_start.strftime('%d %b %Y') if self.evaluation_start else '',
            'evaluation_end': self.evaluation_end.strftime('%d %b %Y') if self.evaluation_end else '',
        }

from odoo import models, fields


class TransportersVehicleCheckForm(models.Model):
    _name = 'transporters.vehicle.check.form'
    _description = 'Vehicle Check Form'
    _order = 'id desc'

    name = fields.Char(string='Form name', required=True)
    audience = fields.Selection([
        ('all', 'All drivers'),
        ('categories', 'Only drivers in these categories'),
    ], string='Who completes it', default='all', required=True)
    categories = fields.Char(string='Driver categories')
    active = fields.Boolean(string='Active', default=True)
    intro = fields.Text(string='Intro text')
    closing = fields.Text(string='Closing text')
    question_ids = fields.One2many(
        'transporters.vehicle.check.question', 'form_id', string='Questions')
    company_id = fields.Many2one('res.company', default=lambda self: self.env.company)


class TransportersVehicleCheckQuestion(models.Model):
    _name = 'transporters.vehicle.check.question'
    _description = 'Vehicle Check Question'
    _order = 'sequence, id'

    form_id = fields.Many2one(
        'transporters.vehicle.check.form', required=True, ondelete='cascade')
    sequence = fields.Integer(default=10)
    text = fields.Char(string='Question', required=True)
    mode = fields.Selection([
        ('boolean', 'Yes / No'),
        ('number', 'Number'),
        ('text', 'Text'),
    ], string='Answer type', default='boolean', required=True)
    critical_when = fields.Selection([
        ('never', 'Never'),
        ('no', 'The answer is No'),
        ('yes', 'The answer is Yes'),
        ('written', 'Anything is written'),
        ('empty', 'It is left empty'),
        ('range', 'The number is outside the range'),
    ], string='Critical when', default='never', required=True)
    under = fields.Float(string='Critical below')
    over = fields.Float(string='Critical above')
    # Legacy flag, kept so existing questions are not lost.
    critical = fields.Boolean(string='Critical', default=False)

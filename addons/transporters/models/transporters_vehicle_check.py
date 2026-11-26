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
    critical = fields.Boolean(string='Critical', default=False)

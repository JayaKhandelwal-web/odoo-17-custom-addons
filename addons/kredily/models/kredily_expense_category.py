from odoo import fields, models


class KredilyExpenseCategory(models.Model):
    _name = 'kredily.expense.category'
    _description = 'Kredily Expense Category'
    _order = 'sequence, id'

    name = fields.Char(string='Category', required=True)
    icon = fields.Char(string='Icon', default='\U0001F9FE')
    sequence = fields.Integer(default=10)
    subcategory_ids = fields.One2many('kredily.expense.subcategory', 'category_id', string='Sub-categories')
    claim_ids = fields.One2many('kredily.expense.claim', 'category_id')


class KredilyExpenseSubcategory(models.Model):
    _name = 'kredily.expense.subcategory'
    _description = 'Kredily Expense Sub-category'
    _order = 'id'

    name = fields.Char(string='Sub-category', required=True)
    category_id = fields.Many2one('kredily.expense.category', required=True, ondelete='cascade')

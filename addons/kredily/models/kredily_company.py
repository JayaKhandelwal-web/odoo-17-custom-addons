from odoo import models, fields


class ResCompany(models.Model):
    _inherit = 'res.company'

    kredily_brand_name = fields.Char(string='Brand Name')
    kredily_domain_name = fields.Char(string='Domain Name')
    kredily_industry_type = fields.Char(string='Industry Type')
    kredily_linkedin_url = fields.Char(string='LinkedIn URL')
    kredily_facebook_url = fields.Char(string='Facebook URL')
    kredily_twitter_url = fields.Char(string='Twitter URL')

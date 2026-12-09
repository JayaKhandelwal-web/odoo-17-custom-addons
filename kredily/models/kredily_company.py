from odoo import models, fields


class ResCompany(models.Model):
    _inherit = 'res.company'

    kredily_brand_name = fields.Char(string='Brand Name')
    kredily_domain_name = fields.Char(string='Domain Name')
    kredily_industry_type = fields.Char(string='Industry Type')
    kredily_linkedin_url = fields.Char(string='LinkedIn URL')
    kredily_facebook_url = fields.Char(string='Facebook URL')
    kredily_twitter_url = fields.Char(string='Twitter URL')
    kredily_entity_type = fields.Char(string='Entity Type')
    kredily_cin = fields.Char(string='CIN')
    kredily_date_of_incorporation = fields.Date(string='Date of Incorporation')
    kredily_company_pan = fields.Char(string='Company PAN')
    kredily_pan_verified = fields.Boolean(string='PAN Verified', default=False)
    kredily_company_tan = fields.Char(string='Company TAN')
    kredily_tan_verified = fields.Boolean(string='TAN Verified', default=False)
    kredily_gst = fields.Char(string='GST')
    kredily_gst_verified = fields.Boolean(string='GST Verified', default=False)
    kredily_email_verified = fields.Boolean(string='Company Email Verified', default=False)
    kredily_phone_verified = fields.Boolean(string='Company Contact Verified', default=False)

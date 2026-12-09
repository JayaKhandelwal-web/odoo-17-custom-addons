from odoo import models, fields


class KredilyEmployeeEducation(models.Model):
    _name = 'kredily.employee.education'
    _description = 'Kredily Employee Education'
    _order = 'id desc'

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade')
    qualification_type = fields.Selection([
        ('high_school', 'High School'),
        ('diploma', 'Diploma'),
        ('graduate', 'Graduate'),
        ('post_graduate', 'Post Graduate'),
        ('doctorate', 'Doctorate'),
    ], string='Qualification Type')
    course_name = fields.Char(string='Course Name')
    course_type = fields.Selection([
        ('full_time', 'Full Time'),
        ('part_time', 'Part Time'),
        ('distance', 'Distance Learning'),
    ], string='Course Type')
    stream = fields.Char(string='Stream')
    course_start_date = fields.Date(string='Course Start Date')
    course_end_date = fields.Date(string='Course End Date')
    college_name = fields.Char(string='College Name')
    university_name = fields.Char(string='University Name')

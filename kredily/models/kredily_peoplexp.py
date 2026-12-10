from odoo import api, fields, models


class KredilyPeopleXPPost(models.Model):
    """A post on the PeopleXP feed."""
    _name = 'kredily.peoplexp.post'
    _description = 'Kredily PeopleXP Post'
    _order = 'create_date desc, id desc'

    content = fields.Text(string='Content', required=True)
    category = fields.Selection([
        ('general', 'General'),
        ('classifieds', 'Classifieds'),
        ('recognition', 'Recognition'),
        ('announce', 'Announce'),
        ('celebrate', 'Celebrate'),
    ], default='general', required=True)
    target = fields.Char(string='Post to', default='My Team')
    author_id = fields.Many2one('res.users', string='Author', default=lambda self: self.env.user,
                                required=True, ondelete='cascade', index=True)
    like_user_ids = fields.Many2many('res.users', 'kredily_peoplexp_post_like_rel',
                                     'post_id', 'user_id', string='Liked by')
    comment_count = fields.Integer(string='Comments', default=0)

    @api.model
    def _author_name(self, user):
        employee = user.employee_id
        return (employee.name if employee else user.name) or ''


class KredilyPeopleXPPulse(models.Model):
    """One mood pick per user per day (the 'How's your vibe today?' card)."""
    _name = 'kredily.peoplexp.pulse'
    _description = 'Kredily PeopleXP Pulse'

    user_id = fields.Many2one('res.users', required=True, ondelete='cascade', index=True)
    date = fields.Date(required=True, default=fields.Date.context_today, index=True)
    mood = fields.Selection([
        ('Great', 'Great'),
        ('Good', 'Good'),
        ('Okay', 'Okay'),
        ('Stressed', 'Stressed'),
        ('Burnt Out', 'Burnt Out'),
    ], required=True)

    _sql_constraints = [
        ('user_date_unique', 'unique(user_id, date)', 'Only one pulse per user per day.'),
    ]


class KredilyPeopleXPRecognition(models.Model):
    """A peer recognition (one employee recognises another for a culture value)."""
    _name = 'kredily.peoplexp.recognition'
    _description = 'Kredily PeopleXP Recognition'
    _order = 'create_date desc, id desc'

    giver_id = fields.Many2one('hr.employee', string='Given by', required=True, ondelete='cascade', index=True)
    receiver_id = fields.Many2one('hr.employee', string='Recognised', required=True, ondelete='cascade', index=True)
    value = fields.Selection([
        ('Ownership', 'Ownership'),
        ('Excellence', 'Excellence'),
        ('Teamwork', 'Teamwork'),
        ('Integrity', 'Integrity'),
        ('Innovation', 'Innovation'),
    ], required=True)
    message = fields.Text(string='Message')
    points = fields.Integer(string='Points', default=10)

from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

ROUNDS = [
    ('interview_1', 'Interview 1'),
    ('interview_2', 'Interview 2'),
    ('hr_round', 'HR Round'),
]

RECOMMENDATIONS = [
    ('strong_yes', 'Strong Yes'),
    ('yes', 'Yes'),
    ('maybe', 'Maybe'),
    ('no', 'No'),
    ('strong_no', 'Strong No'),
]

INTERVIEW_TYPES = [
    ('technical', 'Technical'),
    ('hr', 'HR Round'),
    ('video', 'Video Interview'),
    ('onsite', 'On-site'),
]

MIN_AVG_SCORE_FOR_OFFER = 3.0


class HiringJob(models.Model):
    _inherit = 'hr.job'

    kredily_req_state = fields.Selection(
        [('open', 'Open'), ('closed', 'Closed')],
        default='open',
        string='Requisition Status',
    )

    def action_kredily_close_requisition(self):
        self.write({'kredily_req_state': 'closed'})

    def action_kredily_reopen_requisition(self):
        self.write({'kredily_req_state': 'open'})


class HiringApplicant(models.Model):
    _inherit = 'hr.applicant'

    kredily_offer_state = fields.Selection(
        [
            ('none', 'No Offer'),
            ('pending', 'Awaiting Approval'),
            ('approved', 'Approved'),
            ('sent', 'Offer Sent'),
        ],
        default='none',
        string='Offer Status',
        copy=False,
    )
    kredily_interview_ids = fields.One2many(
        'kredily.hiring.interview', 'applicant_id', string='Interviews')
    kredily_scorecard_ids = fields.One2many(
        'kredily.hiring.scorecard', 'applicant_id', string='Scorecards')
    kredily_avg_score = fields.Float(
        string='Avg Score', compute='_compute_kredily_avg_score', digits=(4, 2))

    @api.depends('kredily_scorecard_ids.score')
    def _compute_kredily_avg_score(self):
        for applicant in self:
            scores = applicant.kredily_scorecard_ids.mapped('score')
            applicant.kredily_avg_score = sum(scores) / len(scores) if scores else 0.0

    def _kredily_check_manager(self):
        if not self.env.user.has_group('hr_recruitment.group_hr_recruitment_manager'):
            raise UserError("Only a Recruitment Manager can approve offers.")

    @api.model
    def get_kredily_hub_stats(self):
        """Everything the Hiring Hub shows: tile counts, funnel, needs-action counts,
        recent candidates and upcoming interviews."""
        now = fields.Datetime.now()
        week_end = now + timedelta(days=7)
        stale_before = now - timedelta(days=7)
        Applicant = self.env['hr.applicant']
        Interview = self.env['kredily.hiring.interview']
        Stage = self.env['hr.recruitment.stage']

        total = Applicant.search_count([])
        funnel = []
        for stage in Stage.search([], order='sequence, id'):
            count = Applicant.search_count([('stage_id', '=', stage.id)])
            funnel.append({
                'stage_id': stage.id,
                'name': stage.name,
                'count': count,
                'pct': round(100.0 * count / total) if total else 0,
            })

        recent = Applicant.search([], order='create_date desc, id desc', limit=5)
        upcoming = Interview.search(
            [('state', '=', 'scheduled'), ('scheduled_at', '>=', now)],
            order='scheduled_at, id', limit=5)

        sources = {}
        for applicant in Applicant.search([]):
            label = applicant.source_id.name or 'Direct'
            sources[label] = sources.get(label, 0) + 1

        return {
            'sources': sorted(
                [{'name': name, 'count': count} for name, count in sources.items()],
                key=lambda s: -s['count']),
            'tiles': {
                'my_requisitions': self.env['hr.job'].search_count(
                    [('user_id', '=', self.env.uid), ('kredily_req_state', '=', 'open')]),
                'in_pipeline': Applicant.search_count([('stage_id.fold', '=', False)]),
                'interviews_week': Interview.search_count(
                    [('state', '=', 'scheduled'), ('scheduled_at', '>=', now),
                     ('scheduled_at', '<', week_end)]),
                'needs_scorecards': Applicant.search_count([('kredily_scorecard_ids', '=', False)]),
                'pending_approvals': Applicant.search_count([('kredily_offer_state', '=', 'pending')]),
                'offers_out': Applicant.search_count([('kredily_offer_state', '=', 'sent')]),
            },
            'funnel': funnel,
            'total_applied': total,
            'needs_action': {
                'new_to_review': Applicant.search_count([('stage_id.name', 'in', ['New', 'Applied'])]),
                'stalled': Applicant.search_count([('date_last_stage_update', '<', stale_before),
                                                   ('stage_id.fold', '=', False)]),
                'to_schedule': Applicant.search_count(
                    [('stage_id.name', 'in', ['Screened', 'Interview 1', 'Interview 2']),
                     ('kredily_interview_ids', '=', False)]),
                'offers_pending': Applicant.search_count([('kredily_offer_state', '=', 'pending')]),
                'scorecards_due': Applicant.search_count(
                    [('stage_id.name', 'in', ['Interview 1', 'Interview 2', 'HR Round']),
                     ('kredily_scorecard_ids', '=', False)]),
            },
            'recent': [{'id': a.id, 'name': a.partner_name or a.display_name,
                        'job': a.job_id.name or '', 'stage': a.stage_id.name or ''}
                       for a in recent],
            'upcoming': [{'id': i.id, 'applicant': i.applicant_id.partner_name or i.applicant_id.display_name,
                          'round': dict(ROUNDS).get(i.round, ''),
                          'when': fields.Datetime.to_string(i.scheduled_at)}
                         for i in upcoming],
        }

    def action_kredily_request_offer(self):
        for applicant in self:
            if applicant.kredily_offer_state != 'none':
                raise UserError("An offer is already requested for %s." % applicant.display_name)
            if not applicant.kredily_scorecard_ids:
                raise UserError("Add at least one scorecard for %s before requesting an offer."
                                % applicant.display_name)
            if applicant.kredily_avg_score < MIN_AVG_SCORE_FOR_OFFER:
                raise UserError("Average score for %s is %.2f; it must be at least %.1f to request an offer."
                                % (applicant.display_name, applicant.kredily_avg_score,
                                   MIN_AVG_SCORE_FOR_OFFER))
            applicant.kredily_offer_state = 'pending'

    def action_kredily_approve_offer(self):
        self._kredily_check_manager()
        for applicant in self:
            if applicant.kredily_offer_state != 'pending':
                raise UserError("%s has no offer waiting for approval." % applicant.display_name)
            applicant.kredily_offer_state = 'approved'

    def action_kredily_send_offer(self):
        offer_stage = self.env['hr.recruitment.stage'].search(
            [('name', '=', 'Offer Sent')], limit=1)
        for applicant in self:
            if applicant.kredily_offer_state != 'approved':
                raise UserError("The offer for %s must be approved before it is sent."
                                % applicant.display_name)
            vals = {'kredily_offer_state': 'sent'}
            if offer_stage:
                vals['stage_id'] = offer_stage.id
            applicant.write(vals)


class HiringInterview(models.Model):
    _name = 'kredily.hiring.interview'
    _description = 'Hiring Interview'
    _order = 'scheduled_at, id'

    applicant_id = fields.Many2one(
        'hr.applicant', string='Applicant', required=True, ondelete='cascade', index=True)
    job_id = fields.Many2one(related='applicant_id.job_id', string='Job', store=True)
    round = fields.Selection(ROUNDS, string='Round', required=True, default='interview_1')
    interviewer_id = fields.Many2one(
        'res.users', string='Interviewer', default=lambda self: self.env.user)
    scheduled_at = fields.Datetime(string='Scheduled At', required=True)
    interview_type = fields.Selection(
        INTERVIEW_TYPES, string='Type', default='technical')
    meeting_link = fields.Char(string='Meeting link / location')
    state = fields.Selection(
        [('scheduled', 'Scheduled'), ('done', 'Done'), ('cancelled', 'Cancelled')],
        default='scheduled', string='Status', required=True)

    def action_kredily_mark_done(self):
        self.write({'state': 'done'})

    def action_kredily_cancel(self):
        self.write({'state': 'cancelled'})


class HiringScorecard(models.Model):
    _name = 'kredily.hiring.scorecard'
    _description = 'Hiring Scorecard'
    _order = 'create_date desc, id desc'

    applicant_id = fields.Many2one(
        'hr.applicant', string='Applicant', required=True, ondelete='cascade', index=True)
    interview_id = fields.Many2one(
        'kredily.hiring.interview', string='Interview',
        domain="[('applicant_id', '=', applicant_id)]")
    round = fields.Selection(ROUNDS, string='Round', required=True, default='interview_1')
    interviewer_id = fields.Many2one(
        'res.users', string='Interviewer', required=True, default=lambda self: self.env.user)
    score = fields.Integer(string='Score (1-5)', required=True, default=3)
    competency_technical = fields.Integer(string='Technical', default=0)
    competency_communication = fields.Integer(string='Communication', default=0)
    competency_problem_solving = fields.Integer(string='Problem Solving', default=0)
    competency_culture_fit = fields.Integer(string='Culture Fit', default=0)
    competency_domain = fields.Integer(string='Domain', default=0)
    recommendation = fields.Selection(RECOMMENDATIONS, string='Recommendation', required=True,
                                      default='strong_yes')
    notes = fields.Text(string='Notes')

    @api.model_create_multi
    def create(self, vals_list):
        # When per-competency ratings are given, the overall score is their average.
        for vals in vals_list:
            ratings = [vals.get(name) or 0 for name in (
                'competency_technical', 'competency_communication', 'competency_problem_solving',
                'competency_culture_fit', 'competency_domain')]
            rated = [r for r in ratings if r]
            if rated and not vals.get('score'):
                vals['score'] = round(sum(rated) / len(rated))
        return super().create(vals_list)

    @api.constrains('score', 'competency_technical', 'competency_communication',
                    'competency_problem_solving', 'competency_culture_fit', 'competency_domain')
    def _check_score(self):
        for rec in self:
            values = [rec.score, rec.competency_technical, rec.competency_communication,
                      rec.competency_problem_solving, rec.competency_culture_fit,
                      rec.competency_domain]
            if any(v and not 1 <= v <= 5 for v in values):
                raise ValidationError("Ratings must be between 1 and 5.")
            if not 1 <= rec.score <= 5:
                raise ValidationError("Score must be between 1 and 5.")

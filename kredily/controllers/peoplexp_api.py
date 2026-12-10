from datetime import timedelta

from odoo import fields
from odoo.http import request, Controller, route

CATEGORIES = ('general', 'classifieds')
MOODS = ('Great', 'Good', 'Okay', 'Stressed', 'Burnt Out')
VALUE_NAMES = ('Ownership', 'Excellence', 'Teamwork', 'Integrity', 'Innovation')
MAX_CONTENT = 2000


def _initials(name):
    parts = (name or '').split()
    return ''.join(p[0].upper() for p in parts[:2])


def _ago(dt):
    """Short relative time for the feed."""
    if not dt:
        return ''
    seconds = int((fields.Datetime.now() - dt).total_seconds())
    if seconds < 60:
        return 'just now'
    if seconds < 3600:
        return '%dm ago' % (seconds // 60)
    if seconds < 86400:
        return '%dh ago' % (seconds // 3600)
    return dt.strftime('%d %b')


class KredilyPeopleXPApi(Controller):

    def _post_dict(self, post, me):
        author = post.author_id
        name = request.env['kredily.peoplexp.post']._author_name(author)
        return {
            'id': post.id,
            'author': name,
            'initials': _initials(name),
            'category': post.category,
            'target': post.target or 'My Team',
            'text': post.content,
            'likes': len(post.like_user_ids),
            'liked': me in post.like_user_ids,
            'comments': post.comment_count,
            'time': _ago(post.create_date),
            'mine': author == me,
        }

    def _celebrations(self, today, env=None):
        """Birthdays and work anniversaries falling in the next 30 days."""
        staff = (env or request.env)['hr.employee'].search([('active', '=', True)])
        births, anniv = [], []

        def next_occurrence(d):
            try:
                occ = d.replace(year=today.year)
            except ValueError:  # 29 Feb in a non-leap year
                occ = d.replace(year=today.year, day=28)
            if occ < today:
                try:
                    occ = d.replace(year=today.year + 1)
                except ValueError:
                    occ = d.replace(year=today.year + 1, day=28)
            return occ

        def when(days):
            return 'Today' if days == 0 else '%dD' % days

        for e in staff:
            if e.birthday:
                occ = next_occurrence(e.birthday)
                days = (occ - today).days
                if days <= 30:
                    births.append({'name': e.name, 'initials': _initials(e.name),
                                   'date': occ.strftime('%b %d'), 'when': when(days), 'days': days})
            joined = e.kredily_date_of_joining or e.first_contract_date
            if joined:
                occ = next_occurrence(joined)
                days = (occ - today).days
                years = occ.year - joined.year
                if days <= 30 and years >= 1:
                    anniv.append({'name': e.name, 'initials': _initials(e.name),
                                  'date': occ.strftime('%b %d'), 'when': when(days), 'days': days,
                                  'years': years})
        births.sort(key=lambda x: x['days'])
        anniv.sort(key=lambda x: x['days'])
        return births, anniv

    @route('/kredily/peoplexp/data', type='json', auth='user')
    def peoplexp_data(self, **kw):
        env = request.env
        me = env.user
        Post = env['kredily.peoplexp.post']
        posts = Post.search([], limit=50)
        pulse = env['kredily.peoplexp.pulse'].search([
            ('user_id', '=', me.id),
            ('date', '=', fields.Date.context_today(me)),
        ], limit=1)
        name = Post._author_name(me)
        births, anniv = self._celebrations(fields.Date.context_today(me))
        return {
            'me': {'name': name, 'initials': _initials(name)},
            'mood': pulse.mood if pulse else None,
            'posts': [self._post_dict(p, me) for p in posts],
            'birthdays': births,
            'anniversaries': anniv,
        }

    @route('/kredily/peoplexp/post', type='json', auth='user')
    def peoplexp_post(self, content=None, category='general', target='My Team', **kw):
        text = (content or '').strip()
        if not text:
            return {'error': 'Write something before posting.'}
        if category not in CATEGORIES:
            category = 'general'
        post = request.env['kredily.peoplexp.post'].create({
            'content': text[:MAX_CONTENT],
            'category': category,
            'target': (target or 'My Team')[:60],
        })
        return {'success': True, 'post': self._post_dict(post, request.env.user)}

    @route('/kredily/peoplexp/like', type='json', auth='user')
    def peoplexp_like(self, post_id=None, **kw):
        me = request.env.user
        post = request.env['kredily.peoplexp.post'].browse(int(post_id or 0))
        if not post.exists():
            return {'error': 'This post no longer exists.'}
        if me in post.like_user_ids:
            post.like_user_ids = [(3, me.id)]
        else:
            post.like_user_ids = [(4, me.id)]
        return {'success': True, 'likes': len(post.like_user_ids), 'liked': me in post.like_user_ids}

    @route('/kredily/peoplexp/pulse', type='json', auth='user')
    def peoplexp_pulse(self, mood=None, **kw):
        if mood not in MOODS:
            return {'error': 'Pick a valid mood.'}
        me = request.env.user
        today = fields.Date.context_today(me)
        Pulse = request.env['kredily.peoplexp.pulse']
        rec = Pulse.search([('user_id', '=', me.id), ('date', '=', today)], limit=1)
        if rec:
            rec.write({'mood': mood})
        else:
            Pulse.create({'user_id': me.id, 'date': today, 'mood': mood})
        return {'success': True, 'mood': mood}

    # ---------- Recognition, insights, wallet and directory ----------

    def _my_employee(self):
        return request.env.user.employee_id

    def _rec_dict(self, rec):
        return {
            'id': rec.id,
            'giver': rec.giver_id.name,
            'receiver': rec.receiver_id.name,
            'value': rec.value,
            'message': rec.message or '',
            'points': rec.points,
            'time': _ago(rec.create_date),
        }

    @route('/kredily/peoplexp/recognitions', type='json', auth='user')
    def peoplexp_recognitions(self, days=30, department=None, designation=None, **kw):
        env = request.env
        Rec = env['kredily.peoplexp.recognition']
        Emp = env['hr.employee']
        me = self._my_employee()
        try:
            days = int(days)
        except (TypeError, ValueError):
            days = 30
        if days not in (7, 30, 90):
            days = 30
        since = fields.Datetime.now() - timedelta(days=days)

        # Department / designation filters apply to the recognised employee.
        emp_domain = [('active', '=', True)]
        if department:
            emp_domain.append(('department_id.name', '=', department))
        if designation:
            emp_domain.append(('job_title', '=', designation))
        filtered = bool(department or designation)

        period_domain = [('create_date', '>=', since)]
        if filtered:
            period_domain.append(('receiver_id', 'in', Emp.search(emp_domain).ids))
        all_recs = Rec.search(period_domain)
        every = Rec.search([])
        employees = Emp.search_count(emp_domain)

        # Most recognised / top recognisers in the period
        points_by_receiver, given_by_giver = {}, {}
        for r in all_recs:
            points_by_receiver.setdefault(r.receiver_id, [r.receiver_id.name, 0])[1] += r.points
            given_by_giver.setdefault(r.giver_id, [r.giver_id.name, 0])[1] += 1
        by_receiver = sorted(points_by_receiver.values(), key=lambda x: -x[1])[:10]
        by_giver = sorted(given_by_giver.values(), key=lambda x: -x[1])[:10]

        # Value distribution in the period
        values = {v: {'count': 0, 'givers': set()} for v in VALUE_NAMES}
        for r in all_recs:
            values[r.value]['count'] += 1
            values[r.value]['givers'].add(r.giver_id.id)
        total = len(all_recs)
        distribution = [{'value': k, 'count': v['count'], 'givers': len(v['givers']),
                         'share': round(100.0 * v['count'] / total, 1) if total else 0}
                        for k, v in values.items()]

        # Trend: daily for 7 days, weekly for 30 and 90 days
        step = 1 if days == 7 else 7
        buckets = []
        for k in range(days // step if days % step == 0 else days // step + 1):
            start = since + timedelta(days=k * step)
            end = start + timedelta(days=step)
            count = sum(1 for r in all_recs if start <= r.create_date < end)
            buckets.append({'label': start.strftime('%d %b'), 'count': count})

        # Culture OS shares
        receiver_counts = {}
        for r in all_recs:
            receiver_counts[r.receiver_id.id] = receiver_counts.get(r.receiver_id.id, 0) + 1
        top3 = sorted(receiver_counts.values(), reverse=True)[:3]
        manager_n = sum(1 for r in all_recs if r.receiver_id.parent_id and r.giver_id == r.receiver_id.parent_id)
        givers = {r.giver_id.id for r in all_recs}

        # My numbers (all time)
        mine_received = Rec.search([('receiver_id', '=', me.id)]) if me else Rec.browse()
        mine_sent = Rec.search([('giver_id', '=', me.id)]) if me else Rec.browse()
        points_received = sum(mine_received.mapped('points'))
        all_points = {}
        for r in every:
            all_points[r.receiver_id.id] = all_points.get(r.receiver_id.id, 0) + r.points
        rank = 1 + sum(1 for p in all_points.values() if p > points_received) if me else 0

        sent_counts = {v: 0 for v in VALUE_NAMES}
        for r in mine_sent:
            sent_counts[r.value] += 1
        my_top = (max(mine_received.mapped('value'), key=mine_received.mapped('value').count)
                  if mine_received else 'Ownership')
        # Needs attention = least-used value you've sent, never the one you recognise most.
        needs_value = min([v for v in sent_counts if v != my_top], key=lambda k: sent_counts[k])

        # Calculated engagement score (0-100) from the user's own recognitions.
        interactions = len(mine_sent) + len(mine_received)
        variety = len(set(mine_sent.mapped('value')) | set(mine_received.mapped('value')))
        participation = min(50, interactions * 5)           # 10 interactions = full 50
        breadth = round(25.0 * variety / len(VALUE_NAMES))  # share of the 5 values used
        giving = 25 if mine_sent else 0
        score = participation + breadth + giving
        score_label = ('Great engagement' if score >= 70
                       else 'Good engagement' if score >= 40 else 'Getting started')

        staff = Emp.search([('active', '=', True)])
        return {
            'recent': [self._rec_dict(r) for r in Rec.search([], limit=30)],
            'most_recognized': [{'name': name, 'points': pts} for name, pts in by_receiver],
            'top_recognizers': [{'name': name, 'given': n} for name, n in by_giver],
            'values': distribution,
            'options': {
                'departments': sorted({e.department_id.name for e in staff if e.department_id}),
                'designations': sorted({e.job_title for e in staff if e.job_title}),
            },
            'totals': {
                'recognitions': total,
                'points_given': sum(all_recs.mapped('points')),
                'active_givers': len(givers),
                'top_value': max(distribution, key=lambda d: d['count'])['value'] if total else '',
                'employees': employees,
                'reached': len(receiver_counts),
                'manager_pct': round(100.0 * manager_n / total) if total else 0,
                'peer_pct': round(100.0 * (total - manager_n) / total) if total else 0,
                'concentration': round(100.0 * sum(top3) / total) if total else 0,
                'period_days': days,
                'buckets': buckets,
            },
            'me': {
                'sent': len(mine_sent),
                'received': len(mine_received),
                'points': points_received,
                'rank': rank,
                'top_value': my_top,
                'score': score,
                'score_label': score_label,
                'needs_value': needs_value,
                'history': [self._rec_dict(r) for r in mine_received[:30]],
            },
        }

    @route('/kredily/peoplexp/recognize', type='json', auth='user')
    def peoplexp_recognize(self, receiver_id=None, value=None, message=None, **kw):
        me = self._my_employee()
        if not me:
            return {'error': 'Your user is not linked to an employee record.'}
        receiver = request.env['hr.employee'].browse(int(receiver_id or 0))
        if not receiver.exists():
            return {'error': 'Pick the colleague you want to recognise.'}
        if receiver == me:
            return {'error': 'You cannot recognise yourself.'}
        if value not in ('Ownership', 'Excellence', 'Teamwork', 'Integrity', 'Innovation'):
            return {'error': 'Pick a culture value.'}
        request.env['kredily.peoplexp.recognition'].create({
            'giver_id': me.id,
            'receiver_id': receiver.id,
            'value': value,
            'message': (message or '').strip()[:500],
        })
        return {'success': True}

    @route('/kredily/peoplexp/directory', type='json', auth='user')
    def peoplexp_directory(self, term=None, **kw):
        domain = [('active', '=', True)]
        if term:
            domain += ['|', ('name', 'ilike', term), ('work_email', 'ilike', term)]
        emps = request.env['hr.employee'].search(domain, order='name', limit=200)
        return {
            'total': request.env['hr.employee'].search_count([('active', '=', True)]),
            'rows': [{'id': e.id, 'name': e.name, 'email': e.work_email or '',
                      'role': e.job_title or '', 'initials': _initials(e.name)} for e in emps],
        }

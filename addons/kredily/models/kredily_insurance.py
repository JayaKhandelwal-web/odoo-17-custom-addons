import base64
import csv
import io
import json
import re
import zipfile
from xml.etree import ElementTree as ET

from odoo import api, fields, models, _
from odoo.exceptions import AccessError, UserError

INSURERS = [
    'National Insurance Co. Ltd.', 'Go Digit General Insurance Ltd.',
    'Bajaj Allianz General Insurance Co. Ltd.', 'Cholamandalam MS General Insurance Co. Ltd.',
    'Bharti AXA General Insurance Co. Ltd.', 'HDFC ERGO General Insurance Co. Ltd.',
    'Future Generali India Insurance Co. Ltd.', 'The New India Assurance Co. Ltd.',
    'IffcoTokio General Insurance Co. Ltd.', 'Reliance General Insurance Co. Ltd.',
    'Royal Sundaram General Insurance Co. Ltd.', 'The Oriental Insurance Co. Ltd.',
    'Tata AIG General Insurance Co. Ltd.', 'SBI General Insurance Co. Ltd.',
    'Acko General Insurance Ltd.', 'Navi General Insurance Ltd.',
    'Edelweiss General Insurance Co. Ltd.', 'ICICI Lombard General Insurance Co. Ltd.',
    'Kotak Mahindra General Insurance Co. Ltd.', 'Liberty General Insurance Ltd.',
    'Magma HDI General Insurance Co. Ltd.', 'Raheja QBE General Insurance Co. Ltd.',
    'Shriram General Insurance Co. Ltd.', 'United India Insurance Co. Ltd.',
    'Manipal Cigna Health Insurance Company Limited', 'Aditya Birla Health Insurance Co. Ltd.',
    'Star Health & Allied Insurance Co. Ltd.', 'Max Bupa Health Insurance Company Ltd.',
    'Care Health Insurance Ltd', 'Universal Sompo General Insurance Co. Ltd.',
]
MATERNITY = [25000, 35000, 50000, 75000]
AMBULANCE = [1000 * i for i in range(1, 11)]
ROOM_RENT = list(range(1, 11))

# Fields that carry a per-field "Show to Employee" switch.
SHOWABLE = ['insurer', 'policy_number', 'maternity', 'room_rent', 'cover_type',
            'sum_insured', 'sum_insured_type']
ADDITIONAL_BOOLS = ['wellness', 'e_consultant', 'health_checkup', 'pre_existing',
                    'waiting_waived', 'exclusions_waived', 'pre_post_hosp']


class KredilyInsurancePolicy(models.Model):
    _name = 'kredily.insurance.policy'
    _description = 'Kredily Group Health Insurance Policy'

    company_id = fields.Many2one('res.company', required=True, default=lambda s: s.env.company)
    insurer = fields.Char(default=INSURERS[0])
    policy_number = fields.Char()
    start_date = fields.Date()
    end_date = fields.Date()
    maternity_normal = fields.Integer()
    maternity_csection = fields.Integer()
    room_rent_normal = fields.Integer()
    room_rent_icu = fields.Integer()
    cover_type = fields.Selection([('ESC', 'ESC'), ('ESCP', 'ESCP')], default='ESC')
    sum_insured = fields.Float()
    sum_insured_type = fields.Selection([('fixed', 'Fixed'), ('grade', 'Grade Based')], default='fixed')
    wellness = fields.Boolean(default=True)
    e_consultant = fields.Boolean(default=True)
    health_checkup = fields.Boolean(default=True)
    pre_existing = fields.Boolean(default=True)
    waiting_waived = fields.Boolean(default=True)
    exclusions_waived = fields.Boolean(default=True)
    pre_post_hosp = fields.Boolean(default=True)
    ambulance = fields.Integer()
    claim_process_file = fields.Binary(attachment=True)
    claim_process_filename = fields.Char()
    show_json = fields.Text(default='{}')
    last_synced = fields.Datetime()
    reconcile_json = fields.Text(default='{}')

    _sql_constraints = [('company_uniq', 'unique(company_id)', 'One insurance policy per company.')]

    # ── helpers ────────────────────────────────────────────────
    @api.model
    def _policy(self):
        pol = self.sudo().search([('company_id', '=', self.env.company.id)], limit=1)
        return pol or self.sudo().create({'company_id': self.env.company.id})

    @api.model
    def _is_manager(self):
        return self.env.user.has_group('base.group_system') or self.env.user.has_group('hr.group_hr_manager')

    def _show(self):
        try:
            data = json.loads(self.show_json or '{}')
        except ValueError:
            data = {}
        return {k: bool(data.get(k)) for k in SHOWABLE}

    def _values(self):
        self.ensure_one()
        return {
            'insurer': self.insurer or '', 'policy_number': self.policy_number or '',
            'start_date': fields.Date.to_string(self.start_date) if self.start_date else '',
            'end_date': fields.Date.to_string(self.end_date) if self.end_date else '',
            'maternity_normal': self.maternity_normal or 0, 'maternity_csection': self.maternity_csection or 0,
            'room_rent_normal': self.room_rent_normal or 0, 'room_rent_icu': self.room_rent_icu or 0,
            'cover_type': self.cover_type or 'ESC', 'sum_insured': self.sum_insured or 0.0,
            'sum_insured_type': self.sum_insured_type or 'fixed',
            'wellness': self.wellness, 'e_consultant': self.e_consultant,
            'health_checkup': self.health_checkup, 'pre_existing': self.pre_existing,
            'waiting_waived': self.waiting_waived, 'exclusions_waived': self.exclusions_waived,
            'pre_post_hosp': self.pre_post_hosp, 'ambulance': self.ambulance or 0,
            'claim_process_filename': self.claim_process_filename or '',
            'has_claim_file': bool(self.claim_process_file),
        }

    # ── public API (called from the OWL screen) ────────────────
    @api.model
    def get_policy(self):
        pol = self._policy()
        manager = self._is_manager()
        out = {
            'is_manager': manager,
            'options': {'insurers': INSURERS, 'maternity': MATERNITY, 'ambulance': AMBULANCE,
                        'room_rent': ROOM_RENT},
            'last_synced': fields.Datetime.to_string(pol.last_synced) if pol.last_synced else '',
        }
        if manager:
            out['policy'] = pol._values()
            out['show'] = pol._show()
        else:
            # Employees only get what the manager chose to show them.
            vals, show = pol._values(), pol._show()
            visible = {}
            groups = {'insurer': ['insurer'], 'policy_number': ['policy_number'],
                      'maternity': ['maternity_normal', 'maternity_csection'],
                      'room_rent': ['room_rent_normal', 'room_rent_icu'],
                      'cover_type': ['cover_type'], 'sum_insured': ['sum_insured'],
                      'sum_insured_type': ['sum_insured_type']}
            for key, cols in groups.items():
                if show.get(key):
                    for c in cols:
                        visible[c] = vals[c]
            if show.get('policy_number') or show.get('insurer'):
                visible['start_date'], visible['end_date'] = vals['start_date'], vals['end_date']
            for b in ADDITIONAL_BOOLS + ['ambulance']:
                visible[b] = vals[b]
            visible['has_claim_file'] = vals['has_claim_file']
            out['policy'] = visible
            out['show'] = show
        return out

    @api.model
    def save_policy(self, vals, show=None):
        if not self._is_manager():
            raise AccessError(_('Only HR managers can edit the insurance policy.'))
        pol = self._policy()
        allowed = {'insurer', 'policy_number', 'start_date', 'end_date', 'maternity_normal',
                   'maternity_csection', 'room_rent_normal', 'room_rent_icu', 'cover_type',
                   'sum_insured', 'sum_insured_type', 'ambulance'} | set(ADDITIONAL_BOOLS)
        clean = {}
        for k, v in (vals or {}).items():
            if k not in allowed:
                continue
            if k in ('start_date', 'end_date'):
                v = v or False
            elif k in ADDITIONAL_BOOLS:
                v = bool(v)
            elif k in ('maternity_normal', 'maternity_csection', 'room_rent_normal',
                       'room_rent_icu', 'ambulance'):
                v = int(v or 0)
            elif k == 'sum_insured':
                v = float(v or 0)
            clean[k] = v
        if clean.get('start_date') and clean.get('end_date') and clean['end_date'] < clean['start_date']:
            raise UserError(_('Policy end date cannot be before the start date.'))
        if show is not None:
            clean['show_json'] = json.dumps({k: bool(show.get(k)) for k in SHOWABLE})
        pol.write(clean)
        return self.get_policy()

    @api.model
    def upload_claim_guide(self, filename, data_b64):
        if not self._is_manager():
            raise AccessError(_('Only HR managers can upload the claim guide.'))
        raw = base64.b64decode(data_b64 or b'')
        if len(raw) > 5 * 1024 * 1024:
            raise UserError(_('File is larger than 5 MB.'))
        if not raw.startswith(b'%PDF'):
            raise UserError(_('Please upload the claim process guide as a PDF.'))
        pol = self._policy()
        pol.write({'claim_process_file': data_b64, 'claim_process_filename': filename or 'claim_process.pdf'})
        return {'ok': True, 'filename': pol.claim_process_filename}

    @api.model
    def import_from_document(self, filename, data_b64):
        """Read a policy document (PDF/JPEG) with the Claude integration and return suggested
        field values. Nothing is saved - the manager reviews and presses Save policy."""
        if not self._is_manager():
            raise AccessError(_('Only HR managers can import a policy document.'))
        raw = base64.b64decode(data_b64 or b'')
        if len(raw) > 5 * 1024 * 1024:
            raise UserError(_('File is larger than 5 MB.'))
        if raw.startswith(b'%PDF'):
            media, kind = 'application/pdf', 'document'
        elif raw[:3] == b'\xff\xd8\xff':
            media, kind = 'image/jpeg', 'image'
        else:
            raise UserError(_('Please upload a PDF or JPEG file.'))
        claude = self.env['kredily.claude']
        cfg = claude._config()
        if not cfg['key']:
            raise UserError(_('AI import is not set up. Add the Anthropic key in Kredily settings first.'))
        import requests
        prompt = (
            'Read this Indian group health insurance policy document. Return ONLY a JSON object with '
            'these keys (use null when not found): insurer, policy_number, start_date (YYYY-MM-DD), '
            'end_date (YYYY-MM-DD), maternity_normal (rupees, integer), maternity_csection (rupees, '
            'integer), room_rent_normal (percent of sum insured, integer), room_rent_icu (percent, '
            'integer), cover_type (ESC or ESCP), sum_insured (rupees number), sum_insured_type '
            '(fixed or grade), wellness, e_consultant, health_checkup, pre_existing, waiting_waived, '
            'exclusions_waived, pre_post_hosp (booleans), ambulance (rupees per incidence, integer).')
        try:
            resp = requests.post(
                'https://api.anthropic.com/v1/messages',
                headers={'x-api-key': cfg['key'], 'anthropic-version': '2023-06-01',
                         'content-type': 'application/json'},
                json={'model': cfg['model'], 'max_tokens': 800, 'messages': [{'role': 'user', 'content': [
                    {'type': kind, 'source': {'type': 'base64', 'media_type': media, 'data': data_b64}},
                    {'type': 'text', 'text': prompt}]}]},
                timeout=60)
            resp.raise_for_status()
            text = ''.join(b.get('text', '') for b in resp.json().get('content', []) if b.get('type') == 'text')
            found = json.loads(re.search(r'\{.*\}', text, re.S).group(0))
        except Exception:
            raise UserError(_('Could not read that document. Please fill the details in by hand.'))
        return {k: v for k, v in found.items() if v is not None}

    # ── management: members / endorsement ──────────────────────
    @api.model
    def _active_employees(self):
        return self.env['hr.employee'].search([('active', '=', True)])

    @api.model
    def _member_for(self, employee):
        Member = self.env['kredily.insurance.member']
        m = Member.search([('employee_id', '=', employee.id)], limit=1)
        return m or Member.create({'employee_id': employee.id})

    @api.model
    def _ensure_members(self):
        Member = self.env['kredily.insurance.member'].sudo()
        have = set(Member.search([]).mapped('employee_id').ids)
        todo = [e.id for e in self._active_employees() if e.id not in have]
        if todo:
            Member.create([{'employee_id': i} for i in todo])

    @api.model
    def _need_manager(self):
        if not self._is_manager():
            raise AccessError(_('Insurance management is for HR managers.'))

    @api.model
    def get_management(self):
        self._need_manager()
        self._ensure_members()
        Member = self.env['kredily.insurance.member']
        active = Member.search([('employee_id.active', '=', True)])
        adds = active.filtered(lambda m: not m.synced)
        dels = Member.search([('synced', '=', True), ('employee_id.active', '=', False)])
        d_adds, d_dels = self._dependent_changes()
        Dep = self.env['kredily.insurance.dependent']
        dep_live = Dep.search_count([('active', '=', True), ('member_id.employee_id.active', '=', True)])
        pol = self._policy()
        insured_after = len(active.filtered(lambda m: m.synced)) + len(adds) + dep_live
        return {
            'additions': len(adds) + len(d_adds), 'deletions': len(dels) + len(d_dels),
            'insured_lives': insured_after, 'employee_lives': len(active), 'dependent_lives': dep_live,
            'last_synced': fields.Datetime.to_string(pol.last_synced) if pol.last_synced else '',
            'pending': len(adds) + len(dels) + len(d_adds) + len(d_dels),
            'baselined': bool(pol.last_synced),
            'covered_count': len(active.filtered('covered')),
            'employee_count': len(active),
            'insurer': pol.insurer or INSURERS[0],
        }

    @api.model
    def _member_row(self, m, reason=None, rel='Self'):
        e = m.employee_id
        return {
            'id': m.id, 'employee_id': e.id, 'name': e.name,
            'code': e.kredily_employee_code or str(e.id) if 'kredily_employee_code' in e._fields else str(e.id),
            'relationship': rel, 'reason': reason or '',
            'dob': fields.Date.to_string(e.birthday) if e.birthday else '',
            'gender': dict(e._fields['gender'].selection).get(e.gender, '') if e.gender else '',
            'doj': fields.Date.to_string(e.kredily_date_of_joining) if 'kredily_date_of_joining' in e._fields and e.kredily_date_of_joining else '',
            'sum_insured': m.sum_insured or 0.0, 'policy_no': m.policy_no or '',
            'covered': m.covered, 'spouse': m.spouse_count, 'children': m.children_count,
            'parents': m.parents_count, 'dependents': [self._dependent_row(d) for d in m.dependent_ids],
            'type': e.kredily_employee_type if 'kredily_employee_type' in e._fields and e.kredily_employee_type else 'Full Time',
            'effective': fields.Date.to_string(e.kredily_date_of_joining) if 'kredily_date_of_joining' in e._fields and e.kredily_date_of_joining else '',
        }

    REL_LABEL = {'spouse': 'Spouse', 'child': 'Child', 'father': 'Father', 'mother': 'Mother',
                 'in_law': 'Parent-in-law', 'other': 'Other'}

    @api.model
    def _dependent_row(self, d, reason=None):
        e = d.member_id.employee_id
        return {
            'id': d.id, 'key': 'd%s' % d.id, 'is_dependent': True, 'member_id': d.member_id.id,
            'employee_id': e.id, 'employee': e.name, 'name': d.name,
            'code': (e.kredily_employee_code if 'kredily_employee_code' in e._fields else '') or str(e.id),
            'relationship': self.REL_LABEL.get(d.relationship, d.relationship), 'rel_key': d.relationship,
            'reason': reason or '', 'dob': fields.Date.to_string(d.dob) if d.dob else '',
            'gender': dict(d._fields['gender'].selection).get(d.gender, '') if d.gender else '',
            'sum_insured': d.member_id.sum_insured or 0.0, 'effective': fields.Date.to_string(d.create_date.date()) if d.create_date else '',
            'covered': d.active,
        }

    @api.model
    def _dependent_changes(self):
        Dep = self.env['kredily.insurance.dependent'].with_context(active_test=False)
        adds = Dep.search([('active', '=', True), ('synced', '=', False), ('member_id.employee_id.active', '=', True)])
        dels = Dep.search([('synced', '=', True), '|', ('active', '=', False), ('member_id.employee_id.active', '=', False)])
        return adds, dels

    @api.model
    def _split_ids(self, ids):
        mem, dep = [], []
        for i in ids or []:
            s = str(i)
            (dep if s.startswith('d') else mem).append(int(s.lstrip('d')))
        return mem, dep

    @api.model
    def get_endorsement(self):
        self._need_manager()
        self._ensure_members()
        Member = self.env['kredily.insurance.member']
        pol = self._policy()
        baselined = bool(pol.last_synced)
        adds = Member.search([('employee_id.active', '=', True), ('synced', '=', False)])
        dels = Member.search([('synced', '=', True), ('employee_id.active', '=', False)])
        d_adds, d_dels = self._dependent_changes()
        add_rows = [dict(self._member_row(m, 'New joinee' if baselined else 'Initial roster'), key=str(m.id)) for m in adds]
        add_rows += [self._dependent_row(d, 'Dependent added') for d in d_adds]
        del_rows = [dict(self._member_row(m, 'Exit'), key=str(m.id)) for m in dels]
        del_rows += [self._dependent_row(d, 'Dependent removed' if not d.active else 'Employee exit') for d in d_dels]
        return {'baselined': baselined, 'additions': add_rows, 'deletions': del_rows}

    @api.model
    def lock_and_sync(self, add_ids, del_ids):
        self._need_manager()
        Member = self.env['kredily.insurance.member']
        Dep = self.env['kredily.insurance.dependent'].with_context(active_test=False)
        a_m, a_d = self._split_ids(add_ids)
        d_m, d_d = self._split_ids(del_ids)
        Member.browse(a_m).exists().write({'synced': True})
        Member.browse(d_m).exists().write({'synced': False})
        Dep.browse(a_d).exists().write({'synced': True})
        Dep.browse(d_d).exists().write({'synced': False})
        self._policy().write({'last_synced': fields.Datetime.now(), 'reconcile_json': '{}'})
        return self.get_management()

    @api.model
    def export_endorsement(self, add_ids, del_ids):
        self._need_manager()
        pol = self._policy()
        Member = self.env['kredily.insurance.member']
        out = io.StringIO()
        w = csv.writer(out, quoting=csv.QUOTE_ALL, lineterminator='\n')
        w.writerow(['Action', 'Employee ID', 'Employee Name', 'Relationship', 'Reason', 'Date of Birth',
                    'Gender', 'Sum Insured', 'Effective Date', 'Insurer', 'Policy Number'])
        Dep = self.env['kredily.insurance.dependent'].with_context(active_test=False)
        for action, ids in (('Addition', add_ids or []), ('Deletion', del_ids or [])):
            mem_ids, dep_ids = self._split_ids(ids)
            rows = [self._member_row(m, 'Initial roster' if action == 'Addition' and not pol.last_synced else
                                     ('New joinee' if action == 'Addition' else 'Exit'))
                    for m in Member.browse(mem_ids).exists()]
            rows += [self._dependent_row(d, 'Dependent added' if action == 'Addition' else 'Dependent removed')
                     for d in Dep.browse(dep_ids).exists()]
            for r in rows:
                w.writerow([action, r['code'], r['name'], r['relationship'], r['reason'], r['dob'],
                            r['gender'], r['sum_insured'], r['effective'], pol.insurer or '', pol.policy_number or ''])
        return {'filename': 'insurance_endorsement.csv', 'content': '﻿' + out.getvalue()}

    @api.model
    def get_members(self, search='', coverage='all', emp_type='all', gender='all'):
        self._need_manager()
        self._ensure_members()
        domain = [('employee_id.active', '=', True)]
        if search:
            domain += ['|', ('employee_id.name', 'ilike', search), ('policy_no', 'ilike', search)]
        if coverage == 'covered':
            domain.append(('covered', '=', True))
        elif coverage == 'not_covered':
            domain.append(('covered', '=', False))
        if gender in ('male', 'female', 'other'):
            domain.append(('employee_id.gender', '=', gender))
        members = self.env['kredily.insurance.member'].search(domain, order='employee_id')
        rows = [self._member_row(m) for m in members]
        if emp_type != 'all':
            rows = [r for r in rows if r['type'].lower() == emp_type.lower()]
        types = sorted({r['type'] for r in rows} | {'Full Time'})
        return {'rows': rows, 'total': len(rows), 'covered': sum(1 for r in rows if r['covered']), 'types': types}

    @api.model
    def update_member(self, member_id, vals):
        self._need_manager()
        allowed = {'covered', 'sum_insured', 'policy_no'}
        clean = {k: v for k, v in (vals or {}).items() if k in allowed}
        if 'sum_insured' in clean:
            clean['sum_insured'] = float(clean['sum_insured'] or 0)
        m = self.env['kredily.insurance.member'].browse(member_id).exists()
        if not m:
            raise UserError(_('Member not found.'))
        m.write(clean)
        return self._member_row(m)

    @api.model
    def save_dependent(self, member_id, vals, dep_id=None):
        """Add or edit one dependent of an employee. Dependents are separate people, never employees."""
        self._need_manager()
        member = self.env['kredily.insurance.member'].browse(member_id).exists()
        if not member:
            raise UserError(_('Employee insurance record not found.'))
        name = (vals.get('name') or '').strip()
        rel = vals.get('relationship')
        if not name:
            raise UserError(_('Enter the dependent\'s name.'))
        if rel not in self.REL_LABEL:
            raise UserError(_('Choose the relationship.'))
        dob = vals.get('dob') or False
        if dob and fields.Date.to_date(dob) > fields.Date.today():
            raise UserError(_('Date of birth cannot be in the future.'))
        data = {'name': name, 'relationship': rel, 'dob': dob, 'gender': vals.get('gender') or False,
                'member_id': member.id}
        Dep = self.env['kredily.insurance.dependent']
        # same name + relationship twice for one employee is almost certainly a duplicate
        dup = Dep.search([('member_id', '=', member.id), ('name', '=ilike', name),
                          ('relationship', '=', rel), ('id', '!=', dep_id or 0)], limit=1)
        if dup:
            raise UserError(_('%s is already listed as %s for this employee.', name, self.REL_LABEL[rel]))
        limits = {'spouse': 1, 'father': 1, 'mother': 1}
        if rel in limits and Dep.search_count([('member_id', '=', member.id), ('relationship', '=', rel),
                                                ('id', '!=', dep_id or 0)]) >= limits[rel]:
            raise UserError(_('Only one %s can be covered per employee.', self.REL_LABEL[rel].lower()))
        if dep_id:
            dep = Dep.browse(dep_id).exists()
            dep.write(data)
        else:
            dep = Dep.create(data)
        return self._member_row(member)

    @api.model
    def remove_dependent(self, dep_id):
        self._need_manager()
        dep = self.env['kredily.insurance.dependent'].browse(dep_id).exists()
        if not dep:
            raise UserError(_('Dependent not found.'))
        member = dep.member_id
        if dep.synced:
            dep.active = False  # insurer has them: shows as a deletion on the next endorsement
        else:
            dep.unlink()
        return self._member_row(member)

    @api.model
    def export_members(self):
        self._need_manager()
        data = self.get_members()
        out = io.StringIO()
        w = csv.writer(out, quoting=csv.QUOTE_ALL, lineterminator='\n')
        w.writerow(['Employee ID', 'Employee', 'Policy Covered', 'Type', 'Gender', 'Date of Joining',
                    'Sum Insured', 'Policy No.', 'Spouse', 'Children', 'Parents', 'Dependents (name, relationship, DOB)'])
        for r in data['rows']:
            w.writerow([r['code'], r['name'], 'Yes' if r['covered'] else 'No', r['type'], r['gender'],
                        r['doj'], r['sum_insured'], r['policy_no'], r['spouse'], r['children'], r['parents'],
                        '; '.join('%s (%s, %s)' % (d['name'], d['relationship'], d['dob'] or 'DOB n/a') for d in r['dependents'])])
        return {'filename': 'insured_members.csv', 'content': '﻿' + out.getvalue()}

    # ── CSV / XLSX import (shared by "Upload active list", "Import Excel", reconcile) ──
    @api.model
    def _read_table(self, filename, data_b64):
        raw = base64.b64decode(data_b64 or b'')
        if len(raw) > 5 * 1024 * 1024:
            raise UserError(_('File is larger than 5 MB.'))
        if raw[:2] == b'PK':
            return self._read_xlsx(raw)
        text = raw.decode('utf-8-sig', errors='replace')
        return [row for row in csv.reader(io.StringIO(text))]

    @api.model
    def _read_xlsx(self, raw):
        try:
            z = zipfile.ZipFile(io.BytesIO(raw))
            ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
            shared = []
            if 'xl/sharedStrings.xml' in z.namelist():
                for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', ns):
                    shared.append(''.join(t.text or '' for t in si.iter('{%s}t' % ns['m'])))
            sheet = ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
            rows = []
            for r in sheet.iter('{%s}row' % ns['m']):
                cells = {}
                for c in r.findall('m:c', ns):
                    col = re.match(r'[A-Z]+', c.get('r')).group(0)
                    v = c.find('m:v', ns)
                    val = '' if v is None else (v.text or '')
                    if c.get('t') == 's' and val != '':
                        val = shared[int(val)]
                    cells[col] = val
                if cells:
                    width = max(self._col_index(k) for k in cells) + 1
                    row = [''] * width
                    for k, v in cells.items():
                        row[self._col_index(k)] = v
                    rows.append(row)
            return rows
        except Exception:
            raise UserError(_('Could not read that Excel file. Save it as CSV and try again.'))

    @staticmethod
    def _col_index(col):
        n = 0
        for ch in col:
            n = n * 26 + (ord(ch) - 64)
        return n - 1

    @api.model
    def _match_employee(self, ident, by_code, by_name):
        ident = (ident or '').strip()
        if not ident:
            return None
        return by_code.get(ident.lower()) or by_name.get(ident.lower())

    @api.model
    def _employee_maps(self):
        by_code, by_name = {}, {}
        for e in self._active_employees():
            code = e.kredily_employee_code if 'kredily_employee_code' in e._fields else ''
            if code:
                by_code[str(code).lower()] = e
            by_code[str(e.id)] = by_code.get(str(e.id), e)
            by_name[(e.name or '').strip().lower()] = e
        return by_code, by_name

    @api.model
    def import_members(self, filename, data_b64, mark_covered=True):
        """Columns (header row, any order): employee id or name, sum insured, policy no, spouse,
        children, parents. Matches employees by ID, then name."""
        self._need_manager()
        self._ensure_members()
        rows = self._read_table(filename, data_b64)
        if len(rows) < 2:
            raise UserError(_('The file has no data rows.'))
        head = [re.sub(r'[^a-z]', '', (h or '').lower()) for h in rows[0]]

        def col(*names):
            for n in names:
                if n in head:
                    return head.index(n)
            return None
        c_id = col('employeeid', 'empid', 'id', 'employeecode', 'code')
        c_name = col('employee', 'employeename', 'name', 'member', 'membername')
        c_si = col('suminsured', 'sum', 'cover')
        c_pol = col('policyno', 'policynumber', 'policy', 'cardno')
        if c_id is None and c_name is None:
            raise UserError(_('Add an "Employee ID" or "Employee" column to the file.'))
        by_code, by_name = self._employee_maps()
        done, skipped = 0, []
        for r in rows[1:]:
            def cell(i):
                return (r[i].strip() if i is not None and i < len(r) else '')
            emp = self._match_employee(cell(c_id), by_code, by_name) or self._match_employee(cell(c_name), by_code, by_name)
            if not emp:
                if any(r):
                    skipped.append(cell(c_id) or cell(c_name))
                continue
            vals = {}
            if mark_covered:
                vals['covered'] = True
            try:
                if cell(c_si):
                    vals['sum_insured'] = float(cell(c_si).replace(',', ''))
            except ValueError:
                skipped.append(cell(c_id) or cell(c_name))
                continue
            if cell(c_pol):
                vals['policy_no'] = cell(c_pol)
            self._member_for(emp).write(vals)
            done += 1
        return {'updated': done, 'skipped': skipped[:20], 'skipped_count': len(skipped)}

    @api.model
    def reconcile_statement(self, filename, data_b64):
        """Compare the insurer's statement (CSV/XLSX of employee IDs or names) with HRMS."""
        self._need_manager()
        rows = self._read_table(filename, data_b64)
        by_code, by_name = self._employee_maps()
        ident_cols = [0, 1]
        listed, unknown = set(), []
        for r in rows[1:]:
            emp = None
            for i in ident_cols:
                if i < len(r):
                    emp = self._match_employee(r[i], by_code, by_name)
                    if emp:
                        break
            if emp:
                listed.add(emp.id)
            elif any(c.strip() for c in r):
                unknown.append(next((c.strip() for c in r if c.strip()), ''))
        active = self._active_employees()
        missing = [e for e in active if e.id not in listed]
        res = {
            'uploaded': fields.Datetime.to_string(fields.Datetime.now()),
            'statement_count': len(listed) + len(unknown),
            'matched': len(listed),
            'missing_at_insurer': [{'id': e.id, 'name': e.name} for e in missing],
            'not_in_hrms': unknown[:200],
        }
        self._policy().write({'reconcile_json': json.dumps(res)})
        return res

    @api.model
    def get_reconcile(self):
        self._need_manager()
        try:
            return json.loads(self._policy().reconcile_json or '{}')
        except ValueError:
            return {}

    @api.model
    def build_endorsement_from_gaps(self):
        self._need_manager()
        res = self.get_reconcile()
        ids = [x['id'] for x in res.get('missing_at_insurer', [])]
        if not ids:
            raise UserError(_('No gaps to build an endorsement from. Upload a statement first.'))
        self._ensure_members()
        members = self.env['kredily.insurance.member'].search([('employee_id', 'in', ids)])
        members.write({'synced': False})
        members.mapped('dependent_ids').write({'synced': False})
        return {'moved': len(members)}


class KredilyInsuranceMember(models.Model):
    _name = 'kredily.insurance.member'
    _description = 'Kredily Insured Member'
    _rec_name = 'employee_id'

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade', index=True)
    covered = fields.Boolean(default=False)
    synced = fields.Boolean(default=False, help='True once the insurer has this member (baseline).')
    sum_insured = fields.Float()
    policy_no = fields.Char()
    dependent_ids = fields.One2many('kredily.insurance.dependent', 'member_id')
    spouse_count = fields.Integer(compute='_compute_dep_counts')
    children_count = fields.Integer(compute='_compute_dep_counts')
    parents_count = fields.Integer(compute='_compute_dep_counts')

    @api.depends('dependent_ids', 'dependent_ids.relationship', 'dependent_ids.active')
    def _compute_dep_counts(self):
        for m in self:
            rels = m.dependent_ids.mapped('relationship')
            m.spouse_count = rels.count('spouse')
            m.children_count = rels.count('child')
            m.parents_count = sum(rels.count(r) for r in ('father', 'mother', 'in_law'))

    _sql_constraints = [('employee_uniq', 'unique(employee_id)', 'One insurance row per employee.')]


class KredilyInsuranceDependent(models.Model):
    """A family member covered through an employee. Deliberately NOT an hr.employee, so
    dependents never appear in headcount, payroll, attendance or the People list."""
    _name = 'kredily.insurance.dependent'
    _description = 'Kredily Insured Dependent'
    _order = 'member_id, relationship, name'

    member_id = fields.Many2one('kredily.insurance.member', required=True, ondelete='cascade', index=True)
    name = fields.Char(required=True)
    relationship = fields.Selection([
        ('spouse', 'Spouse'), ('child', 'Child'), ('father', 'Father'), ('mother', 'Mother'),
        ('in_law', 'Parent-in-law'), ('other', 'Other')], required=True)
    dob = fields.Date(string='Date of Birth')
    gender = fields.Selection([('male', 'Male'), ('female', 'Female'), ('other', 'Other')])
    synced = fields.Boolean(default=False, help='True once the insurer has this dependent (baseline).')
    active = fields.Boolean(default=True)

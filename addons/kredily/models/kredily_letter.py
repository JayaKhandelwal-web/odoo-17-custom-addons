import base64
import io
from datetime import date
from html.parser import HTMLParser
from xml.sax.saxutils import escape as xml_escape

from odoo import models, fields, api
from odoo.exceptions import UserError

from .kredily_salary_formula import standard_breakup, esi_wage_eligible, pf_ceiling_applies, breakup_kwargs, pay_base_days, cycle_dates

BLOCK_TAGS = {'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote'}
INLINE_TAG_MAP = {'b': 'b', 'strong': 'b', 'i': 'i', 'em': 'i', 'u': 'u'}


class _LetterHtmlToLines(HTMLParser):
    """Converts the rich-text editor's HTML into a list of reportlab-safe
    text lines, keeping only the inline markup (b/i/u) that reportlab's
    Paragraph mini-markup understands and escaping everything else so
    stray '&'/'<' typed by the user can't break PDF rendering."""

    def __init__(self):
        super().__init__()
        self.lines = []
        self.buf = []

    def handle_starttag(self, tag, attrs):
        if tag == 'br':
            self._flush()
        elif tag in BLOCK_TAGS:
            self._flush()
            if tag == 'li':
                self.buf.append('• ')
        elif tag == 'hr':
            self._flush()
            self.lines.append('_' * 40)
        elif tag in INLINE_TAG_MAP:
            self.buf.append(f'<{INLINE_TAG_MAP[tag]}>')

    def handle_endtag(self, tag):
        if tag in BLOCK_TAGS:
            self._flush()
        elif tag in INLINE_TAG_MAP:
            self.buf.append(f'</{INLINE_TAG_MAP[tag]}>')

    def handle_data(self, data):
        self.buf.append(xml_escape(data))

    def _flush(self):
        text = ''.join(self.buf).strip()
        self.buf = []
        self.lines.append(text)

    def get_lines(self):
        self._flush()
        while self.lines and not self.lines[-1]:
            self.lines.pop()
        return self.lines

LETTER_TYPES = [
    ('confirmation', 'Confirmation Letter'),
    ('increment', 'Increment Letter'),
    ('internship_completion', 'Internship Completion Letter'),
    ('internship_offer', 'Internship Offer Letter'),
    ('offer', 'Offer Letter'),
    ('promotion', 'Promotion Letter'),
    ('address_proof', 'Address Proof Letter'),
    ('employment', 'Employment Letter'),
    ('relieving', 'Relieving Letter'),
    ('probation_extension', 'Probation Extension Letter'),
    ('leave_approval', 'Leave Approval Letter'),
    ('appointment', 'Appointment Letter'),
]

LETTER_TYPE_LABELS = dict(LETTER_TYPES)

GENERIC_DEFAULT_BODY = (
    "Dear {{employee_name}},\n\nThis letter is issued by {{company_name}} regarding your employment "
    "as {{designation}} in {{department}}.\n\nRegards,\n{{company_name}}"
)

# Three ready-to-use default templates are seeded per letter type, so the
# Template dropdown always has real choices as soon as a Letter Type is picked.
DEFAULT_TEMPLATES = {
    'confirmation': [
        ("Confirmation Letter - Standard", (
            "{{date}}\n\n"
            "{{salutation}}. {{full_name}}\n"
            "{{address_line_1}}\n"
            "{{address_line_2}}\n"
            "{{city}},\n"
            "{{state}} - {{pincode}}\n\n"
            "Subject: Confirmation Letter\n\n\n"
            "Dear {{first_name}},\n\n"
            "On behalf of {{company_name}} (the Company) I am pleased to confirm you as a full time "
            "employee in the position of {{designation}} with effect from {{confirmation_date}}.\n\n"
            "All other terms and conditions of your employment as stipulated in your appointment letter "
            "remain unchanged.\n\n"
            "We look forward to your valuable contribution and wish you the very best for a fruitful "
            "career with our company.\n\n\n"
            "For {{company_name}}\n\n\n"
            "{{authorized_signatory_signature}}\n"
            "{{authorized_signatory_name}}\n"
            "{{authorized_signatory_designation}}"
        )),
        ("Confirmation Letter - Formal", (
            "{{date}}\n\n"
            "{{salutation}}. {{full_name}}\n"
            "{{address_line_1}}\n"
            "{{address_line_2}}\n"
            "{{city}},\n"
            "{{state}} - {{pincode}}\n\n"
            "Subject: Confirmation of Employment\n\n\n"
            "Dear {{first_name}},\n\n"
            "On behalf of {{company_name}}, we are pleased to confirm you as a permanent employee in "
            "the position of {{designation}}, {{department}}, with effect from {{confirmation_date}}. "
            "All other terms and conditions of your employment remain unchanged.\n\n"
            "We look forward to your continued contribution.\n\n\n"
            "For {{company_name}}\n\n\n"
            "{{authorized_signatory_signature}}\n"
            "{{authorized_signatory_name}}\n"
            "{{authorized_signatory_designation}}"
        )),
        ("Confirmation Letter - Detailed", (
            "{{date}}\n\n"
            "{{salutation}}. {{full_name}}\n"
            "{{address_line_1}}\n"
            "{{address_line_2}}\n"
            "{{city}},\n"
            "{{state}} - {{pincode}}\n\n"
            "Subject: Confirmation Letter\n\n\n"
            "Dear {{first_name}},\n\n"
            "This is to confirm that you have successfully completed your probation period as "
            "{{designation}} in {{department}}.\n\n"
            "Employee ID: {{employee_code}}\nDepartment: {{department}}\n"
            "Confirmation Date: {{confirmation_date}}\nReporting Manager: {{manager_name}}\n\n"
            "Congratulations and welcome aboard as a confirmed employee of {{company_name}}.\n\n\n"
            "For {{company_name}}\n\n\n"
            "{{authorized_signatory_signature}}\n"
            "{{authorized_signatory_name}}\n"
            "{{authorized_signatory_designation}}"
        )),
    ],
    'increment': [
        ("Increment Letter - Standard", (
            "{{date}}\n\n"
            "{{salutation}}. {{full_name}}\n"
            "{{address_line_1}}\n"
            "{{address_line_2}}\n"
            "{{city}},\n"
            "{{state}} - {{pincode}}\n\n"
            "Subject: Salary Increment Letter\n\n\n"
            "Dear {{first_name}},\n\n"
            "We take this opportunity to congratulate you and express our appreciation for your "
            "valuable contribution in achieving company objectives. We are confident that you will "
            "continue the good work and dedication towards {{company_name}}. In recognition of your "
            "performance, your compensation has been revised effective {{today}}.\n\n"
            "All other terms and conditions of your employment as stipulated in your appointment "
            "letter remain unchanged.\n\n"
            "The year ahead is going to pose several challenges. We demand exceptional performance "
            "from all of us to sustain our contributions. We are confident that you will rise to this "
            "challenge and pool in your energies, competencies and commitment to achieve further "
            "heights.\n\n\n"
            "Sincerely,\nFor {{company_name}}\n\n\n"
            "{{authorized_signatory_signature}}\n"
            "{{authorized_signatory_name}}\n"
            "{{authorized_signatory_designation}}"
        )),
        ("Increment Letter - Formal", (
            "{{date}}\n\n"
            "{{salutation}}. {{full_name}}\n"
            "{{address_line_1}}\n"
            "{{address_line_2}}\n"
            "{{city}},\n"
            "{{state}} - {{pincode}}\n\n"
            "Subject: Revision in Compensation\n\n\n"
            "Dear {{first_name}},\n\n"
            "Management is pleased to announce a revision in your compensation, effective {{today}}, "
            "in recognition of your contribution to {{department}} as {{designation}}. Your reporting "
            "manager {{manager_name}} will share the revised structure separately.\n\n"
            "All other terms and conditions of your employment remain unchanged.\n\n\n"
            "Sincerely,\nFor {{company_name}}\n\n\n"
            "{{authorized_signatory_signature}}\n"
            "{{authorized_signatory_name}}\n"
            "{{authorized_signatory_designation}}"
        )),
        ("Increment Letter - Detailed", (
            "{{date}}\n\n"
            "{{salutation}}. {{full_name}}\n"
            "{{address_line_1}}\n"
            "{{address_line_2}}\n"
            "{{city}},\n"
            "{{state}} - {{pincode}}\n\n"
            "Subject: Salary Increment Letter\n\n\n"
            "Dear {{first_name}},\n\n"
            "Congratulations! Following your performance review, your annual compensation has been "
            "revised effective {{today}}.\n\n"
            "Employee ID: {{employee_code}}\nDesignation: {{designation}}\nDepartment: {{department}}\n"
            "Effective Date: {{today}}\n\n"
            "We appreciate your continued dedication to {{company_name}}.\n\n\n"
            "Sincerely,\nFor {{company_name}}\n\n\n"
            "{{authorized_signatory_signature}}\n"
            "{{authorized_signatory_name}}\n"
            "{{authorized_signatory_designation}}"
        )),
    ],
    'internship_completion': [
        ("Internship Completion Letter - Standard", (
            "Dear {{employee_name}},\n\n"
            "This is to certify that you have successfully completed your internship as {{designation}} "
            "in {{department}} at {{company_name}} as of {{today}}.\n\nRegards,\n{{company_name}}"
        )),
        ("Internship Completion Letter - Formal", (
            "TO WHOMSOEVER IT MAY CONCERN\n\n"
            "This is to certify that {{employee_name}} has successfully completed an internship program "
            "with {{company_name}}, working as {{designation}} in the {{department}} department, "
            "concluding on {{today}}.\n\nWe wish them the very best in their future endeavors.\n\n"
            "Regards,\n{{company_name}}"
        )),
        ("Internship Completion Letter - Detailed", (
            "Dear {{employee_name}},\n\n"
            "Congratulations on completing your internship with {{company_name}}!\n\n"
            "Role: {{designation}}\nDepartment: {{department}}\nSupervisor: {{manager_name}}\n"
            "Completion Date: {{today}}\n\n"
            "We appreciate your hard work and wish you continued success.\n\nRegards,\n{{company_name}}"
        )),
    ],
    'internship_offer': [
        ("Internship Offer Letter - Standard", (
            "Dear {{employee_name}},\n\n"
            "We are pleased to offer you an internship with {{company_name}} as {{designation}}, "
            "starting {{date_of_joining}}. We look forward to having you on our team.\n\n"
            "Regards,\n{{company_name}}"
        )),
        ("Internship Offer Letter - Formal", (
            "Dear {{employee_name}},\n\n"
            "Further to your interview, {{company_name}} is pleased to offer you an internship "
            "position as {{designation}} in {{department}}, commencing {{date_of_joining}}. Kindly "
            "confirm your acceptance at the earliest.\n\nRegards,\nFor {{company_name}}"
        )),
        ("Internship Offer Letter - Detailed", (
            "Dear {{employee_name}},\n\n"
            "We are delighted to offer you an internship with {{company_name}}.\n\n"
            "Role: {{designation}}\nDepartment: {{department}}\nStart Date: {{date_of_joining}}\n"
            "Reporting Manager: {{manager_name}}\n\n"
            "Please sign and return a copy of this letter to confirm your acceptance.\n\n"
            "Regards,\n{{company_name}}"
        )),
    ],
    'offer': [
        ("Offer Letter - Standard", (
            "Dear {{employee_name}},\n\n"
            "We are pleased to offer you the position of {{designation}} at {{company_name}}. "
            "Your date of joining will be {{date_of_joining}}. Please confirm your acceptance of this "
            "offer.\n\nRegards,\n{{company_name}}"
        )),
        ("Offer Letter - Formal", (
            "Dear {{employee_name}},\n\n"
            "Further to your discussions with us, we are pleased to extend an offer of employment for "
            "the position of {{designation}} in {{department}} at {{company_name}}, effective "
            "{{date_of_joining}}. This offer is subject to the terms discussed.\n\n"
            "Regards,\nFor {{company_name}}"
        )),
        ("Offer Letter - Detailed", (
            "Dear {{employee_name}},\n\n"
            "We are excited to offer you a position with {{company_name}}.\n\n"
            "Designation: {{designation}}\nDepartment: {{department}}\nDate of Joining: {{date_of_joining}}\n"
            "Reporting Manager: {{manager_name}}\n\n"
            "Please sign and return a copy of this letter to indicate your acceptance.\n\n"
            "Regards,\n{{company_name}}"
        )),
    ],
    'promotion': [
        ("Promotion Letter - Standard", (
            "Dear {{employee_name}},\n\n"
            "Congratulations! We are pleased to inform you that you have been promoted to "
            "{{designation}} in {{department}}, effective {{today}}.\n\nRegards,\n{{company_name}}"
        )),
        ("Promotion Letter - Formal", (
            "Dear {{employee_name}},\n\n"
            "Management is pleased to announce your promotion to the role of {{designation}} within "
            "{{department}}, in recognition of your consistent performance, effective {{today}}. Your "
            "reporting manager {{manager_name}} will discuss the updated responsibilities with you.\n\n"
            "Regards,\nFor {{company_name}}"
        )),
        ("Promotion Letter - Detailed", (
            "Dear {{employee_name}},\n\n"
            "Congratulations on your well-deserved promotion!\n\n"
            "New Designation: {{designation}}\nDepartment: {{department}}\nEffective Date: {{today}}\n"
            "Reporting Manager: {{manager_name}}\n\n"
            "We look forward to your continued growth with {{company_name}}.\n\nRegards,\n{{company_name}}"
        )),
    ],
    'address_proof': [
        ("Address Proof Letter - Standard", (
            "TO WHOMSOEVER IT MAY CONCERN\n\n"
            "This is to certify that {{employee_name}} ({{employee_code}}) is a permanent employee of "
            "{{company_name}}, working as {{designation}} in {{department}}, since {{date_of_joining}}."
            "\n\nThis letter is issued as proof of address on request of the employee.\n\n"
            "Regards,\n{{company_name}}"
        )),
        ("Address Proof Letter - Formal", (
            "TO WHOMSOEVER IT MAY CONCERN\n\n"
            "We hereby confirm that {{employee_name}}, holding Employee ID {{employee_code}}, is "
            "employed with {{company_name}} as {{designation}} in the {{department}} department. This "
            "letter is issued solely for address verification purposes.\n\nRegards,\nFor {{company_name}}"
        )),
        ("Address Proof Letter - Detailed", (
            "TO WHOMSOEVER IT MAY CONCERN\n\n"
            "This is to certify the following details for {{employee_name}}:\n\n"
            "Employee ID: {{employee_code}}\nDesignation: {{designation}}\nDepartment: {{department}}\n"
            "Date of Joining: {{date_of_joining}}\n\n"
            "This letter has been issued at the request of the employee for address proof purposes.\n\n"
            "Regards,\n{{company_name}}"
        )),
    ],
    'employment': [
        ("Employment Letter - Standard", (
            "TO WHOMSOEVER IT MAY CONCERN\n\n"
            "This is to certify that {{employee_name}} ({{employee_code}}) is currently employed with "
            "{{company_name}} as {{designation}} in {{department}}, since {{date_of_joining}}.\n\n"
            "Regards,\n{{company_name}}"
        )),
        ("Employment Letter - Formal", (
            "TO WHOMSOEVER IT MAY CONCERN\n\n"
            "This letter confirms that {{employee_name}} holds the position of {{designation}} within "
            "the {{department}} department at {{company_name}}, and has been associated with the "
            "organization since {{date_of_joining}}.\n\nRegards,\nFor {{company_name}}"
        )),
        ("Employment Letter - Detailed", (
            "TO WHOMSOEVER IT MAY CONCERN\n\n"
            "This is to certify the employment details of {{employee_name}}:\n\n"
            "Employee ID: {{employee_code}}\nDesignation: {{designation}}\nDepartment: {{department}}\n"
            "Date of Joining: {{date_of_joining}}\nReporting Manager: {{manager_name}}\n\n"
            "Regards,\n{{company_name}}"
        )),
    ],
    'relieving': [
        ("Relieving Letter - Standard", (
            "Dear {{employee_name}},\n\n"
            "This is to confirm that you have been relieved from your duties as {{designation}} at "
            "{{company_name}} as of {{today}}. We thank you for your contributions and wish you well."
            "\n\nRegards,\n{{company_name}}"
        )),
        ("Relieving Letter - Formal", (
            "Dear {{employee_name}},\n\n"
            "This is to formally confirm that your employment with {{company_name}} as {{designation}} "
            "in {{department}} stands terminated with effect from {{today}}, in accordance with your "
            "resignation. All dues, if any, will be settled as per company policy.\n\n"
            "Regards,\nFor {{company_name}}"
        )),
        ("Relieving Letter - Detailed", (
            "Dear {{employee_name}},\n\n"
            "This is to confirm your relieving from {{company_name}}.\n\n"
            "Employee ID: {{employee_code}}\nDesignation: {{designation}}\nDepartment: {{department}}\n"
            "Last Working Day: {{today}}\n\n"
            "We appreciate your contributions and wish you success in your future endeavors.\n\n"
            "Regards,\n{{company_name}}"
        )),
    ],
    'probation_extension': [
        ("Probation Extension Letter - Standard", (
            "Dear {{employee_name}},\n\n"
            "This is to inform you that your probation period as {{designation}} in {{department}} has "
            "been extended, effective {{today}}. Your manager {{manager_name}} will share further "
            "details.\n\nRegards,\n{{company_name}}"
        )),
        ("Probation Extension Letter - Formal", (
            "Dear {{employee_name}},\n\n"
            "Following a review of your performance, management has decided to extend your probation "
            "period in the role of {{designation}}, {{department}}, effective {{today}}. Please "
            "coordinate with {{manager_name}} for the revised evaluation criteria.\n\n"
            "Regards,\nFor {{company_name}}"
        )),
        ("Probation Extension Letter - Detailed", (
            "Dear {{employee_name}},\n\n"
            "This letter confirms an extension to your probation period.\n\n"
            "Designation: {{designation}}\nDepartment: {{department}}\nExtension Effective: {{today}}\n"
            "Reporting Manager: {{manager_name}}\n\n"
            "We encourage you to discuss the areas of improvement with your manager.\n\n"
            "Regards,\n{{company_name}}"
        )),
    ],
    'leave_approval': [
        ("Leave Approval Letter - Standard", (
            "Dear {{employee_name}},\n\n"
            "Your leave request has been approved by {{manager_name}}. Please coordinate with your "
            "team for a smooth handover.\n\nRegards,\n{{company_name}}"
        )),
        ("Leave Approval Letter - Formal", (
            "Dear {{employee_name}},\n\n"
            "This is to confirm that your leave application has been reviewed and approved by "
            "{{manager_name}} on behalf of {{department}}. Kindly ensure a proper handover before "
            "proceeding on leave.\n\nRegards,\nFor {{company_name}}"
        )),
        ("Leave Approval Letter - Detailed", (
            "Dear {{employee_name}},\n\n"
            "Your leave request has been approved.\n\n"
            "Employee ID: {{employee_code}}\nDepartment: {{department}}\nApproved By: {{manager_name}}\n"
            "Approval Date: {{today}}\n\n"
            "Please ensure all pending work is handed over appropriately.\n\nRegards,\n{{company_name}}"
        )),
    ],
    'appointment': [
        ("Appointment Letter - Standard", (
            "Dear {{employee_name}},\n\n"
            "Congratulations on your appointment as {{designation}} in {{department}} at "
            "{{company_name}}, effective {{date_of_joining}}. Employee ID: {{employee_code}}.\n\n"
            "Regards,\n{{company_name}}"
        )),
        ("Appointment Letter - Formal", (
            "Dear {{employee_name}},\n\n"
            "Further to your offer of employment, we are pleased to formally appoint you as "
            "{{designation}} in {{department}} at {{company_name}}, with effect from "
            "{{date_of_joining}}. Your employment shall be governed by the company's standard terms "
            "and conditions.\n\nRegards,\nFor {{company_name}}"
        )),
        ("Appointment Letter - Detailed", (
            "Dear {{employee_name}},\n\n"
            "We are pleased to confirm your appointment with {{company_name}}.\n\n"
            "Employee ID: {{employee_code}}\nDesignation: {{designation}}\nDepartment: {{department}}\n"
            "Date of Joining: {{date_of_joining}}\nReporting Manager: {{manager_name}}\n\n"
            "We look forward to a long and successful association.\n\nRegards,\n{{company_name}}"
        )),
        ("Appointment Letter - Compensation & Probation", (
            "Date: {{date}}\n\n"
            "APPOINTMENT LETTER\n\n"
            "Dear {{salutation}} {{full_name}},\n\n"
            "We are pleased to appoint you as {{designation}} with {{company_name}}, effective from "
            "{{date_of_joining}}.\n\n"
            "Your place of posting will be {{posting_location}}, and you will be reporting to "
            "{{reporting_manager}} ({{reporting_manager_designation}}).\n\n"
            "Your compensation details are as follows:\n\n"
            "Monthly Basic: Rs.{{monthly_basic}}\n"
            "Monthly HRA: Rs.{{monthly_hra}}\n"
            "Monthly PF: Rs.{{monthly_pf}}\n"
            "Monthly Special Allowance: Rs.{{monthly_special_allowance}}\n"
            "Total Monthly CTC: Rs.{{monthly_ctc}}\n\n"
            "Your annual CTC will be Rs.{{annual_ctc}}.\n\n"
            "You will be on probation for {{probation_period}}. During this period, your notice period "
            "will be {{notice_period}}.\n\n"
            "Please note that you are expected to maintain confidentiality and abide by the rules and "
            "policies of {{company_name}}.\n\n"
            "We welcome you to our team and look forward to a mutually rewarding association.\n\n\n"
            "For {{company_name}}\n\n\n"
            "{{authorized_signatory_name}}\n"
            "{{authorized_signatory_designation}}"
        )),
    ],
}

# Fallback monthly wages/keyed by employee id, mirroring the same demo
# figures the Directory's salary-structure panel uses (main.py's
# directory_employee_salary_structure) so numbers stay consistent
# app-wide when an employee has no hr.contract yet.
_DUMMY_WAGES = [
    30000, 45000, 25000, 60000, 35000,
    50000, 40000, 20000, 55000, 38000,
    28000, 42000, 32000, 48000, 22000,
    65000, 36000, 52000, 44000, 26000,
]


def _salary_breakdown(employee):
    contract = employee.env['hr.contract'].search(
        [('employee_id', '=', employee.id), ('state', 'not in', ['cancel'])],
        order='date_start desc', limit=1)
    if contract and contract.wage:
        monthly = float(contract.wage)
    else:
        monthly = float(_DUMMY_WAGES[employee.id % len(_DUMMY_WAGES)])
    parts = standard_breakup(
        monthly, pf_applicable=True, esi_applicable=esi_wage_eligible(monthly),
        **breakup_kwargs(employee.env['kredily.payroll.settings'].get_settings(), employee))
    return {
        'monthly_basic': round(parts['basic']),
        'monthly_hra': 0,
        'monthly_special_allowance': round(parts['special_allowance']),
        'monthly_pf': round(parts['pf_employer']),
        'monthly_ctc': round(monthly),
        'annual_ctc': round(monthly * 12),
    }


class KredilyLetterTemplate(models.Model):
    _name = 'kredily.letter.template'
    _description = 'Kredily Letter Template'
    _order = 'id asc'

    name = fields.Char(string='Name', required=True)
    letter_type = fields.Selection(LETTER_TYPES, string='Letter Type', required=True)
    body = fields.Text(string='Body', required=True)

    def _to_dict(self):
        return {
            'id': self.id,
            'name': self.name,
            'letter_type': self.letter_type,
            'letter_type_label': LETTER_TYPE_LABELS.get(self.letter_type, ''),
            'body': self.body,
        }

    @api.model
    def get_letter_types(self):
        return [{'value': k, 'label': v} for k, v in LETTER_TYPES]

    @api.model
    def ensure_defaults(self):
        existing_names = set(self.search([]).mapped('name'))
        for letter_type, _label in LETTER_TYPES:
            variants = DEFAULT_TEMPLATES.get(letter_type) or [(LETTER_TYPE_LABELS[letter_type], GENERIC_DEFAULT_BODY)]
            for name, body in variants:
                if name in existing_names:
                    continue
                self.create({
                    'name': name,
                    'letter_type': letter_type,
                    'body': body,
                })

    @api.model
    def get_templates(self, letter_type=None):
        self.ensure_defaults()
        domain = [('letter_type', '=', letter_type)] if letter_type else []
        return [t._to_dict() for t in self.search(domain)]

    @api.model
    def create_template(self, vals):
        record = self.create({
            'name': vals.get('name'),
            'letter_type': vals.get('letter_type'),
            'body': vals.get('body') or '',
        })
        return record._to_dict()

    @api.model
    def update_template(self, record_id, vals):
        record = self.browse(record_id)
        if record.exists():
            rec_vals = {}
            if 'name' in vals:
                rec_vals['name'] = vals['name']
            if 'letter_type' in vals:
                rec_vals['letter_type'] = vals['letter_type']
            if 'body' in vals:
                rec_vals['body'] = vals['body']
            record.write(rec_vals)
            return record._to_dict()
        return False

    @api.model
    def delete_template(self, record_id):
        record = self.browse(record_id)
        if record.exists():
            record.unlink()
            return True
        return False


class KredilyLetterRequest(models.Model):
    _name = 'kredily.letter.request'
    _description = 'Kredily Generated Letter'
    _order = 'id desc'

    employee_id = fields.Many2one('hr.employee', string='Employee', required=True)
    letter_type = fields.Selection(LETTER_TYPES, string='Letter Type', required=True)
    template_id = fields.Many2one('kredily.letter.template', string='Template')
    generated_date = fields.Datetime(string='Requested On', default=fields.Datetime.now)
    requested_by = fields.Many2one('res.users', string='Requested By', default=lambda self: self.env.user)
    reason = fields.Char(string='Reason')
    released = fields.Boolean(string='Released', default=False)
    release_date = fields.Datetime(string='Released On')
    rendered_body = fields.Text(string='Rendered Body')
    pdf_data = fields.Binary(string='PDF', attachment=True)
    pdf_filename = fields.Char(string='PDF Filename')

    def _to_dict(self):
        return {
            'id': self.id,
            'employee_id': self.employee_id.id,
            'employee_name': self.employee_id.name,
            'employee_code': self.employee_id.kredily_employee_code or '',
            'letter_type': self.letter_type,
            'letter_type_label': LETTER_TYPE_LABELS.get(self.letter_type, ''),
            'template_name': self.template_id.name if self.template_id else 'Custom',
            'generated_date_display': self.generated_date.strftime('%d/%m/%Y') if self.generated_date else '',
            'release_date_display': self.release_date.strftime('%d/%m/%Y') if self.release_date else '',
            'requested_by_name': self.requested_by.name if self.requested_by else '',
            'released': self.released,
        }

    def _default_letter_body(self):
        label = LETTER_TYPE_LABELS.get(self.letter_type, 'Letter')
        reason = (self.reason or '').strip()
        reason_line = (' Reason: ' + reason + '.') if reason else ''
        return ('<p>To whom it may concern,</p>'
                '<p>This is to confirm that the employee named below is currently associated with the company.'
                ' Letter type: ' + label + '.' + reason_line + '</p>')

    def _ensure_pdf(self):
        self.ensure_one()
        if self.pdf_data:
            return
        template = self.env['kredily.letter.template'].search([('letter_type', '=', self.letter_type)], limit=1)
        body = template.body if template else self._default_letter_body()
        rendered = self._render(body, self.employee_id)
        pdf_bytes = self._generate_pdf(rendered)
        filename = f"{self.employee_id.name}_{LETTER_TYPE_LABELS.get(self.letter_type, 'letter')}.pdf".replace(' ', '_')
        self.write({
            'rendered_body': rendered,
            'pdf_data': base64.b64encode(pdf_bytes),
            'pdf_filename': filename,
        })

    def release_letter(self):
        # The PDF password is first-4-letters + date of birth, so a letter can't be released
        # without the employee's date of birth (it would get a weak, incomplete password).
        if not self.employee_id.birthday:
            raise UserError('Add the date of birth for %s in the employee record before releasing this letter. '
                            'The PDF password needs it.' % (self.employee_id.name or 'this employee'))
        self._ensure_pdf()
        self.write({'released': True, 'release_date': fields.Datetime.now()})
        return self._to_dict()

    @staticmethod
    def _render(body, employee):
        company = employee.company_id or employee.env.company
        today_str = date.today().strftime('%d %B %Y')
        full_name = (employee.name or '').strip()
        first_name = full_name.split(' ')[0] if full_name else ''
        salutation = {'male': 'Mr', 'female': 'Ms'}.get(employee.gender, 'Mr/Ms')
        manager = employee.parent_id
        manager_designation = ((manager.job_id.name if manager.job_id else '') or manager.kredily_job_title or '') if manager else ''
        breakdown = _salary_breakdown(employee)
        replacements = {
            '{{employee_name}}': employee.name or '',
            '{{employee_code}}': employee.kredily_employee_code or '',
            '{{designation}}': (employee.job_id.name if employee.job_id else '') or employee.kredily_job_title or '',
            '{{department}}': employee.department_id.name or '',
            '{{date_of_joining}}': employee.kredily_date_of_joining.strftime('%d %B %Y') if employee.kredily_date_of_joining else '',
            '{{company_name}}': company.name or '',
            '{{manager_name}}': manager.name or '',
            '{{today}}': today_str,
            '{{date}}': today_str,
            '{{confirmation_date}}': today_str,
            '{{salutation}}': salutation,
            '{{full_name}}': full_name,
            '{{first_name}}': first_name,
            '{{address_line_1}}': employee.kredily_curr_address_line1 or '',
            '{{address_line_2}}': employee.kredily_curr_address_line2 or '',
            '{{city}}': employee.kredily_curr_city or '',
            '{{state}}': employee.kredily_curr_state or '',
            '{{pincode}}': employee.kredily_curr_pincode or '',
            '{{posting_location}}': employee.work_location_id.name or '',
            '{{reporting_manager}}': manager.name or '',
            '{{reporting_manager_designation}}': manager_designation,
            '{{probation_period}}': employee.kredily_probation_period or 'the period specified by company policy',
            '{{notice_period}}': employee.kredily_notice_period or 'as per company policy',
            '{{monthly_basic}}': '{:,}'.format(breakdown['monthly_basic']),
            '{{monthly_hra}}': '{:,}'.format(breakdown['monthly_hra']),
            '{{monthly_pf}}': '{:,}'.format(breakdown['monthly_pf']),
            '{{monthly_special_allowance}}': '{:,}'.format(breakdown['monthly_special_allowance']),
            '{{monthly_ctc}}': '{:,}'.format(breakdown['monthly_ctc']),
            '{{annual_ctc}}': '{:,}'.format(breakdown['annual_ctc']),
            '{{authorized_signatory_name}}': employee.env.user.name or '',
            '{{authorized_signatory_designation}}': (
                (employee.env.user.employee_id.job_id.name if employee.env.user.employee_id and employee.env.user.employee_id.job_id else '')
                or 'HR Manager'
            ),
            '{{authorized_signatory_signature}}': '',
        }
        text = body or ''
        for placeholder, value in replacements.items():
            text = text.replace(placeholder, value)
        return text

    # Static letterhead footer content for the Annapurna Travels branch
    # shown on generated letters (this clone is single-tenant, so the rest
    # of the app already hardcodes this company's branding the same way,
    # e.g. kredily_dashboard.js's companyName).
    _FOOTER_TAGLINE = (
        'Ac / Non Ac Coaches & Cabs, Hotel Booking, Package Tour',
        'Industrial / Students Services, Group/Educational/ Pilgrims Tour',
    )
    _FOOTER_ADDRESS = 'Office No. 26, Sahakari Parisar, Kalpana Nagar, Raisen Road'
    _FOOTER_ADDRESS_2 = 'Bhopal, MP.'
    _FOOTER_PHONE = 'Mob.: 9827054100, 9669154100'
    _FOOTER_EMAIL = 'Email : annapurnatravelsbpl@yahoo.com / annapurnatour@gmail.com'
    _FOOTER_WEBSITE = 'Website : annapurnatravelsbhopal.in'

    def _letter_pdf_password(self):
        """Password for the released PDF, as shown on the Letters screen:
        first 4 letters of the first name in CAPITALS (whole first name if shorter)
        followed by the date of birth as DDMMYYYY, e.g. SASI01011990."""
        emp = self.employee_id
        words = (emp.name or '').strip().split()
        first = ''.join(ch for ch in (words[0] if words else '') if ch.isalpha())
        prefix = first.upper()[:4]
        dob = emp.birthday.strftime('%d%m%Y') if emp.birthday else ''
        return prefix + dob

    def _generate_pdf(self, rendered_html):
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.units import mm
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.lib.enums import TA_CENTER
        from reportlab.lib.colors import HexColor, white
        from reportlab.lib.utils import ImageReader
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

        company = self.employee_id.company_id or self.env.company
        styles = getSampleStyleSheet()
        title_style = ParagraphStyle('title', parent=styles['Heading1'], alignment=TA_CENTER, fontSize=15)
        body_style = ParagraphStyle('body', parent=styles['Normal'], fontSize=10.5, leading=16)

        parser = _LetterHtmlToLines()
        parser.feed(rendered_html or '')
        lines = parser.get_lines()

        logo_reader = None
        if company.logo:
            try:
                logo_reader = ImageReader(io.BytesIO(base64.b64decode(company.logo)))
            except Exception:
                logo_reader = None

        def draw_decoration(canvas, _doc):
            page_w, page_h = A4
            canvas.saveState()

            if logo_reader:
                iw, ih = logo_reader.getSize()
                # Faint, large watermark centered behind the letter body.
                try:
                    canvas.saveState()
                    canvas.setFillAlpha(0.07)
                    wm_w = 100 * mm
                    wm_h = wm_w * ih / iw
                    canvas.drawImage(
                        logo_reader, (page_w - wm_w) / 2, (page_h - wm_h) / 2,
                        width=wm_w, height=wm_h, mask='auto', preserveAspectRatio=True,
                    )
                    canvas.restoreState()
                except Exception:
                    pass
                # Letterhead logo, top-right.
                try:
                    hdr_w = 32 * mm
                    hdr_h = hdr_w * ih / iw
                    canvas.drawImage(
                        logo_reader, page_w - 20 * mm - hdr_w, page_h - 12 * mm - hdr_h,
                        width=hdr_w, height=hdr_h, mask='auto', preserveAspectRatio=True,
                    )
                except Exception:
                    pass

            # Footer band with branch tagline / address / contact details.
            footer_h = 22 * mm
            canvas.setFillColor(HexColor('#1c3d6e'))
            canvas.rect(0, 0, page_w, footer_h, fill=1, stroke=0)
            canvas.setFillColor(white)
            canvas.setFont('Helvetica-Bold', 7.5)
            canvas.drawString(12 * mm, footer_h - 7 * mm, self._FOOTER_TAGLINE[0])
            canvas.drawString(12 * mm, footer_h - 12 * mm, self._FOOTER_TAGLINE[1])
            canvas.setFont('Helvetica', 7.5)
            canvas.drawRightString(page_w - 12 * mm, footer_h - 7 * mm, self._FOOTER_ADDRESS)
            canvas.drawRightString(page_w - 12 * mm, footer_h - 12 * mm,
                                    '%s   %s' % (self._FOOTER_ADDRESS_2, self._FOOTER_PHONE))
            canvas.setFont('Helvetica', 7)
            canvas.drawCentredString(page_w / 2, 4 * mm,
                                      '%s     %s' % (self._FOOTER_EMAIL, self._FOOTER_WEBSITE))
            canvas.restoreState()

        buf = io.BytesIO()
        from reportlab.lib.pdfencrypt import StandardEncryption
        doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=38 * mm, bottomMargin=30 * mm,
                                 leftMargin=20 * mm, rightMargin=20 * mm,
                                 encrypt=StandardEncryption(self._letter_pdf_password(), canPrint=1, canModify=0, canCopy=0, canAnnotate=0, strength=128))
        elements = [Paragraph(company.name or 'Company', title_style), Spacer(1, 16)]
        for line in lines:
            try:
                elements.append(Paragraph(line or ' ', body_style))
            except Exception:
                elements.append(Paragraph(xml_escape(line), body_style))
            elements.append(Spacer(1, 4))
        doc.build(elements, onFirstPage=draw_decoration, onLaterPages=draw_decoration)
        return buf.getvalue()

    @api.model
    def generate_letters(self, vals):
        letter_type = vals.get('letter_type')
        template_id = vals.get('template_id')
        body_html = vals.get('body_html')
        employee_ids = vals.get('employee_ids') or []
        if not body_html or not employee_ids:
            return []
        template = self.env['kredily.letter.template'].browse(template_id) if template_id else self.env['kredily.letter.template']
        created = self.browse()
        for emp_id in employee_ids:
            employee = self.env['hr.employee'].browse(emp_id)
            if not employee.exists():
                continue
            rendered = self._render(body_html, employee)
            create_vals = {
                'employee_id': emp_id,
                'letter_type': letter_type,
                'rendered_body': rendered,
            }
            if template.exists():
                create_vals['template_id'] = template.id
            record = self.create(create_vals)
            pdf_bytes = record._generate_pdf(rendered)
            filename = f"{employee.name}_{LETTER_TYPE_LABELS.get(letter_type, 'letter')}.pdf".replace(' ', '_')
            record.write({
                'pdf_data': base64.b64encode(pdf_bytes),
                'pdf_filename': filename,
            })
            created += record
        return [r._to_dict() for r in created]

    @api.model
    def get_letter_requests(self):
        return [r._to_dict() for r in self.search([])]

    @api.model
    def delete_letter_request(self, record_id):
        record = self.browse(record_id)
        if record.exists():
            record.unlink()
            return True
        return False

    @api.model
    def release_letter_request(self, record_id):
        record = self.browse(record_id)
        if record.exists():
            return record.release_letter()
        return False

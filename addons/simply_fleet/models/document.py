import base64
import logging
import re

from odoo import models, fields, api, _
from odoo.exceptions import AccessError, UserError, ValidationError
from datetime import datetime, timedelta

_logger = logging.getLogger(__name__)

def post_init_hook(cr, registry):
   cr.execute("""
       INSERT INTO simply_fleet_document_name (name, active, create_uid, create_date, write_uid, write_date)
       SELECT DISTINCT d.name, true, 1, NOW(), 1, NOW()
       FROM simply_fleet_document d
       WHERE d.name NOT IN (SELECT name FROM simply_fleet_document_name)
       AND d.name IS NOT NULL
       ON CONFLICT ON CONSTRAINT simply_fleet_document_name_unique_document_name DO NOTHING;
   """)
   
   cr.execute("""
       INSERT INTO simply_fleet_issuing_authority (name, active, create_uid, create_date, write_uid, write_date)
       SELECT DISTINCT d.issuing_authority, true, 1, NOW(), 1, NOW()
       FROM simply_fleet_document d
       WHERE d.issuing_authority NOT IN (SELECT name FROM simply_fleet_issuing_authority)
       AND d.issuing_authority IS NOT NULL
       ON CONFLICT ON CONSTRAINT simply_fleet_issuing_authority_unique_authority_name DO NOTHING;
   """)

class DocumentName(models.Model):
   _name = 'simply.fleet.document.name'
   _description = 'Document Names'
   _rec_name = 'name'

   name = fields.Char(string='Name', required=True)
   description = fields.Text(string='Description')
   active = fields.Boolean(default=True)

   _sql_constraints = [
       ('unique_document_name', 'UNIQUE(name)', 'Document name must be unique!')
   ]

   _SF_STANDARD_NAMES = (
       'Registration Certificate', 'Insurance', 'Permit', 'Fitness Certificate',
       'PUC Certificate', 'Road Tax', 'National Permit', 'Driving Licence',
       'Warranty', 'Purchase Invoice',
   )

   @api.model
   def _sf_ensure_standard_names(self):
       """Seed the standard document names on a database that has (almost) none,
       so users have something to pick. A database that already has its own
       list (3 or more names) is left untouched."""
       if self.sudo().with_context(active_test=False).search_count([]) >= 3:
           return True
       have = {n.lower() for n in self.sudo().with_context(active_test=False).search([]).mapped('name')}
       self.sudo().create([{'name': n} for n in self._SF_STANDARD_NAMES if n.lower() not in have])
       return True

class IssuingAuthority(models.Model):
   _name = 'simply.fleet.issuing.authority'
   _description = 'Issuing Authorities'
   _rec_name = 'name'

   name = fields.Char(string='Name', required=True)
   description = fields.Text(string='Description')
   active = fields.Boolean(default=True)

   _sql_constraints = [
       ('unique_authority_name', 'UNIQUE(name)', 'Authority name must be unique!')
   ]

class DocumentReminder(models.Model):
   _name = 'simply.fleet.document.reminder'
   _description = 'Document Reminders'
   _order = 'days_before'

   document_id = fields.Many2one('simply.fleet.document', string='Document')
   days_before = fields.Integer(string='Days Before Expiry', required=True)
   reminder_type = fields.Selection([
       ('email', 'Email'),
       ('notification', 'System Notification'),
       ('both', 'Both')
   ], string='Reminder Type', required=True, default='both')
   is_active = fields.Boolean(string='Active', default=True)
   
   _sql_constraints = [
       ('unique_reminder_days', 
        'UNIQUE(document_id, days_before)',
        'You cannot set multiple reminders for the same number of days!')
   ]

class Document(models.Model):
   _name = 'simply.fleet.document'
   _description = 'Vehicle Documents'
   _inherit = ['mail.thread', 'mail.activity.mixin']
   _order = 'expiry_date'

   # Changed from Char to Many2one field to select from predefined document names
   document_name_id = fields.Many2one(
       'simply.fleet.document.name', 
       string='Document Name', 
       required=True, 
       tracking=True
   )
   
   # Keep the old name field for backward compatibility but make it computed
   name = fields.Char(
       string='Document Name (Text)', 
       related='document_name_id.name', 
       store=True, 
       readonly=True
   )
   
   vehicle_id = fields.Many2one('simply.fleet.vehicle', string='Vehicle', required=True, tracking=True)
   available_to_driver = fields.Boolean(string='Available to Driver/Operator', tracking=True)
   custom_details = fields.Text(string='Custom Details', help='JSON-encoded list of {title, value} pairs')
   document_number = fields.Char(string='Document Number', tracking=True)
   agent_id = fields.Many2one(
       'simply.fleet.document.agent', string='Agent', tracking=True, ondelete='restrict',
       help='The agent the document was made through, and who to contact for its renewal or any issue.')
   agent_name = fields.Char(string='Agent Name', related='agent_id.name', readonly=True)
   agent_phone = fields.Char(string='Agent Phone Number', related='agent_id.phone', readonly=True)
   issue_date = fields.Date(string='Issue Date', tracking=True)
   expiry_date = fields.Date(string='Expiry Date', tracking=True)
   document_file = fields.Binary(string='Document File', required=True, attachment=True)
   file_name = fields.Char(string='File Name')
   image_ids = fields.One2many('simply.fleet.document.image', 'document_id', string='Additional Photos')

   @api.model
   def _sf_check_pdf(self, vals):
       """Documents must be PDFs. Checked only when a file is being set, so
       documents saved before this rule stay editable."""
       if not vals.get('document_file'):
           return
       name = (vals.get('file_name') or '').strip().lower()
       if name and not name.endswith('.pdf'):
           raise ValidationError(_('Only PDF files can be uploaded as documents.'))
       try:
           head = base64.b64decode(vals['document_file'][:16] if isinstance(vals['document_file'], str)
                                   else vals['document_file'][:16])
       except Exception:
           return
       if head and not head.lstrip().startswith(b'%PDF'):
           raise ValidationError(_('Only PDF files can be uploaded as documents.'))

   # A scan or photo whose LONGER side is below this many pixels is a thumbnail that
   # cannot show the numbers of a card or certificate. (Crisp but small digital RC
   # cards, e.g. 781 x 247 px, are fine, so the long side is used, not the short one.)
   # PDFs made from text (Vahan print-outs etc.) are exempt. Clarity beyond this is
   # confirmed by the person uploading, using the tick box.
   SF_MIN_IMAGE_SIDE = 640

   @api.model
   def _sf_file_quality_problem(self, data):
       """Returns a plain-language problem if the file is too small / low
       quality to read every number in it, else False. Never raises: when the
       file cannot be inspected it is let through."""
       import io
       try:
           raw = base64.b64decode(data) if isinstance(data, (str, bytes)) else b''
           if not raw:
               return False
           small = None
           if raw.lstrip().startswith(b'%PDF'):
               from PyPDF2 import PdfFileReader
               reader = PdfFileReader(io.BytesIO(raw), strict=False)
               if reader.isEncrypted:
                   return False
               sides = []
               text_len = 0
               for i in range(min(reader.getNumPages(), 2)):
                   page = reader.getPage(i)
                   try:
                       text_len += len((page.extractText() or '').strip())
                   except Exception:
                       pass
                   xobjs = (page.get('/Resources') or {}).get('/XObject')
                   xobjs = xobjs.getObject() if xobjs is not None else {}
                   for key in xobjs:
                       obj = xobjs[key].getObject()
                       if obj.get('/Subtype') == '/Image':
                           sides.append(max(int(obj.get('/Width', 0)), int(obj.get('/Height', 0))))
               if text_len >= 80 or not sides:
                   return False  # a text document, or nothing we can measure
               small = max(sides)
           else:
               from PIL import Image
               w, h = Image.open(io.BytesIO(raw)).size
               small = max(w, h)
           if small and small < self.SF_MIN_IMAGE_SIDE:
               return _(
                   'This file is too small to read every number in it (the picture is only '
                   '%(px)s pixels across). Please scan it flat, or take a closer, sharp, well-lit photo '
                   'so that every number and figure is clearly readable, then upload it again.', px=small)
       except Exception:
           _logger.debug('sf quality check skipped', exc_info=True)
       return False

   @api.model
   def sf_check_file_quality(self, data):
       """Called by the vehicle form right after a file is chosen."""
       return self._sf_file_quality_problem(data) or False

   @api.model
   def _sf_check_quality(self, vals):
       if vals.get('document_file') and not self.env.su:
           problem = self._sf_file_quality_problem(vals['document_file'])
           if problem:
               raise ValidationError(problem)

   def _sf_check_duplicate(self, vehicle_id, name_id, exclude_ids=()):
       """A vehicle never gets a second current document of the same name
       (Insurance, Permit, ...). A renewal replaces the file of the existing one:
       the old file is kept as a previous version."""
       if not vehicle_id or not name_id:
           return
       domain = [('vehicle_id', '=', vehicle_id), ('document_name_id', '=', name_id), ('active', '=', True)]
       if exclude_ids:
           domain.append(('id', 'not in', list(exclude_ids)))
       if self.sudo().with_context(active_test=False).search_count(domain):
           name = self.env['simply.fleet.document.name'].sudo().browse(name_id).name
           raise ValidationError(_(
               '%(name)s already exists for this vehicle. Open it and use "Update / Renew Document" '
               'to upload the new file: the old one is kept as a previous version.', name=name))

   @api.model_create_multi
   def create(self, vals_list):
       seen = set()
       for vals in vals_list:
           key = (vals.get('vehicle_id'), vals.get('document_name_id'))
           if vals.get('active', True) and key[0] and key[1]:
               if key in seen:
                   self._sf_check_duplicate(key[0], key[1])
                   raise ValidationError(_('The same document name cannot be added twice for one vehicle.'))
               seen.add(key)
               self._sf_check_duplicate(key[0], key[1])
       for vals in vals_list:
           self._sf_check_pdf(vals)
           self._sf_check_quality(vals)
           if not self.env.su:
               problem = self._sf_recognition_problem(vals.get('document_file'), vals.get('document_name_id'))
               if problem:
                   raise ValidationError(problem)
           # Every new document must come with its expiry reminder (users and the
           # app; system scripts, imports and tests running as superuser are exempt).
           if not self.env.su and not vals.get('expiry_date'):
               raise ValidationError(_('An expiry reminder is required: set the expiry date of the document.'))
       return super().create(vals_list)

   def write(self, vals):
       self._sf_check_pdf(vals)
       if vals.get('document_file') and self._sf_file_differs(vals['document_file']):
           self._sf_check_quality(vals)
       if not self.env.su and ('document_name_id' in vals or vals.get('document_file')):
           # The file must be what the document name says it is (an RC card must not
           # be saved as "Insurance"): checked for a new file and for a renamed document.
           new_file = vals.get('document_file')
           for rec in self:
               name_id = vals.get('document_name_id', rec.document_name_id.id)
               if new_file and rec._sf_file_differs(new_file):
                   data = new_file
               elif 'document_name_id' in vals and vals['document_name_id'] != rec.document_name_id.id:
                   data = rec.document_file
               else:
                   continue
               problem = self._sf_recognition_problem(data, name_id)
               if problem:
                   raise ValidationError(problem)
       if {'vehicle_id', 'document_name_id', 'active'} & set(vals):
           for rec in self:
               veh = vals.get('vehicle_id', rec.vehicle_id.id)
               nam = vals.get('document_name_id', rec.document_name_id.id)
               becomes_active = vals.get('active', rec.active)
               # Only when the vehicle / name changes or the document is brought
               # back: re-saving an unchanged document must never be blocked.
               changed = (veh != rec.vehicle_id.id or nam != rec.document_name_id.id
                          or (becomes_active and not rec.active))
               if becomes_active and changed:
                   self._sf_check_duplicate(veh, nam, exclude_ids=rec.ids)
       # Archiving hides a document just like deleting it, so it is Admin-only too.
       if 'active' in vals and not vals['active'] and not self.env.su \
               and not self.env.user.has_group('base.group_system'):
           raise AccessError(_('Only an Admin can delete (or archive) a saved document.'))
       if vals.get('document_file'):
           # Changing the file means the reminder must be set again for it.
           if not self.env.su and not vals.get('expiry_date') and self._sf_file_differs(vals['document_file']):
               raise ValidationError(_('An expiry reminder is required when the document is changed: set its expiry date.'))
           self._sf_archive_previous_file(vals['document_file'])
       return super().write(vals)

   def _sf_file_differs(self, new_file):
       new_str = new_file.decode() if isinstance(new_file, bytes) else new_file
       for rec in self:
           old = rec.document_file
           old_str = old.decode() if isinstance(old, bytes) else (old or '')
           if old_str != new_str:
               return True
       return False

   def _sf_archive_previous_file(self, new_file):
       """Replacing a document's file never loses the old one: it is kept as a
       read-only previous version before the new file is stored."""
       new_str = new_file.decode() if isinstance(new_file, bytes) else new_file
       Version = self.env['simply.fleet.document.version'].sudo()
       for rec in self:
           old = rec.document_file
           if not old:
               continue
           old_str = old.decode() if isinstance(old, bytes) else old
           if old_str == new_str:
               continue  # same file uploaded again: nothing to keep
           Version.create({
               'document_id': rec.id,
               'document_file': old_str,
               'file_name': rec.file_name,
               'replaced_by_id': self.env.uid,
           })

   # ── Expiry reminder (shows up in Reminders > Vehicle Renewals) ──────────
   def _sf_reminder_task(self):
       """The Expense Task a document's reminder is filed under: the one named
       like the document (created on first use), so Vehicle Renewals lists e.g.
       "Insurance" or "Permit" for it."""
       self.ensure_one()
       Task = self.env['simply.fleet.expense.task'].sudo().with_context(active_test=False)
       name = (self.document_name_id.name or '').strip()
       task = Task.search([('name', '=ilike', name)], limit=1)
       if not task:
           task = Task.create({'name': name, 'is_recurring': True, 'apply_to_all': True})
       elif not task.active:
           task.active = True
       return task

   def sf_save_reminder(self, payload):
       """Create, update or remove the Vehicle Renewal that carries this
       document's expiry reminder. `payload` (from the vehicle form):
       enabled, due_date, renew_days, notify_days, user_ids, note."""
       self.ensure_one()
       Renewal = self.env['simply.fleet.vehicle.renewal'].with_context(active_test=False)
       existing = Renewal.search([('document_id', '=', self.id)], limit=1)
       payload = payload or {}
       if not payload.get('enabled'):
           if existing:
               if not self.env.su and not self.env.user.has_group('base.group_system'):
                   raise ValidationError(_('The expiry reminder of a document is mandatory and cannot be removed.'))
               existing.sudo().unlink()  # only ever this document's own reminder
           return False
       due = payload.get('due_date')
       if not due:
           raise ValidationError(_('Expiry date is required to set a reminder.'))
       if not self.env.su and not payload.get('user_ids'):
           raise ValidationError(_('Choose at least one user to send the reminder notification to.'))
       renew_days = max(int(payload.get('renew_days') or 0), 0)
       vals = {
           'vehicle_id': self.vehicle_id.id,
           'task_id': self._sf_reminder_task().id,
           'document_id': self.id,
           'is_recurring': bool(renew_days),
           'recurring_interval_days': renew_days,
           'due_date': due,
           'notify_before_days': max(int(payload.get('notify_days') or 0), 0),
           'notify_user_ids': [(6, 0, [int(u) for u in (payload.get('user_ids') or [])])],
           'notify_email_note': payload.get('note') or False,
           'active': True,
       }
       updates = self._sf_file_updates()
       if existing:
           # While reminders are going out, only a NEW document (file) can end
           # them: moving the expiry date alone on the old file is not enough.
           if (not self.env.su and not self.env.user.has_group('base.group_system')
                   and str(existing.due_date) != str(due)
                   and updates == existing.file_updates_seen
                   and existing._sf_notification_reasons()):
               raise ValidationError(_(
                   'Reminders for this document continue until a new valid document is uploaded. '
                   'Use Change to upload the new file; its expiry date can then be set.'))
           vals['file_updates_seen'] = updates
           existing.write(vals)
       else:
           vals['file_updates_seen'] = updates
           existing = Renewal.create(vals)
       self.write({'expiry_date': due})
       return existing.id

   def _sf_file_updates(self):
       """How many times the document's file has been replaced (each replacement
       keeps the old file as a previous version)."""
       self.ensure_one()
       return self.env['simply.fleet.document.version'].sudo().search_count([('document_id', '=', self.id)])

   def unlink(self):
       # A saved document can only be deleted by an Admin (the access rules say
       # the same; this also covers callers that reach unlink some other way).
       if not self.env.su and not self.env.user.has_group('base.group_system'):
           raise AccessError(_('Only an Admin can delete a saved document.'))
       return super().unlink()
   notes = fields.Text(string='Notes')
   
   # Changed from Char to Many2one field to select from predefined authorities
   issuing_authority_id = fields.Many2one(
       'simply.fleet.issuing.authority', 
       string='Issuing Authority', 
       tracking=True
   )
   
   # Keep the old issuing_authority field for backward compatibility but make it computed
   issuing_authority = fields.Char(
       string='Issuing Authority (Text)', 
       related='issuing_authority_id.name', 
       store=True, 
       readonly=True
   )
   
   renewal_cost = fields.Float(string='Renewal Cost', tracking=True)
   reminder_ids = fields.One2many('simply.fleet.document.reminder', 'document_id', string='Reminders')
   last_renewal_date = fields.Date(string='Last Renewal Date', tracking=True)
   next_renewal_date = fields.Date(string='Next Renewal Date', compute='_compute_next_renewal_date', store=True)
   state = fields.Selection([
       ('valid', 'Valid'),
       ('expired', 'Expired'),
       ('expiring_soon', 'Expiring Soon')
   ], string='Status', compute='_compute_document_status', store=True, tracking=True)
   days_to_expire = fields.Integer(string='Days to Expire', compute='_compute_days_to_expire', store=True)
   active = fields.Boolean(default=True)

   @api.model
   def _update_document_expiry_status(self):
       today = fields.Date.today()
       documents = self.search([('expiry_date', '!=', False)])
       for doc in documents:
           delta = doc.expiry_date - today
           doc.days_to_expire = max(delta.days, 0)
           doc._compute_document_status()

   @api.depends('expiry_date')
   def _compute_days_to_expire(self):
       today = fields.Date.today()
       for record in self:
           if record.expiry_date:
               delta = record.expiry_date - today
               record.days_to_expire = max(delta.days, 0)
           else:
               record.days_to_expire = 0

   @api.depends('expiry_date', 'reminder_ids.days_before')
   def _compute_document_status(self):
       today = fields.Date.today()
       for record in self:
           if not record.expiry_date:
               record.state = 'valid'
           elif record.expiry_date < today:
               record.state = 'expired'
           elif (record.expiry_date - today).days <= 30:
               record.state = 'expiring_soon'
           else:
               record.state = 'valid'

   @api.depends('expiry_date')
   def _compute_next_renewal_date(self):
       for record in self:
           if record.expiry_date:
               record.next_renewal_date = record.expiry_date
           else:
               record.next_renewal_date = False

   @api.constrains('issue_date', 'expiry_date')
   def _check_dates(self):
       for record in self:
           if record.issue_date and record.expiry_date:
               if record.issue_date > record.expiry_date:
                   raise ValidationError('Issue Date cannot be later than Expiry Date')

   def _generate_document_reminder_notifications(self):
       today = fields.Date.today()
       expiring_documents = self.search([
           ('state', '=', 'expiring_soon'),
           ('active', '=', True)
       ])
       
       for doc in expiring_documents:
           if doc.reminder_ids:
               for reminder in doc.reminder_ids:
                   if reminder.is_active:
                       if reminder.reminder_type in ['email', 'both']:
                           pass
                       if reminder.reminder_type in ['notification', 'both']:
                           pass


class DocumentImage(models.Model):
   _name = 'simply.fleet.document.image'
   _description = 'Vehicle Document Additional Photo'
   _order = 'sequence, id'

   document_id = fields.Many2one('simply.fleet.document', string='Document', required=True, ondelete='cascade')
   image = fields.Binary(string='Photo', required=True, attachment=True)
   file_name = fields.Char(string='File Name')
   sequence = fields.Integer(string='Sequence', default=10)


class DocumentVersion(models.Model):
   """An earlier file of a document, kept when the file is replaced. Created
   only by the system; nobody edits or deletes versions (they go only when an
   Admin deletes the whole document)."""
   _name = 'simply.fleet.document.version'
   _description = 'Vehicle Document Previous Version'
   _order = 'id desc'

   document_id = fields.Many2one('simply.fleet.document', string='Document', required=True,
                                 ondelete='cascade', index=True)
   document_file = fields.Binary(string='File', required=True, attachment=True)
   file_name = fields.Char(string='File Name')
   replaced_on = fields.Datetime(string='Replaced On', default=fields.Datetime.now, readonly=True)
   replaced_by_id = fields.Many2one('res.users', string='Replaced By', readonly=True)

   def write(self, vals):
       raise AccessError(_('Previous versions of a document cannot be changed.'))

   def unlink(self):
       # Removed only through the database cascade when an Admin deletes the document.
       if not self.env.su:
           raise AccessError(_('Previous versions of a document cannot be deleted.'))
       return super().unlink()


class DocumentAgent(models.Model):
   """An agent documents are made through (insurance, permit, fitness agents...).
   Created once, then picked again for the next document."""
   _name = 'simply.fleet.document.agent'
   _description = 'Document Agent'
   _order = 'name'

   name = fields.Char(string='Agent Name', required=True)
   phone = fields.Char(string='Mobile Number')
   active = fields.Boolean(default=True)
   document_count = fields.Integer(string='Documents', compute='_compute_document_count')

   def _compute_document_count(self):
       data = self.env['simply.fleet.document'].with_context(active_test=False)._read_group(
           [('agent_id', 'in', self.ids)], ['agent_id'], ['__count'])
       counts = {agent.id: count for agent, count in data}
       for rec in self:
           rec.document_count = counts.get(rec.id, 0)

   @api.constrains('name', 'phone')
   def _check_agent_details(self):
       """An agent always has a name and a mobile number (at least 10 digits)."""
       if self.env.context.get('sf_agent_migration'):
           return
       for rec in self:
           if not (rec.name or '').strip():
               raise ValidationError(_('The agent name is required.'))
           if len(re.sub(r'\D', '', rec.phone or '')) < 10:
               raise ValidationError(_('A mobile number with at least 10 digits is required for the agent "%s".', rec.name))

   def unlink(self):
       for rec in self:
           if rec.document_count:
               raise UserError(_(
                   '"%(name)s" is used by %(n)s document(s) and cannot be deleted.',
                   name=rec.name, n=rec.document_count))
       return super().unlink()

   @api.model
   def _sf_migrate_agents(self):
       """One-off: documents that already carry a typed agent name/phone get a
       matching Agent record. Idempotent; harmless on a fresh database."""
       cr = self.env.cr
       cr.execute("""SELECT column_name FROM information_schema.columns
                      WHERE table_name = 'simply_fleet_document'
                        AND column_name IN ('agent_name', 'agent_phone')""")
       cols = {r[0] for r in cr.fetchall()}
       if 'agent_name' not in cols:
           return True
       phone_sql = 'agent_phone' if 'agent_phone' in cols else 'NULL'
       cr.execute("SELECT id, agent_name, %s FROM simply_fleet_document "
                  "WHERE agent_name IS NOT NULL AND agent_name <> '' AND agent_id IS NULL" % phone_sql)
       for doc_id, name, phone in cr.fetchall():
           name = name.strip()
           phone = (phone or '').strip() or False
           agent = self.sudo().with_context(active_test=False, sf_agent_migration=True).search(
               [('name', '=ilike', name), ('phone', '=', phone)], limit=1)
           if not agent:
               agent = self.sudo().with_context(sf_agent_migration=True).create({'name': name, 'phone': phone})
           cr.execute("UPDATE simply_fleet_document SET agent_id = %s WHERE id = %s", (agent.id, doc_id))
       return True

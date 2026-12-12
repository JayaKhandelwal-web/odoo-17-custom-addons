import logging

from odoo import SUPERUSER_ID, api

_logger = logging.getLogger(__name__)


def migrate(cr, version):
    """Give every existing (current) vehicle document an expiry reminder.

    Reminders under Reminders > Vehicle Renewals are created when a document is
    saved with its reminder switched on. Documents added before that existed have
    none, so Vehicle Renewals looked empty. Each current document that has an
    expiry date and no reminder gets one, due on the expiry date.

    No recipients are set, so this sends NO notification: recipients and
    "notify before" days can be chosen later from the vehicle's document."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    Doc = env['simply.fleet.document']
    Renewal = env['simply.fleet.vehicle.renewal'].with_context(active_test=False)
    docs = Doc.search([('active', '=', True), ('expiry_date', '!=', False), ('vehicle_id', '!=', False)])
    have = set(Renewal.search([('document_id', 'in', docs.ids)]).mapped('document_id').ids)
    made = 0
    for doc in docs:
        if doc.id in have or not (doc.document_name_id.name or '').strip():
            continue
        Renewal.create({
            'vehicle_id': doc.vehicle_id.id,
            'task_id': doc._sf_reminder_task().id,
            'document_id': doc.id,
            'is_recurring': False,
            'due_date': doc.expiry_date,
            'file_updates_seen': doc._sf_file_updates(),
            'active': True,
        })
        made += 1
    _logger.info("simply_fleet: created %s document expiry reminders for Vehicle Renewals", made)

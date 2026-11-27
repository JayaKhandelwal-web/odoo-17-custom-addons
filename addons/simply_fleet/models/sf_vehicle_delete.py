import logging

from psycopg2 import IntegrityError

from odoo import _, api, models
from odoo.exceptions import AccessError, UserError

_logger = logging.getLogger(__name__)

# Records that are deleted together with the vehicle (the dialog tells the user so).
_SF_VEHICLE_CASCADE_MODELS = (
    'simply.fleet.fuel.log',
    'simply.fleet.vehicle.service',
    'simply.fleet.expense.log',
    'simply.fleet.maintenance.reminder',
    'simply.fleet.vehicle.renewal',
    'simply.fleet.document',  # its images cascade through the document FK
    # cascade at DB level too, but deleted here through the ORM as the caller
    'simply.fleet.issue',
    'simply.fleet.mileage',
    'simply.fleet.equipment.vehicle.link',
    'simply.fleet.vehicle.image',
)

# Records that block the deletion: (model, label shown in the message).
# Optional models (other addons) are only checked when installed.
_SF_VEHICLE_BLOCKING_MODELS = (
    ('simply.vehicle.work.order', 'work orders'),
    ('simply.fleet.vehicle.inspection', 'inspections'),
    ('simply.fleet.trip', 'trips'),
    ('simply.fleet.trip.income', 'trip incomes'),
    ('simply.fleet.trip.expense', 'trip expenses'),
    ('transport.trip', 'transport trips'),
    ('simply.fleet.daily.timesheet', 'timesheets'),
    ('simply.fleet.tanker.dispensing', 'tanker dispensing logs'),
    ('simply.fleet.battery', 'batteries'),
    ('simply.fleet.tyre', 'tyres'),
    ('simply.fleet.vehicle.asset', 'vehicle assets'),
    ('simply.fleet.logbook', 'logbooks'),
    ('fleet.logbook.entry', 'logbook entries'),
    ('transport.logbook.entry', 'transport logbook entries'),
    ('fleet.booking', 'bookings'),
)


class SimplyFleetVehicleDelete(models.Model):
    _inherit = 'simply.fleet.vehicle'

    def _sf_vehicle_fk_fields(self, model):
        """Stored Many2one fields of `model` pointing to the vehicle model."""
        return [
            name for name, field in model._fields.items()
            if field.type == 'many2one' and field.store
            and field.comodel_name == self._name
        ]

    def _sf_vehicle_blockers(self):
        """Return {label: count} of records that forbid deleting self."""
        blockers = {}
        for model_name, label in _SF_VEHICLE_BLOCKING_MODELS:
            if model_name not in self.env:
                continue
            model = self.env[model_name].with_context(active_test=False)
            fk_names = self._sf_vehicle_fk_fields(model)
            if not fk_names:
                continue
            domain = [(fk, 'in', self.ids) for fk in fk_names]
            if len(domain) > 1:
                domain = ['|'] * (len(domain) - 1) + domain
            try:
                count = model.search_count(domain)
            except AccessError:
                # The caller cannot read this model (e.g. bookings), but its
                # records must still block the delete. sudo() is used only for
                # a read-only count limited to this vehicle FK domain; nothing
                # but the number is exposed.
                count = model.sudo().search_count(domain)
            if count:
                blockers[label] = count
        return blockers

    def _sf_vehicle_blocked_error(self, blockers):
        lines = ', '.join('%s %s' % (count, label) for label, count in blockers.items())
        return UserError(_(
            "This vehicle cannot be deleted because it is still used by: %(lines)s. "
            "Set the vehicle to Inactive instead of deleting it.",
            lines=lines,
        ))

    def sf_delete_vehicle(self):
        """Delete vehicles together with their fill-ups, services, expenses,
        reminders, renewals and documents. Blocked (UserError) when work
        orders, inspections, trips, etc. reference them. All-or-nothing."""
        if not self:
            return True
        self.check_access_rights('unlink')
        self.check_access_rule('unlink')
        if not self.env.su and not self.env.user.has_group('base.group_system'):
            docs = self.env['simply.fleet.document'].sudo().with_context(active_test=False).search_count(
                [('vehicle_id', 'in', self.ids)])
            if docs:
                raise UserError(_(
                    "This vehicle has %(n)s saved document(s), which only an Admin can delete. "
                    "Ask an Admin to delete the vehicle, or set it to Inactive instead.",
                    n=docs,
                ))
        try:
            with self.env.cr.savepoint():
                blockers = self._sf_vehicle_blockers()
                if blockers:
                    raise self._sf_vehicle_blocked_error(blockers)
                for model_name in _SF_VEHICLE_CASCADE_MODELS:
                    if model_name not in self.env:
                        continue
                    model = self.env[model_name].with_context(active_test=False)
                    fk_names = self._sf_vehicle_fk_fields(model)
                    domain = [(fk, 'in', self.ids) for fk in fk_names]
                    if not domain:
                        continue
                    if len(domain) > 1:
                        domain = ['|'] * (len(domain) - 1) + domain
                    model.search(domain).unlink()
                self.unlink()
        except IntegrityError:
            # Safety net for restrict FKs on models not listed above (set-null
            # FKs do not raise; they are simply cleared by the database).
            _logger.info("Vehicle delete blocked by a foreign key", exc_info=True)
            raise UserError(_(
                "This vehicle cannot be deleted because other records still "
                "reference it. Set the vehicle to Inactive instead of deleting it."
            ))
        return True

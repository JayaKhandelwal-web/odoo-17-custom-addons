import logging
from odoo import api, fields, models

_logger = logging.getLogger(__name__)

# ── Template codes (must match exactly what you create in Interakt dashboard) ──
TMPL_BOOKING_CONFIRMED = 'transport_booking_confirmed'
TMPL_OTP_BOARDING      = 'transport_otp_boarding'
TMPL_TRIP_STARTED      = 'transport_trip_started'
TMPL_BOARDED           = 'transport_boarded'
TMPL_DROPPED           = 'transport_dropped'
TMPL_CANCELLED         = 'transport_booking_cancelled'
TMPL_NO_SHOW           = 'transport_no_show'
TMPL_SOS_ALERT         = 'transport_sos_alert'


def _get_phone(employee):
    """Return (phone, country_code) for an employee, or (None, None)."""
    phone = employee.mobile_phone or employee.work_phone or ''
    phone = phone.strip().replace(' ', '').replace('-', '')
    if not phone:
        return None, None
    # Split country code if present
    if phone.startswith('+'):
        # e.g. +919876543210 → country=+91, number=9876543210
        if len(phone) > 3 and phone[1:3].isdigit():
            return phone[3:], '+' + phone[1:3]
        return phone[1:], '+91'
    return phone, '+91'


class TransportBookingWhatsApp(models.Model):
    """Send WhatsApp notifications on booking state changes."""
    _inherit = 'transport.booking'

    def _wa_send(self, template_code, phone, country_code,
                 body_values=None, employee=None, log_model=None, log_res_id=None):
        """Helper: look up config + template, send, log."""
        try:
            config = self.env['interakt.config'].sudo().search(
                [('active', '=', True)], limit=1)
            if not config:
                _logger.warning("WhatsApp: no active Interakt config — skipping.")
                return

            template = self.env['interakt.template'].sudo().search(
                [('template_code', '=', template_code), ('active', '=', True)], limit=1)

            # Ensure user exists in Interakt
            if employee:
                config.create_or_update_user(
                    phone=phone,
                    country_code=country_code,
                    user_name=employee.name,
                )

            result = config.send_template_message(
                phone=phone,
                country_code=country_code,
                template_name=template_code,
                body_values=body_values,
                callback_data=f"{template_code}_{log_res_id or 0}",
            )

            # Log the message
            log_vals = {
                'config_id': config.id,
                'template_id': template.id if template else False,
                'phone_number': phone,
                'country_code': country_code,
                'recipient_name': employee.name if employee else '',
                'template_name': template_code,
                'body_values': str(body_values or []),
                'model_name': log_model or self._name,
                'res_id': log_res_id or self.id,
                'sent_date': fields.Datetime.now(),
                'status': 'sent' if result.get('status') == 'success' else 'failed',
                'message_id': result.get('message_id', ''),
                'error_message': result.get('message') if result.get('status') != 'success' else False,
            }
            self.env['interakt.message.log'].sudo().create(log_vals)

        except Exception as e:
            _logger.error("WhatsApp send error [%s]: %s", template_code, e)

    # ── Booking confirmed ──────────────────────────────────────────────────
    def action_confirm_booking(self):
        """Called when booking is created (state=booked). Send confirmation."""
        res = super().action_confirm_booking() if hasattr(super(), 'action_confirm_booking') else True
        self._send_booking_confirmed()
        return res

    def _send_booking_confirmed(self):
        for booking in self:
            emp = booking.employee_id
            phone, cc = _get_phone(emp)
            if not phone:
                continue
            trip = booking.trip_id
            self._wa_send(
                TMPL_BOOKING_CONFIRMED, phone, cc,
                body_values=[
                    emp.name,
                    trip.name or '',
                    trip.route_id.name or '',
                    str(trip.date or ''),
                    str(trip.scheduled_departure or ''),
                    booking.pickup_stop_id.name if booking.pickup_stop_id else '',
                    booking.dropoff_stop_id.name if booking.dropoff_stop_id else '',
                ],
                employee=emp,
                log_res_id=booking.id,
            )

    # ── OTP sent (when boarding OTP is generated) ─────────────────────────
    def _send_otp_whatsapp(self):
        for booking in self:
            emp = booking.employee_id
            phone, cc = _get_phone(emp)
            if not phone or not booking.otp:
                continue
            self._wa_send(
                TMPL_OTP_BOARDING, phone, cc,
                body_values=[emp.name, str(booking.otp), booking.trip_id.name or ''],
                employee=emp,
                log_res_id=booking.id,
            )

    # ── Boarded ───────────────────────────────────────────────────────────
    def action_board(self):
        res = super().action_board()
        for booking in self:
            if booking.state == 'boarded':
                emp = booking.employee_id
                phone, cc = _get_phone(emp)
                if phone:
                    self._wa_send(
                        TMPL_BOARDED, phone, cc,
                        body_values=[emp.name, booking.trip_id.name or ''],
                        employee=emp,
                        log_res_id=booking.id,
                    )
        return res

    # ── Dropped ───────────────────────────────────────────────────────────
    def _send_dropped_notification(self):
        for booking in self:
            emp = booking.employee_id
            phone, cc = _get_phone(emp)
            if not phone:
                continue
            self._wa_send(
                TMPL_DROPPED, phone, cc,
                body_values=[emp.name, booking.trip_id.route_id.destination_name or ''],
                employee=emp,
                log_res_id=booking.id,
            )

    # ── Cancelled ─────────────────────────────────────────────────────────
    def action_cancel(self):
        res = super().action_cancel()
        for booking in self:
            if booking.state == 'cancelled':
                emp = booking.employee_id
                phone, cc = _get_phone(emp)
                if phone:
                    self._wa_send(
                        TMPL_CANCELLED, phone, cc,
                        body_values=[
                            emp.name,
                            booking.trip_id.name or '',
                            booking.cancellation_reason or 'N/A',
                        ],
                        employee=emp,
                        log_res_id=booking.id,
                    )
        return res

    # ── No-Show ───────────────────────────────────────────────────────────
    def action_no_show(self):
        res = super().action_no_show()
        for booking in self:
            if booking.state == 'no_show':
                emp = booking.employee_id
                phone, cc = _get_phone(emp)
                if phone:
                    self._wa_send(
                        TMPL_NO_SHOW, phone, cc,
                        body_values=[emp.name, booking.trip_id.name or ''],
                        employee=emp,
                        log_res_id=booking.id,
                    )
        return res

    # ── write() hook — catch state=booked for new bookings ────────────────
    def write(self, vals):
        res = super().write(vals)
        if vals.get('state') == 'booked':
            self._send_booking_confirmed()
        if vals.get('otp'):
            self._send_otp_whatsapp()
        if vals.get('state') == 'dropped':
            self._send_dropped_notification()
        return res

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for record in records:
            if record.state == 'booked':
                record._send_booking_confirmed()
        return records


class TransportTripWhatsApp(models.Model):
    """Send WhatsApp notifications on trip state changes + SOS."""
    _inherit = 'transport.trip'

    def _notify_all_booked_employees(self, template_code, body_fn):
        """Send a WhatsApp to every booked (non-cancelled) employee on the trip."""
        booking_model = self.env['transport.booking']
        for trip in self:
            bookings = booking_model.search([
                ('trip_id', '=', trip.id),
                ('state', 'not in', ('cancelled', 'no_show')),
            ])
            for booking in bookings:
                emp = booking.employee_id
                phone, cc = _get_phone(emp)
                if not phone:
                    continue
                body_values = body_fn(trip, booking, emp)
                booking._wa_send(
                    template_code, phone, cc,
                    body_values=body_values,
                    employee=emp,
                    log_model='transport.trip',
                    log_res_id=trip.id,
                )

    def action_start(self):
        res = super().action_start()
        # Notify all booked employees that trip has started
        self._notify_all_booked_employees(
            TMPL_TRIP_STARTED,
            lambda trip, booking, emp: [
                emp.name,
                trip.name or '',
                trip.route_id.name or '',
                trip.driver_id.name if trip.driver_id else '',
                trip.vehicle_id.name if trip.vehicle_id else '',
                booking.pickup_stop_id.name if booking.pickup_stop_id else '',
            ],
        )
        return res

    def action_sos(self):
        res = super().action_sos()
        # Notify admin users about SOS
        for trip in self:
            if trip.sos_triggered:
                admin_employees = self.env['hr.employee'].search([
                    ('user_id.groups_id', 'in', [
                        self.env.ref('employee_transport.group_transport_admin').id
                    ])
                ])
                for admin in admin_employees:
                    phone, cc = _get_phone(admin)
                    if not phone:
                        continue
                    trip.env['transport.booking']._wa_send(
                        self=trip.env['transport.booking'],
                        template_code=TMPL_SOS_ALERT,
                        phone=phone,
                        country_code=cc,
                        body_values=[
                            trip.name or '',
                            trip.driver_id.name if trip.driver_id else '',
                            trip.vehicle_id.name if trip.vehicle_id else '',
                            trip.vehicle_id.registration_no if trip.vehicle_id else '',
                            str(fields.Datetime.now()),
                        ],
                        employee=admin,
                        log_model='transport.trip',
                        log_res_id=trip.id,
                    )
        return res

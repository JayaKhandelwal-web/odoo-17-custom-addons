#!/usr/bin/env python3
"""
Full end-to-end test for WhatsApp automation in Employee Transport.
Tests every state trigger and reports which templates fired.
"""
import odoo
from odoo import api, SUPERUSER_ID
from unittest.mock import patch

odoo.tools.config.parse_config(['--config', '/etc/odoo/odoo.conf'])
registry = odoo.registry('odoo17')

PASS = "✅ PASS"
FAIL = "❌ FAIL"
SKIP = "⚠️  SKIP"

results = []

def log(stage, status, detail=""):
    results.append((stage, status, detail))
    print(f"  {status}  {stage}" + (f" — {detail}" if detail else ""))

print("\n" + "="*65)
print("  EMPLOYEE TRANSPORT — WHATSAPP AUTOMATION TEST")
print("="*65 + "\n")

with registry.cursor() as cr:
    env = api.Environment(cr, SUPERUSER_ID, {})

    # ── 1. Setup: Interakt config with dummy key ────────────────────────
    print("── SETUP ──────────────────────────────────────────────────────")

    cfg = env['interakt.config'].search([('active', '=', True)], limit=1)
    if not cfg:
        cfg = env['interakt.config'].create({
            'name': 'Test Config (Dummy)',
            'api_key': 'DUMMY_TEST_KEY_NOT_REAL',
            'base_url': 'https://api.interakt.ai/v1',
            'active': True,
        })
        log("Interakt config created", PASS, "dummy key — API calls will fail but logs will be written")
    else:
        log("Interakt config", PASS, f"exists: {cfg.name}")

    # ── 2. Check templates loaded ───────────────────────────────────────
    templates = env['interakt.template'].search([])
    expected = [
        'transport_booking_confirmed',
        'transport_otp_boarding',
        'transport_trip_started',
        'transport_boarded',
        'transport_dropped',
        'transport_booking_cancelled',
        'transport_no_show',
        'transport_sos_alert',
    ]
    print(f"\n── TEMPLATES ({len(templates)} found) ─────────────────────────────────")
    for code in expected:
        t = env['interakt.template'].search([('template_code', '=', code)], limit=1)
        if t:
            log(f"Template: {code}", PASS)
        else:
            log(f"Template: {code}", FAIL, "not found in DB")

    # ── 3. Create test employee with phone number ───────────────────────
    print("\n── TEST DATA ──────────────────────────────────────────────────")

    emp = env['hr.employee'].search([('name', '=', 'Test Driver Employee')], limit=1)
    if not emp:
        emp = env['hr.employee'].create({
            'name': 'Test Driver Employee',
            'mobile_phone': '+919876543210',
            'job_title': 'Software Engineer',
        })
    else:
        emp.write({'mobile_phone': '+919876543210'})
    log("Test employee", PASS, f"{emp.name} | phone: {emp.mobile_phone}")

    # Get existing trip (confirmed)
    trip = env['transport.trip'].search([('state', '=', 'confirmed')], limit=1)
    if not trip:
        log("Confirmed trip", FAIL, "No confirmed trip found — run create_sample_data.py first")
        cr.rollback()
        exit(1)
    log("Test trip", PASS, f"{trip.name} | route: {trip.route_id.name}")

    # Get route stops
    stops = trip.route_id.stop_ids
    pickup = stops.filtered(lambda s: s.stop_type in ('pickup', 'both'))[:1]
    dropoff = stops.filtered(lambda s: s.stop_type in ('drop', 'both'))[:1]
    if not pickup:
        pickup = stops[:1]
    if not dropoff:
        dropoff = stops[-1:]

    # ── Helper: count logs before/after ────────────────────────────────
    def log_count_for(template_code):
        return env['interakt.message.log'].search_count([
            ('template_name', '=', template_code)
        ])

    def check_fired(stage, template_code, count_before):
        count_after = log_count_for(template_code)
        fired = count_after > count_before
        status = PASS if fired else FAIL
        detail = f"log entry created (total: {count_after})" if fired else "NO log entry found"
        log(stage, status, detail)
        return count_after

    # ── Mock send_template_message to avoid real API calls ─────────────
    # We patch it to return success so logs are written correctly
    def mock_send(*args, **kwargs):
        return {'status': 'success', 'message_id': 'MOCK_MSG_ID'}

    print("\n── STAGE TESTS ────────────────────────────────────────────────")

    with patch.object(type(cfg), 'send_template_message', mock_send), \
         patch.object(type(cfg), 'create_or_update_user', return_value=True):

        # ── TEST 1: Create booking → booking_confirmed fires ───────────
        print("\n  [1] Creating booking (state=booked)...")
        c1 = log_count_for('transport_booking_confirmed')
        booking = env['transport.booking'].create({
            'trip_id': trip.id,
            'employee_id': emp.id,
            'pickup_stop_id': pickup.id if pickup else False,
            'dropoff_stop_id': dropoff.id if dropoff else False,
        })
        check_fired("Booking confirmed WhatsApp", 'transport_booking_confirmed', c1)
        log("Booking created", PASS, f"{booking.name} | state: {booking.state}")

        # ── TEST 2: OTP generated → otp_boarding fires ─────────────────
        print("\n  [2] Generating OTP...")
        c2 = log_count_for('transport_otp_boarding')
        import random
        booking.write({'otp': str(random.randint(1000, 9999))})
        check_fired("OTP WhatsApp", 'transport_otp_boarding', c2)

        # ── TEST 3: Trip started → trip_started fires to all bookings ──
        print("\n  [3] Starting trip (action_start)...")
        c3 = log_count_for('transport_trip_started')
        trip.action_start()
        check_fired("Trip started WhatsApp", 'transport_trip_started', c3)
        log("Trip state", PASS, f"state: {trip.state}")

        # ── TEST 4: Board passenger → boarded fires ────────────────────
        print("\n  [4] Boarding passenger (action_board)...")
        c4 = log_count_for('transport_boarded')
        booking.action_board()
        check_fired("Boarded WhatsApp", 'transport_boarded', c4)
        log("Booking state after board", PASS, f"state: {booking.state}")

        # ── TEST 5: Mark dropped → dropped fires ──────────────────────
        print("\n  [5] Marking as dropped...")
        c5 = log_count_for('transport_dropped')
        booking.write({'state': 'dropped'})
        check_fired("Dropped WhatsApp", 'transport_dropped', c5)

        # ── TEST 6: Create another booking and cancel it ───────────────
        print("\n  [6] Creating & cancelling a booking...")
        trip2 = env['transport.trip'].search([('state', '=', 'confirmed')], limit=1)
        if trip2:
            c6 = log_count_for('transport_booking_cancelled')
            booking2 = env['transport.booking'].create({
                'trip_id': trip2.id,
                'employee_id': emp.id,
                'pickup_stop_id': pickup.id if pickup else False,
                'dropoff_stop_id': dropoff.id if dropoff else False,
            })
            booking2.write({'cancellation_reason': 'Test cancellation'})
            booking2.action_cancel()
            check_fired("Cancellation WhatsApp", 'transport_booking_cancelled', c6)
        else:
            log("Cancellation WhatsApp", SKIP, "no second confirmed trip available")

        # ── TEST 7: No-show ────────────────────────────────────────────
        print("\n  [7] Testing no-show...")
        trip3 = env['transport.trip'].search([('state', '=', 'in_progress')], limit=1)
        if not trip3:
            trip3 = trip  # already in_progress from step 3
        c7 = log_count_for('transport_no_show')
        booking3 = env['transport.booking'].create({
            'trip_id': trip3.id,
            'employee_id': emp.id,
            'pickup_stop_id': pickup.id if pickup else False,
            'dropoff_stop_id': dropoff.id if dropoff else False,
        })
        booking3.action_no_show()
        check_fired("No-show WhatsApp", 'transport_no_show', c7)

        # ── TEST 8: SOS alert ──────────────────────────────────────────
        print("\n  [8] Triggering SOS alert...")
        c8 = log_count_for('transport_sos_alert')
        trip3.action_sos()
        # SOS fires to admins — check if any admin has a phone
        admin_group = env.ref('employee_transport.group_transport_admin')
        admins = env['hr.employee'].search([
            ('user_id.groups_id', 'in', [admin_group.id])
        ])
        admin_phones = [a for a in admins if a.mobile_phone or a.work_phone]
        if not admin_phones:
            log("SOS WhatsApp", SKIP,
                "no admin employee has a phone number — add mobile to Administrator employee")
        else:
            check_fired("SOS WhatsApp", 'transport_sos_alert', c8)

    # ── Final summary ───────────────────────────────────────────────────
    total_logs = env['interakt.message.log'].search_count([])
    cr.commit()

print("\n" + "="*65)
print("  SUMMARY")
print("="*65)
passed = sum(1 for _, s, _ in results if s == PASS)
failed = sum(1 for _, s, _ in results if s == FAIL)
skipped = sum(1 for _, s, _ in results if s == SKIP)
print(f"\n  ✅ Passed : {passed}")
print(f"  ❌ Failed : {failed}")
print(f"  ⚠️  Skipped: {skipped}")
print(f"\n  Total WhatsApp log entries written: {total_logs}")
print("\n  All logs visible in Odoo:")
print("  → Interakt WhatsApp → Message Logs\n")
if failed == 0:
    print("  🎉 All automations are wired up correctly!")
    print("  Once you add your real Interakt API key, messages will deliver.\n")
else:
    print("  ⚠️  Some stages did not fire. Check details above.\n")

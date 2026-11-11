# -*- coding: utf-8 -*-
import base64
import hashlib
import hmac
import json
import logging

from odoo import http
from odoo.http import request
from odoo.tools import Markup

_logger = logging.getLogger(__name__)

TRANSFER_STATE_LABELS = {
    'SUCCESS': 'success',
    'FAILED': 'failed',
    'REVERSED': 'failed',
    'PENDING': 'pending',
    'FLAGGED': 'pending',
}

# Cashfree Payouts sends these as {'event': ..., 'transferId': ..., 'referenceId': ..., 'utr': ...}
EVENT_TO_STATUS = {
    'TRANSFER_SUCCESS': 'SUCCESS',
    'TRANSFER_FAILED': 'FAILED',
    'TRANSFER_REVERSED': 'REVERSED',
    'TRANSFER_ACKNOWLEDGED': 'PENDING',
}


def _signature_is_valid(payload, secret):
    """Cashfree signs the webhook: base64(HMAC-SHA256(secret, values sorted by key))."""
    signature = payload.get('signature')
    if not signature or not secret:
        return False
    data = {k: v for k, v in payload.items() if k != 'signature'}
    message = ''.join(str(data[k]) for k in sorted(data))
    expected = base64.b64encode(
        hmac.new(secret.encode(), message.encode(), hashlib.sha256).digest()
    ).decode()
    return hmac.compare_digest(expected, str(signature))


class CashfreePayoutWebhook(http.Controller):

    @http.route(
        '/cashfree/payout/webhook',
        type='http',
        auth='public',
        methods=['POST'],
        csrf=False,
    )
    def cashfree_payout_webhook(self, **kwargs):
        """
        Cashfree Payouts webhook endpoint.

        Configure this URL in your Cashfree Merchant Dashboard:
        https://<your-odoo-domain>/cashfree/payout/webhook

        Cashfree sends a signed POST on transfer success/failure/reversal.
        Both the flat format (event/transferId/utr) and the nested
        data.transfer.* format are understood.
        """
        try:
            payload = json.loads(request.httprequest.data.decode('utf-8'))
        except Exception:
            payload = kwargs
        if not isinstance(payload, dict):
            payload = {}

        # ── Verify the signature before trusting anything in the payload ──
        secret = request.env['ir.config_parameter'].sudo().get_param('cashfree_payout.client_secret', '')
        if not _signature_is_valid(payload, secret):
            _logger.warning(
                'Cashfree webhook rejected: missing or invalid signature (event=%s, transfer=%s).',
                payload.get('event'), payload.get('transferId') or payload.get('transfer_id'),
            )
            return request.make_response(
                'Invalid signature', headers={'Content-Type': 'text/plain'}, status=403
            )

        _logger.info(
            'Cashfree Payout Webhook received: event=%s transfer=%s',
            payload.get('event'), payload.get('transferId') or payload.get('transfer_id'),
        )

        # ── Extract fields from webhook payload ──
        nested = payload.get('data')
        transfer = nested.get('transfer', {}) if isinstance(nested, dict) else {}

        transfer_id = (
            payload.get('transfer_id')
            or payload.get('transferId')
            or transfer.get('transfer_id')
        )
        event = (payload.get('event') or '').upper()
        cf_status = (
            payload.get('transfer_status')
            or transfer.get('transfer_status')
            or EVENT_TO_STATUS.get(event, '')
        ).upper()
        utr = (
            payload.get('bank_account_utr')
            or payload.get('utr')
            or transfer.get('utr')
            or ''
        )
        failure_reason = payload.get('reason') or transfer.get('reason') or ''
        cf_transfer_id = (
            payload.get('cf_transfer_id')
            or payload.get('referenceId')
            or transfer.get('cf_transfer_id')
            or ''
        )

        if not transfer_id or not cf_status:
            # Not a transfer status event (e.g. CREDIT_CONFIRMATION, balance alerts).
            _logger.info('Cashfree webhook: event %s is not a transfer status update, ignored.', event or '?')
            return request.make_response('Ignored', headers={'Content-Type': 'text/plain'})

        # ── Find matching expense sheet ──
        sheet = request.env['hr.expense.sheet'].sudo().search(
            [('cashfree_payout_reference', '=', transfer_id)], limit=1
        )
        custom_expense = False
        if not sheet and 'custom.new.expense' in request.env:
            custom_expense = request.env['custom.new.expense'].sudo().search(
                [('transfer_id', '=', transfer_id)], limit=1
            )

        if not sheet and not custom_expense:
            # Transfers made from other modules or the Cashfree dashboard also reach this URL.
            _logger.info('Cashfree webhook: transfer %s is not an expense payout, ignored.', transfer_id)
            return request.make_response('Not Found', headers={'Content-Type': 'text/plain'})

        if sheet:
            odoo_state = TRANSFER_STATE_LABELS.get(cf_status, 'pending')
            vals = {
                'cashfree_payout_state': odoo_state,
                'cashfree_utr': utr,
                'cashfree_failure_reason': failure_reason if odoo_state == 'failed' else False,
            }
            sheet.write(vals)

            if odoo_state == 'success':
                sheet.message_post(
                    body=Markup(
                        '✅ <b>Cashfree Payout Confirmed via Webhook!</b><br/>'
                        '<b>UTR:</b> {utr}<br/>'
                        '<b>Amount:</b> ₹{amount} transferred to {employee}'
                    ).format(
                        utr=utr,
                        amount=sheet.total_amount,
                        employee=sheet.employee_id.name,
                    )
                )
            elif odoo_state == 'failed':
                sheet.message_post(
                    body=Markup(
                        '❌ <b>Cashfree Payout Failed (Webhook)!</b><br/>'
                        '<b>Reason:</b> {reason}'
                    ).format(reason=failure_reason or 'Unknown')
                )
                sheet._notify_failure()

            _logger.info(
                'Cashfree webhook processed: sheet=%s, status=%s', sheet.name, odoo_state
            )
        else:
            # Cashfree repeats notifications; do nothing for one we already applied.
            if (
                cf_status == 'SUCCESS'
                and custom_expense.payout_status == 'SUCCESS'
                and custom_expense.state == 'paid'
                and (not utr or custom_expense.payout_utr == utr)
            ):
                _logger.info(
                    'Cashfree webhook: custom_expense=%s already confirmed, nothing to do.', custom_expense.name
                )
                return request.make_response('OK', headers={'Content-Type': 'text/plain'})

            status_code = (
                payload.get('status_code')
                or transfer.get('status_code', '')
            )
            status_desc = (
                payload.get('status_description')
                or transfer.get('status_description', '')
                or failure_reason
            )

            vals = {'payout_status': cf_status}
            # The flat webhook format has no code/description; keep what is already stored.
            if status_code:
                vals['payout_status_code'] = status_code
            if status_desc:
                vals['payout_description'] = status_desc
            if utr:
                vals['payout_utr'] = utr
            if cf_transfer_id:
                vals['cf_transfer_id'] = cf_transfer_id

            if cf_status in ('FAILED', 'REVERSED'):
                vals['state'] = 'failed'
            elif cf_status == 'SUCCESS':
                vals['state'] = 'paid'

            custom_expense.write(vals)

            if cf_status == 'SUCCESS':
                custom_expense.message_post(
                    body=Markup(
                        '✅ <b>Cashfree Payout Confirmed via Webhook!</b><br/>'
                        '<b>UTR:</b> {utr}<br/>'
                        '<b>Amount:</b> ₹{amount} transferred to {employee}'
                    ).format(
                        utr=utr,
                        amount=custom_expense.total_amount,
                        employee=custom_expense.employee_id.name,
                    )
                )
                try:
                    custom_expense.action_send_receipt()
                except Exception as send_err:
                    _logger.error("Error sending receipt automatically in webhook for custom expense %s: %s", custom_expense.name, send_err)
            elif cf_status in ('FAILED', 'REVERSED'):
                custom_expense.message_post(
                    body=Markup(
                        '❌ <b>Cashfree Payout Failed (Webhook)!</b><br/>'
                        '<b>Reason:</b> {reason}'
                    ).format(reason=status_desc or 'Unknown')
                )

            _logger.info(
                'Cashfree webhook processed: custom_expense=%s, status=%s', custom_expense.name, cf_status
            )

        return request.make_response('OK', headers={'Content-Type': 'text/plain'})

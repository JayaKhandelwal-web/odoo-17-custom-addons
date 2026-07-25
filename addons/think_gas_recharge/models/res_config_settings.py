# -*- coding: utf-8 -*-
from odoo import api, fields, models


class ResConfigSettings(models.TransientModel):
    _inherit = 'res.config.settings'

    # ── Think Gas NEFT virtual account (read-only, pre-configured) ────────────
    think_gas_virtual_account = fields.Char(
        string='Think Gas Virtual Account',
        default='ZTHKGB000000021684',
        config_parameter='think_gas.virtual_account',
        readonly=True,
        help='Virtual account assigned to Annapurna Travels by Think Gas (IndusInd Bank).',
    )
    think_gas_ifsc = fields.Char(
        string='IFSC Code',
        default='INDB0000005',
        config_parameter='think_gas.ifsc',
        readonly=True,
    )
    think_gas_beneficiary_name = fields.Char(
        string='Beneficiary Name',
        default='THINK GAS BHOPAL PRIVATE LIMITED',
        config_parameter='think_gas.beneficiary_name',
        readonly=True,
    )

    # ── Portal credentials for auto balance sync ──────────────────────────────
    think_gas_portal_username = fields.Char(
        string='Think Gas Portal Username',
        config_parameter='think_gas.portal_username',
        help='Your Think Gas portal login username.',
    )
    think_gas_portal_password = fields.Char(
        string='Think Gas Portal Password',
        config_parameter='think_gas.portal_password',
    )

    # ── Live CCMS balance (auto-synced from Think Gas API) ────────────────────
    think_gas_ccms_balance = fields.Float(
        string='Current CCMS Balance (₹)',
        config_parameter='think_gas.ccms_balance',
        digits=(10, 2),
        help='Auto-updated by syncing with Think Gas. You can also update manually.',
    )
    think_gas_last_synced = fields.Char(
        string='Last Synced',
        config_parameter='think_gas.last_synced',
        readonly=True,
    )

    # ── Low balance alert ─────────────────────────────────────────────────────
    think_gas_low_balance_threshold = fields.Float(
        string='Low Balance Alert Threshold (₹)',
        config_parameter='think_gas.low_balance_threshold',
        default=2000.0,
    )
    think_gas_alert_email = fields.Char(
        string='Alert Email',
        config_parameter='think_gas.alert_email',
    )

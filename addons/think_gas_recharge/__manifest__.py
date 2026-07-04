# -*- coding: utf-8 -*-
{
    'name': 'Think Gas CCMS Recharge',
    'version': '17.0.1.0.0',
    'category': 'Fleet',
    'summary': 'Top up Think Gas CCMS balance via Cashfree NEFT payout',
    'description': """
        Automates Think Gas Mileage+ CCMS account top-ups for fleet vehicles.
        - Tracks CCMS Balance and card-level CNG usage
        - One-click Cashfree NEFT payout to Think Gas virtual account
        - Low-balance email alerts
        - Fund load history with UTR tracking
        - CNG card management linked to fleet vehicles
    """,
    'author': 'Annapurna Travels',
    'depends': ['mail', 'simply_fleet', 'cashfree_expense_payout'],
    'data': [
        'security/think_gas_security.xml',
        'security/ir.model.access.csv',
        'data/sequence.xml',
        'data/mail_template.xml',
        'data/cron.xml',
        'views/think_gas_dashboard_action.xml',
        'views/think_gas_card_views.xml',
        'views/think_gas_fund_load_views.xml',
        'views/think_gas_transaction_views.xml',
        'views/res_config_settings_views.xml',
        'views/menu.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'think_gas_recharge/static/src/css/think_gas.css',
            'think_gas_recharge/static/src/css/think_gas_dashboard.css',
            'think_gas_recharge/static/src/xml/think_gas_dashboard.xml',
            'think_gas_recharge/static/src/js/think_gas_dashboard.js',
        ],
    },
    'installable': True,
    'auto_install': False,
    'license': 'LGPL-3',
    'application': False,
}

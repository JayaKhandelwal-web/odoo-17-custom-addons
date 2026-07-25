{
    'name': 'Advanced Payroll Settings',
    'version': '17.0.1.0.0',
    'category': 'Human Resources/Payroll',
    'summary': 'Advanced Settings for Payroll Configuration (Custom OWL Dashboard)',
    'description': 'Provides a custom OWL dashboard for advanced payroll settings including pay cycle, payout date, and toggle switches.',
    'author': 'Antigravity',
    'depends': ['base', 'web'],
    'data': [
        'views/dashboard_actions.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'advanced_payroll_settings/static/src/css/payroll_settings.css',
            'advanced_payroll_settings/static/src/js/payroll_settings.js',
            'advanced_payroll_settings/static/src/xml/payroll_settings.xml',
        ],
    },
    'installable': True,
    'application': False,
    'license': 'LGPL-3',
}

{
    'name': 'Kredily Payroll',
    'version': '17.0.1.0.0',
    'summary': 'Kredily-style Payroll Setup Interface',
    'category': 'Payroll',
    'depends': ['web'],
    'data': [
        'views/payroll_settings_template.xml',
        'views/declaration_template.xml',
    ],
    'assets': {
        'web.assets_frontend': [
            'kredily_payroll/static/src/css/payroll.css',
        ],
    },
    'installable': True,
    'application': True,
    'auto_install': False,
    'license': 'LGPL-3',
}

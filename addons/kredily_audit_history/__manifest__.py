{
    'name': 'Kredily Audit History',
    'version': '17.0.1.0.0',
    'category': 'Human Resources/Payroll',
    'summary': 'Payroll Audit History page styled like Kredily',
    'depends': ['hr_payroll_community', 'web'],
    'data': [
        'security/ir.model.access.csv',
        'data/audit_history_data.xml',
        'views/audit_history_views.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'kredily_audit_history/static/src/css/audit_history.css',
            'kredily_audit_history/static/src/xml/audit_history.xml',
            'kredily_audit_history/static/src/js/audit_history.js',
        ],
    },
    'installable': True,
    'auto_install': False,
    'application': False,
    'license': 'LGPL-3',
}

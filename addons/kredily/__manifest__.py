{
    'name': 'Kredily',
    'version': '17.0.1.0.0',
    'category': 'Human Resources/Payroll',
    'summary': 'Kredily-style Payroll Dashboard',
    'description': 'A replica of the Kredily payroll dashboard interface.',
    'author': 'Kredily',
    'depends': ['base', 'hr', 'web', 'hr_payroll_community'],
    'data': [
        'security/ir.model.access.csv',
        'views/menu.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'kredily/static/src/css/kredily.css',
            'kredily/static/src/xml/kredily_dashboard_v2.xml',
            'kredily/static/src/js/kredily_dashboard_v2.js',
        ],
    },
    'installable': True,
    'application': True,
    'license': 'LGPL-3',
}

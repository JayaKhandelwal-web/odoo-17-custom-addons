{
    'name': 'Kredily',
    'version': '17.0.1.0.6',
    'category': 'Human Resources/Payroll',
    'summary': 'Kredily-style Payroll Dashboard',
    'description': 'A replica of the Kredily payroll dashboard interface.',
    'author': 'Kredily',
    'depends': ['base', 'hr', 'web', 'hr_payroll_community', 'hr_attendance'],
    'data': [
        'security/ir.model.access.csv',
        'data/kredily_sequence.xml',
        'data/kredily_departments.xml',
        'data/kredily_designations.xml',
        'views/menu.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'kredily/static/src/css/kredily.css',
            'kredily/static/src/css/kredily_dashboard_v2.css',
            'kredily/static/src/xml/kredily_dashboard_v2.xml',
            'kredily/static/src/js/kredily_dashboard_v2.js',
            'kredily/static/src/xml/kredily_directory.xml',
            'kredily/static/src/js/kredily_directory.js',
        ],
    },
    'installable': True,
    'application': True,
    'license': 'LGPL-3',
}

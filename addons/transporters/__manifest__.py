{
    'name': 'Transporters',
    'version': '17.0.1.0.11',
    'category': 'Operations/Transport',
    'summary': 'Transport booking, dispatch and billing dashboard',
    'sequence': 2,
    'description': """
        Transporters
        ============
        Manage transport orders, drivers, vehicles and customers with a
        quick-glance operations dashboard (Quotes, Sales, Jobs, Payments).
    """,
    'author': 'Your Company',
    'website': 'https://www.yourcompany.com',
    'depends': ['base', 'mail', 'web'],
    'data': [
        'security/transporters_security.xml',
        'security/ir.model.access.csv',

        'data/transporters_sequence.xml',
        'data/transporters_vehicle_type_data.xml',
        'data/transporters_followup_defaults.xml',

        'views/transporters_order_views.xml',
        'views/transporters_driver_views.xml',
        'views/transporters_vehicle_views.xml',
        'views/transporters_customer_views.xml',
        'views/dashboard_views.xml',
        'views/transporters_menus.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'transporters/static/src/css/transporters_shell.css',
            'transporters/static/src/xml/transporters_shell.xml',
            'transporters/static/src/js/transporters_shell.js',
        ],
    },
    'demo': [],
    'installable': True,
    'application': True,
    'auto_install': False,
    'license': 'LGPL-3',
}

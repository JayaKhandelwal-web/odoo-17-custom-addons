# -*- coding: utf-8 -*-
{
    'name': 'P&G Bus Billing Statement',
    'version': '17.0.1.0.0',
    'summary': 'Monthly Bus Diesel & Hire Billing Statement for P&G Mandideep',
    'description': 'Track monthly bus run KM, diesel consumption, diesel cost, and hire charges per vehicle.',
    'category': 'Accounting',
    'author': 'Annapurna Travels',
    'license': 'LGPL-3',
    'depends': ['mail'],
    'data': [
        'security/ir.model.access.csv',
        'views/pg_bus_billing_views.xml',
        'views/pg_bus_billing_menu.xml',
        'report/pg_bus_billing_report.xml',
        'report/pg_bus_billing_report_template.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
}

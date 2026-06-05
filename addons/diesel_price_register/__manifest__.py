# -*- coding: utf-8 -*-
{
    'name': 'Diesel Price Register',
    'version': '17.0.1.0.0',
    'summary': 'Monthly Daily Diesel Price Register with Total & Average',
    'category': 'Accounting',
    'author': 'Annapurna Travels',
    'license': 'LGPL-3',
    'depends': ['mail'],
    'data': [
        'security/ir.model.access.csv',
        'views/diesel_price_views.xml',
        'views/diesel_price_menu.xml',
        'report/diesel_price_report.xml',
        'report/diesel_price_report_template.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
}

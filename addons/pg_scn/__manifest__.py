# -*- coding: utf-8 -*-
{
    'name': 'P&G Service Completion Note (SCN)',
    'version': '1.0.0',
    'category': 'Invoicing',
    'summary': 'Service Completion Note for Procter & Gamble - Mandideep Site',
    'description': """
        P&G Service Completion Note (SCN)
        ==================================
        Manage and print Service Completion Notes (SCN) for P&G Mandideep Site.
        - Create SCN with PO details
        - Line items with GST calculation
        - Print-ready PDF report
        - Linked to Vendor/Seller
    """,
    'author': 'Annapurna Tour & Travels LLP',
    'license': 'LGPL-3',
    'depends': ['base', 'account', 'mail'],
    'data': [
        'security/ir.model.access.csv',
        'views/pg_scn_views.xml',
        'views/pg_scn_menu.xml',
        'report/pg_scn_report.xml',
        'report/pg_scn_report_template.xml',
    ],
    'installable': True,
    'auto_install': False,
    'application': True,
}

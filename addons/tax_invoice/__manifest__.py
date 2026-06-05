# -*- coding: utf-8 -*-
{
    'name': 'Tax Invoice',
    'version': '17.0.1.0.0',
    'summary': 'Annapurna Travels – Fully Editable Tax Invoice Module',
    'description': 'Create, manage and print GST Tax Invoices for services rendered.',
    'category': 'Accounting/Accounting',
    'author': 'Annapurna Travels',
    'license': 'LGPL-3',
    'depends': ['account', 'mail'],
    'data': [
        'security/ir.model.access.csv',
        'views/tax_invoice_views.xml',
        'views/tax_invoice_menu.xml',
        'report/tax_invoice_report.xml',
        'report/tax_invoice_report_template.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
}

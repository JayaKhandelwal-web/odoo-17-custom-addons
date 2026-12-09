{
    'name': 'Custom New Expenses',
    'version': '1.0.1',
    'category': 'Human Resources/Expenses',
    'summary': 'Custom New Expenses Form and Lists',
    'depends': ['hr', 'hr_expense', 'mail', 'cashfree_expense_payout'],
    'data': [
        'security/ir.model.access.csv',
        'security/custom_new_expense_security.xml',
        'views/custom_new_expense_views.xml',
        'views/payment_receipt_report.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'custom_new_expenses/static/src/css/custom_expense_mobile.css',
            'custom_new_expenses/static/src/components/custom_expense_dashboard.js',
            'custom_new_expenses/static/src/components/custom_expense_dashboard.xml',
        ],
    },
    'installable': True,
    'application': True,
    'license': 'LGPL-3',
}

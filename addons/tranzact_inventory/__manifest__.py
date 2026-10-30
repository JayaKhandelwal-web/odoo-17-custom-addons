{
    'name': 'TranZact Inventory',
    'version': '17.0.1.0.0',
    'category': 'Inventory',
    'summary': 'TranZact-style Inventory Module — Item Master, Stock Movement, Approvals, Barcode',
    'depends': ['base', 'web'],
    'data': [
        'security/ir.model.access.csv',
        'data/sequences.xml',
        'data/tax_options.xml',
        'views/actions.xml',
        'report/item_label.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'tranzact_inventory/static/src/css/tranzact_inventory.css',
            'tranzact_inventory/static/src/xml/inventory_templates.xml',
            'tranzact_inventory/static/src/js/inventory_app.js',
        ],
    },
    'installable': True,
    'application': True,
    'license': 'LGPL-3',
}

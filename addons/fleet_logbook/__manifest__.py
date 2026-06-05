{
    'name': 'Fleet Logbook',
    'version': '17.0.1.0.0',
    'category': 'Fleet',
    'summary': 'Daily logbook for Bus and Cab vehicles with PDF reports',
    'depends': ['simply_fleet', 'mail'],
    'data': [
        'security/ir.model.access.csv',
        'views/logbook_entry_views.xml',
        'views/wizard_views.xml',
        'views/menu_views.xml',
        'report/logbook_report_action.xml',
        'report/logbook_report_template.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'fleet_logbook/static/src/css/logbook.css',
            'fleet_logbook/static/src/js/logbook_buttons.js',
        ],
    },
    'installable': True,
    'application': True,
    'license': 'LGPL-3',
}

{
    'name': 'Simply Fleet - Dashboard',
    'version': '17.0.2.0.0',
    'category': 'Fleet',
    'summary': 'SimplyFleet-style analytics Dashboard for Simply Fleet',
    'depends': ['base', 'web', 'simply_fleet'],
    'data': [
        'security/ir.model.access.csv',
        'data/release_notes.xml',
        'views/dashboard_views.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'simply_fleet_dashboard/static/src/css/dashboard.css',
            'simply_fleet_dashboard/static/src/xml/dashboard_template.xml',
            'simply_fleet_dashboard/static/src/xml/non_inspected_dialog.xml',
            'simply_fleet_dashboard/static/src/js/non_inspected_dialog.js',
            'simply_fleet_dashboard/static/src/js/dashboard_component.js',
            'simply_fleet_dashboard/static/src/xml/topbar.xml',
            'simply_fleet_dashboard/static/src/js/topbar.js',
            'simply_fleet_dashboard/static/src/css/topbar.css',
        ],
    },
    'installable': True,
    'application': False,
    'license': 'LGPL-3',
}
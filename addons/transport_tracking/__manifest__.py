{
    'name': 'Transport Tracking',
    'version': '1.0',
    'summary': 'Track vehicles, routes, and live trip status',
    'description': """
        Transport Tracking System
        =========================
        - Route Management
        - Live Trip Tracking
        - Stop/Checkpoint Monitoring
        - Integration with Simply Fleet
    """,
    'author': 'Annapurna Tour & Travels',
    'category': 'Services/Transport',
    'depends': ['base', 'simply_fleet', 'hr', 'mail'],
    'data': [
        'security/ir.model.access.csv',
        'data/ir_sequence_data.xml',
        'views/route_views.xml',
        'views/trip_views.xml',
        'views/dashboard_views.xml',
        'views/menu_views.xml',
        'report/trip_report.xml',
        'report/trip_report_templates.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'transport_tracking/static/lib/leaflet/leaflet.css',
            'transport_tracking/static/lib/leaflet/leaflet.js',
            'transport_tracking/static/src/js/map_widget.js',
            'transport_tracking/static/src/xml/map_widget.xml',
            'transport_tracking/static/src/css/tracking_dashboard.css',
            'transport_tracking/static/src/js/tracking_dashboard.js',
            'transport_tracking/static/src/xml/tracking_dashboard.xml',
        ],
    },
    'installable': True,
    'application': True,
    'auto_install': False,
    'license': 'LGPL-3',
}

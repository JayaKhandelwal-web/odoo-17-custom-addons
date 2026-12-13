{
    'name': 'Cofe CCTV',
    'version': '17.0.1.0.0',
    'category': 'Security',
    'summary': 'Standalone CCTV module: live view of JFTECH / Cofe / XMEye cameras via the JFTECH Open Platform cloud',
    'description': """
        Standalone CCTV module (no dependency on any other custom app).
        - Central list of all CCTV cameras
        - JFTECH Open Platform cloud API (signed requests, device tokens)
        - Live view (HLS) for one camera, and a Live Wall for all cameras
    """,
    'author': 'Annapurna Travels',
    'depends': ['base', 'web', 'mail'],
    'data': [
        'security/jftech_security.xml',
        'security/ir.model.access.csv',
        'data/jftech_cron.xml',
        'views/jftech_camera_views.xml',
        'views/jftech_site_views.xml',
        'views/jftech_settings_views.xml',
        'views/menu_views.xml',
        'views/jftech_users_views.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'jftech_cctv/static/src/css/jftech_cctv.css',
            'jftech_cctv/static/src/js/live_view.js',
            'jftech_cctv/static/src/xml/live_view.xml',
            'jftech_cctv/static/src/js/connect_camera.js',
            'jftech_cctv/static/src/xml/connect_camera.xml',
        ],
    },
    'installable': True,
    'application': True,
    'license': 'LGPL-3',
}

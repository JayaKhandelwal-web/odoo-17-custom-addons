{
    'name': 'Column Layout Fix',
    'version': '17.0.1.0',
    'category': 'Hidden',
    'summary': 'Fixes column layout errors in the website editor',
    'depends': ['web_editor', 'website'],
    'assets': {
        'web.assets_backend': [
            'column_fix/static/src/js/column_fix.js',
        ],
        'web.assets_frontend': [
            'column_fix/static/src/js/column_fix.js',
        ],
    },
    'installable': True,
    'application': False,
}

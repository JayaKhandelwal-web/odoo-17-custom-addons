{
    'name': 'Night Shift Period',
    'version': '17.0.1.0.0',
    'category': 'Human Resources',
    'summary': 'Adds Night option to Working Schedule Day Period with AM/PM time display',
    'depends': ['resource'],
    'data': [
        'views/resource_calendar_views.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'hr_night_shift/static/src/xml/float_time_ampm.xml',
            'hr_night_shift/static/src/js/float_time_ampm.js',
        ],
    },
    'installable': True,
    'auto_install': False,
    'license': 'LGPL-3',
}

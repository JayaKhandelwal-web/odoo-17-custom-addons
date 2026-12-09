{
    'name': 'Kredily Hiring OS',
    'version': '17.0.1.0.0',
    'category': 'Human Resources/Recruitment',
    'summary': 'Requisitions, hiring pipeline, interviews, scorecards and offer approvals',
    'description': 'Hiring workflow built on hr_recruitment: requisitions, pipeline stages, '
                   'interview scheduling, scorecards and a manager-approved offer flow.',
    'author': 'Annapurna Travels',
    'depends': ['hr_recruitment'],
    'data': [
        'security/ir.model.access.csv',
        'data/hiring_stages.xml',
        'views/hiring_views.xml',
        'views/menu.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'kredily_hiring/static/src/js/hiring_hub.js',
            'kredily_hiring/static/src/xml/hiring_hub.xml',
            'kredily_hiring/static/src/css/hiring_hub.css',
        ],
    },
    'installable': True,
    'application': True,
    'license': 'LGPL-3',
}

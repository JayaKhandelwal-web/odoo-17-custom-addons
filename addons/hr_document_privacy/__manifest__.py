# -*- coding: utf-8 -*-
{
    'name': 'Employee Documents Privacy',
    'version': '17.0.1.0.0',
    'category': 'Human Resources',
    'summary': 'Employees see only their own documents; a dedicated group sees all. '
               'Uploaded files are always linked to their document.',
    'depends': ['hr', 'oh_employee_documents_expiry'],
    'data': [
        'security/security.xml',
    ],
    'installable': True,
    'application': False,
    'license': 'LGPL-3',
}

import xmlrpc.client

url = 'http://localhost:8069'
db = 'odoo17'
uid = 2
password = 'admin'
try:
    models = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/object')
    themes = models.execute_kw(db, uid, password, 'ir.module.module', 'search_read', 
        [[['state', '=', 'installed']]], {'fields': ['name']})
    print('Installed modules:', [m['name'] for m in themes])
except Exception as e:
    print('Error:', e)

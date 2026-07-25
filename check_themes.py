import xmlrpc.client

url = 'http://localhost:8069'
db = 'odoo'
uid = 2
password = 'admin'
models = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/object')

themes = models.execute_kw(db, uid, password, 'ir.module.module', 'search_read', 
    [[['name', 'in', ['muk_web_theme', 'ss_enterprise_theme']], ['state', '=', 'installed']]], 
    {'fields': ['name']})
print('Installed themes:', themes)

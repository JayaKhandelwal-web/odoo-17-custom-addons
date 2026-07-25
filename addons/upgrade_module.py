import xmlrpc.client

url = 'http://localhost:8069'
db = 'odoo17'
user = 'tanishka78625@gmail.com'
password = 'odoo17'

common = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/common')
uid = common.authenticate(db, user, password, {})
print('uid:', uid)

if not uid:
    print('Auth failed, trying odoo/odoo...')
    password = 'odoo'
    uid = common.authenticate(db, user, password, {})
    print('uid:', uid)

if uid:
    models = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/object')
    mod_ids = models.execute_kw(db, uid, password, 'ir.module.module', 'search', [[['name', '=', 'simply_fleet']]])
    print('module ids:', mod_ids)
    if mod_ids:
        result = models.execute_kw(db, uid, password, 'ir.module.module', 'button_immediate_upgrade', [mod_ids])
        print('upgrade triggered:', result)
    else:
        print('Module not found!')
else:
    print('Authentication failed!')

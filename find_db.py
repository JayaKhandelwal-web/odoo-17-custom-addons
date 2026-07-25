import xmlrpc.client

url = 'http://localhost:8069'
password = 'admin'

for db in ['odoo', 'odoo17']:
    print(f'\n=== Checking database: {db} ===')
    common = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/common')
    try:
        uid = common.authenticate(db, 'admin', password, {})
        if not uid:
            uid = common.authenticate(db, 'admin', 'admin', {})
        print(f'uid: {uid}')
        if uid:
            models = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/object')
            mods = models.execute_kw(db, uid, password, 'ir.module.module', 'search_read',
                [[['name', '=', 'simply_fleet']]], {'fields': ['name', 'state']})
            print(f'simply_fleet module: {mods}')
            
            views = models.execute_kw(db, uid, password, 'ir.ui.view', 'search_read',
                [[['name', '=', 'simply.fleet.inspection.task.form']]], {'fields': ['id', 'name', 'arch_db']})
            print(f'Form views found: {len(views)}')
            if views:
                print('Arch snippet:', views[0]['arch_db'][:300])
    except Exception as e:
        print(f'Error: {e}')

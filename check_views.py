import xmlrpc.client

url = 'http://localhost:8069'
db = 'odoo'
uid = 2
password = 'admin'

models = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/object')

# Check module state
mods = models.execute_kw(db, uid, password, 'ir.module.module', 'search_read',
    [[['name', '=', 'simply_fleet']]], {'fields': ['name', 'state', 'installed_version']})
print('Module state:', mods)

# Search for any form view on the inspection task model
all_views = models.execute_kw(db, uid, password, 'ir.ui.view', 'search_read',
    [[['model', 'like', 'inspection.task']]], {'fields': ['name', 'model', 'type', 'arch_db']})
print(f'\nFound {len(all_views)} views for inspection.task:')
for v in all_views:
    print(f"  id={v['id']} name={v['name']} type={v['type']}")
    if v['type'] == 'form':
        print('  arch snippet:', v['arch_db'][:200])

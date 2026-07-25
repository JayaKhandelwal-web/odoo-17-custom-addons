import xmlrpc.client

url = 'http://localhost:8069'
db = 'odoo'
uid = 2
password = 'admin'

models = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/object')

# Check if the model exists
try:
    model_info = models.execute_kw(db, uid, password, 'ir.model', 'search_read',
        [[['model', '=', 'simply.fleet.inspection.task']]], {'fields': ['name', 'model']})
    print('Model exists:', model_info)
except Exception as e:
    print('Model check error:', e)

# Check all views with simply_fleet in name
views = models.execute_kw(db, uid, password, 'ir.ui.view', 'search_read',
    [[['name', 'like', 'simply.fleet.inspection.task']]], {'fields': ['name', 'model', 'type', 'arch_db', 'id']})
print(f'\nViews with simply.fleet.inspection.task in name ({len(views)}):')
for v in views:
    print(f"  id={v['id']} name={v['name']} type={v['type']}")
    if v['type'] == 'form':
        print('  arch (first 400):', v['arch_db'][:400])

# Check installed apps
installed = models.execute_kw(db, uid, password, 'ir.module.module', 'search_read',
    [[['state', '=', 'installed'], ['name', 'like', 'fleet']]], {'fields': ['name', 'state']})
print('\nInstalled fleet modules:', [m['name'] for m in installed])

# Check if client action registered
client_actions = models.execute_kw(db, uid, password, 'ir.actions.client', 'search_read',
    [[['tag', 'like', 'sf_inspection']]], {'fields': ['name', 'tag']})
print('Client actions:', client_actions)

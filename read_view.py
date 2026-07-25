import xmlrpc.client

url = 'http://localhost:8069'
db = 'odoo'
uid = 2
password = 'admin'

models = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/object')

# Find the inspection task form view
view_ids = models.execute_kw(db, uid, password, 'ir.ui.view', 'search',
    [[['name', '=', 'simply.fleet.inspection.task.form']]])
print('view ids:', view_ids)

if not view_ids:
    # Try by model
    view_ids = models.execute_kw(db, uid, password, 'ir.ui.view', 'search',
        [[['model', '=', 'simply.fleet.inspection.task'], ['type', '=', 'form']]])
    print('view ids (by model):', view_ids)

if view_ids:
    views = models.execute_kw(db, uid, password, 'ir.ui.view', 'read',
        [view_ids], {'fields': ['name', 'arch_db', 'model']})
    for v in views:
        print(f"View: {v['name']} | Model: {v['model']}")
        print('Current arch snippet:', v['arch_db'][:300])
        print('---')

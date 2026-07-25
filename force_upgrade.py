import xmlrpc.client

url = 'http://localhost:8069'
db = 'odoo'
uid = 2
password = 'admin'

models = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/object')

# Force mark module as 'to upgrade' then trigger install
# First check current state
mods = models.execute_kw(db, uid, password, 'ir.module.module', 'search_read',
    [[['name', '=', 'simply_fleet']]], {'fields': ['id', 'name', 'state']})
print('Module:', mods)

if mods:
    mod_id = mods[0]['id']
    
    # Force write state to 'to upgrade'
    models.execute_kw(db, uid, password, 'ir.module.module', 'write',
        [[mod_id], {'state': 'to upgrade'}])
    print('Marked as to upgrade')
    
    # Now call button_immediate_upgrade
    try:
        result = models.execute_kw(db, uid, password, 'ir.module.module', 'button_immediate_upgrade', [[mod_id]])
        print('Upgrade result:', result)
    except Exception as e:
        print('Upgrade error:', e)
        # Try install instead
        try:
            models.execute_kw(db, uid, password, 'ir.module.module', 'write',
                [[mod_id], {'state': 'to install'}])
            result = models.execute_kw(db, uid, password, 'ir.module.module', 'button_immediate_install', [[mod_id]])
            print('Install result:', result)
        except Exception as e2:
            print('Install error:', e2)

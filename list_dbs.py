import xmlrpc.client

url = 'http://localhost:8069'
db = 'odoo'
uid = 2
password = 'admin'

models = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/object')

# Check ALL databases available
common = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/common')
dbs = common.version()
print('Server version:', dbs)

# List databases
import urllib.request
import json
req = urllib.request.Request(f'{url}/web/database/list',
    data=json.dumps({'jsonrpc':'2.0','method':'call','params':{}}).encode(),
    headers={'Content-Type':'application/json'})
resp = json.loads(urllib.request.urlopen(req).read())
print('Available databases:', resp.get('result', resp))

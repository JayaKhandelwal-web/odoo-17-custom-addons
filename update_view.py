import xmlrpc.client

url = 'http://localhost:8069'
db = 'odoo'
uid = 2
password = 'admin'

models = xmlrpc.client.ServerProxy(f'{url}/xmlrpc/2/object')

NEW_ARCH = '''<form string="Inspection Task" class="o_sf_task_form">
  <sheet>
    <div class="oe_title">
      <label for="name" string="Inspection Task"/>
      <h1>
        <field name="name" placeholder="Inspection Task Name"/>
      </h1>
    </div>
    <div class="o_sf_task_section_label">
      <span>Actions that the driver/inspector can perform on this task.</span>
    </div>
    <div class="o_sf_task_panel">
      <div class="o_sf_task_panel_header">
        <field name="has_pass_fail" nolabel="1"/>
        <strong class="o_sf_task_panel_title">Pass/Fail</strong>
      </div>
      <p class="o_sf_task_panel_desc">Lets the driver/inspector mark this task as Pass or Fail. If the task is marked as a Fail, then the driver/inspector will have to enter the reason for failure.</p>
      <div class="o_sf_select_wrap">
        <field name="pass_fail_mandatory" nolabel="1"/>
      </div>
    </div>
    <div class="o_sf_task_panel">
      <div class="o_sf_task_panel_header">
        <field name="has_info" nolabel="1"/>
        <strong class="o_sf_task_panel_title">Info</strong>
      </div>
      <p class="o_sf_task_panel_desc o_sf_task_panel_desc_nomargin">Lets the driver/inspector enter a value for this task. Eg, for the task Tire Pressure you may want the PSI value recorded.</p>
    </div>
    <div class="o_sf_task_panel">
      <div class="o_sf_task_panel_header">
        <field name="has_photo" nolabel="1"/>
        <strong class="o_sf_task_panel_title">Photo</strong>
      </div>
      <p class="o_sf_task_panel_desc">Lets the driver/inspector click an image while inspecting this task. This option only allows clicking of an image from the phone\'s camera app. It does not allow uploading older images from the phone.</p>
      <div class="o_sf_select_wrap">
        <field name="photo_mandatory" nolabel="1"/>
      </div>
    </div>
    <div class="o_sf_task_instructions">
      <label for="instructions" string="Instructions to the Driver/Inspector" class="o_sf_task_instructions_label o_form_label"/>
      <field name="instructions" nolabel="1" placeholder="Instructions that the driver/inspector needs to carry out while inspecting this task"/>
    </div>
  </sheet>
</form>'''

# Find the inspection task form view
view_ids = models.execute_kw(db, uid, password, 'ir.ui.view', 'search',
    [[['model', '=', 'simply.fleet.inspection.task'], ['type', '=', 'form']]])
print('view ids found:', view_ids)

if view_ids:
    result = models.execute_kw(db, uid, password, 'ir.ui.view', 'write',
        [view_ids, {'arch_db': NEW_ARCH}])
    print('write result:', result)
    print('SUCCESS: View updated in database!')
else:
    # Create it
    print('View not found - creating...')
    new_id = models.execute_kw(db, uid, password, 'ir.ui.view', 'create', [{
        'name': 'simply.fleet.inspection.task.form',
        'model': 'simply.fleet.inspection.task',
        'type': 'form',
        'arch_db': NEW_ARCH,
    }])
    print('Created view id:', new_id)

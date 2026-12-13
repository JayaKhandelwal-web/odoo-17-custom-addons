{
    'name': 'Simply Fleet',
    'version': '17.0.1.0.142',
    'category': 'Fleet',
    'summary': 'Vehicle Fleet Management System with Advanced Document Tracking',
    'sequence': 1,
    'description': """
        Simply Fleet Management System for managing your vehicle fleet.
        
        Features:
        - Vehicle Management
        - Advanced Vehicle Documents Management
            * Multiple Document Types Support
            * Document Expiry Tracking
            * Automated Reminders
            * Document Status Monitoring
        - Fuel Log Management
        - Smart Document Alerts
        - Document Analytics
        - Driver Management & Tracking
        - Vehicle Inspection Management
        - Work Order Management
            * Inspection-based Work Orders
            * Parts Management Integration
            * Maintenance Task Tracking
            * Cost Management
        - Mobile Responsive Design
            * Mobile-optimized Kanban views
            * Desktop-optimized Tree views
            * Device-specific view switching
    """,
    'author': 'Your Company',
    'website': 'https://www.yourcompany.com',
    'depends': [
        'base',
        'mail',
        'web',
        'hr',  # Added HR dependency for driver management
        'stock',  # Added for parts management in work orders
        'uom',  # Added for unit of measure support in parts
        'auth_signup',  # For res.users.action_reset_password() on the Users page
    ],
    'data': [
        # Security - Note the order
        'security/simply_fleet_security.xml',
        'security/ir.model.access.csv',

        # Data
        'data/simply_fleet_sequence.xml',
        'data/mail_template_data.xml',
        'data/document_cron.xml',
        'data/renewal_notification_cron.xml',
        'data/battery_sequence.xml',
        'data/work_order_sequence.xml',  # New sequence for work orders
        'data/transaction_type_data.xml',
        'views/vehicle_helper_views.xml',
        'views/vehicle_service_views.xml',
        'views/simply_fleet_inspection_task_views.xml',
        'views/simply_fleet_inspection_kanban_views.xml',
        'views/simply_fleet_inspection_template_views.xml',
        'views/simply_fleet_inspection_schedule_views.xml',
        'views/sf_inspection_task_client_action.xml',

        # Main Views
        'views/simply_fleet_views.xml',
        'views/vehicle_mobile_views.xml',
        'views/fuel_log_mobile_views.xml',
        'views/fuel_log_action_views.xml',
        'views/vehicle_group_views.xml',
        'views/hr_views.xml',
        'views/fleet_manager_assignment_views.xml',
        'views/simply_fleet_document_mobile_views.xml',
        'views/battery_views.xml',
        'views/tyre_views.xml',
        'views/vehicle_image_views.xml',
        'views/simply_fleet_camera_views.xml',
        'views/vehicle_asset_views.xml',
        'views/odometer_photo_viewer_views.xml',
        'views/task_photo_wizard_views.xml',
        'views/simply_fleet_inspection_views.xml',
        'views/mileage_views.xml',
        'views/trip_views.xml',
        'views/timesheet_views.xml',
        'views/expense_views.xml',
        'views/maintenance_reminder_views.xml',
        'views/simply_fleet_menus.xml',
        'views/simply_fleet_work_order_views.xml',
        'views/simply_fleet_work_order_menus.xml',
        'views/simply_fleet_issue_views.xml',
        'views/barcode_wizard_views.xml',
        'views/simply_fleet_parts_menus.xml',
        'views/simply_fleet_usage_menus.xml',
        'views/simply_fleet_vehicles_client_action.xml',
        'views/simply_fleet_equipment_client_action.xml',
        'views/simply_fleet_users_client_action.xml',
        'views/simply_fleet_operator_settings_client_action.xml',
        'views/simply_fleet_import_client_action.xml',
        'views/simply_fleet_groups_client_action.xml',
        'views/simply_fleet_notification_settings_client_action.xml',
        'views/simply_fleet_organization_settings_client_action.xml',
        'views/simply_fleet_integrations_client_action.xml',
        'views/simply_fleet_reporting_client_action.xml',
        'views/simply_fleet_work_order_settings_client_action.xml',
        'views/simply_fleet_billing_client_action.xml',
        'report/sf_vehicle_list_report.xml',
        'data/vehicle_type_seed.xml',
        'data/vehicle_model_seed.xml',
        'data/expense_task_seed.xml',
        'data/document_name_seed.xml',
        'data/document_agent_migrate.xml',
        'data/fuel_distance_backfill.xml',
    ],
    # Assets Configuration
    'assets': {
        'web.assets_backend': [
            '/simply_fleet/static/src/css/sf_force_light.css',
            '/simply_fleet/static/src/js/sf_force_light.js',
            '/simply_fleet/static/src/js/sf_busy_spinner.js',
            '/simply_fleet/static/src/css/mobile_styles.css',
            '/simply_fleet/static/src/css/vehicle_kanban.css',
            '/simply_fleet/static/src/css/inspection_kanban.css',
            '/simply_fleet/static/src/css/service_styles.css',
            '/simply_fleet/static/src/css/inspection_form_styles.css',
            '/simply_fleet/static/src/css/sf_inspection_shared.css',
            '/simply_fleet/static/src/css/sf_inspection_tasks.css',
            '/simply_fleet/static/src/css/sf_vehicle_form_original.css',
            '/simply_fleet/static/src/css/sf_vehicle_renewal_original.css',
            '/simply_fleet/static/src/css/sf_users_original.css',
            '/simply_fleet/static/src/css/sf_vehicles_list_original.css',
            '/simply_fleet/static/src/js/barcode_handler.js',
            '/simply_fleet/static/src/js/odometer_upload.js',
            '/simply_fleet/static/src/js/inspection_ui.js',
            '/simply_fleet/static/src/js/sf_inspection_tasks.js',
            '/simply_fleet/static/src/js/sf_inspection_forms.js',
            '/simply_fleet/static/src/js/sf_inspection_schedules.js',
            '/simply_fleet/static/src/js/sf_inspection_submissions.js',
            '/simply_fleet/static/src/js/sf_service_shell.js',
            '/simply_fleet/static/src/js/sf_service_form.js',
            '/simply_fleet/static/src/js/sf_fillup_shell.js',
            '/simply_fleet/static/src/js/sf_upload_queue.js',
            '/simply_fleet/static/src/js/sf_fillup_form.js',
            '/simply_fleet/static/src/js/sf_mileage_shell.js',
            '/simply_fleet/static/src/js/sf_mileage_form.js',
            '/simply_fleet/static/src/js/sf_import_wizard.js',
            '/simply_fleet/static/src/js/sf_trip_shell.js',
            '/simply_fleet/static/src/js/sf_trip_form.js',
            '/simply_fleet/static/src/js/sf_timesheet_shell.js',
            '/simply_fleet/static/src/js/sf_timesheet_form.js',
            '/simply_fleet/static/src/js/sf_expense_shell.js',
            '/simply_fleet/static/src/js/sf_expense_form.js',
            '/simply_fleet/static/src/js/sf_expense_tasks_shell.js',
            '/simply_fleet/static/src/js/sf_expense_task_form.js',
            '/simply_fleet/static/src/js/sf_maintenance_reminders_shell.js',
            '/simply_fleet/static/src/js/sf_maintenance_reminder_form.js',
            '/simply_fleet/static/src/js/sf_vehicle_renewals_shell.js',
            '/simply_fleet/static/src/js/sf_vehicle_renewal_form.js',
            '/simply_fleet/static/src/js/sf_user_renewals_shell.js',
            '/simply_fleet/static/src/js/sf_issue_shell.js',
            '/simply_fleet/static/src/js/sf_issue_form.js',
            '/simply_fleet/static/src/js/sf_work_order_form.js',
            '/simply_fleet/static/src/js/sf_work_order_shell.js',
            '/simply_fleet/static/src/js/sf_parts_shell.js',
            '/simply_fleet/static/src/js/sf_usage_shell.js',
            '/simply_fleet/static/src/js/sf_vehicle_details_modal.js',
            '/simply_fleet/static/src/js/sf_vehicle_import_dialog.js',
            '/simply_fleet/static/src/js/sf_vehicles_shell.js',
            '/simply_fleet/static/src/js/sf_vehicle_form.js',
            '/simply_fleet/static/src/js/sf_equipment_shell.js',
            '/simply_fleet/static/src/js/sf_equipment_form.js',
            '/simply_fleet/static/src/js/sf_users_shell.js',
            '/simply_fleet/static/src/js/sf_user_form.js',
            '/simply_fleet/static/src/js/sf_operator_settings_form.js',
            '/simply_fleet/static/src/js/sf_import_form.js',
            '/simply_fleet/static/src/js/sf_groups_shell.js',
            '/simply_fleet/static/src/js/sf_notification_settings_form.js',
            '/simply_fleet/static/src/js/sf_organization_settings_form.js',
            '/simply_fleet/static/src/js/sf_integrations_form.js',
            '/simply_fleet/static/src/js/sf_reporting_form.js',
            '/simply_fleet/static/src/js/sf_work_order_settings_form.js',
            '/simply_fleet/static/src/js/sf_billing_form.js',
        ],
    },
    'demo': [],
    'installable': True,
    'application': True,
    'auto_install': False,
    'license': 'LGPL-3',
    'post_init_hook': 'post_init_hook',
    
    # Additional metadata
    'images': ['static/description/banner.png'],
    'external_dependencies': {
        'python': [],
        'bin': [],
    },
    
       # Module configuration
    'init_xml': [],
    'update_xml': [],
    'css': [],
    'js': [],
    'qweb': [],
}

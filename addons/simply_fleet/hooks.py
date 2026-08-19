# hooks.py
from odoo import api, SUPERUSER_ID
import logging

_logger = logging.getLogger(__name__)

def post_init_hook(env_or_cr, registry=None):
    """Post init hook that works with both (cr, registry) and (env) signatures"""
    if registry is None:
        env = env_or_cr
        cr = env.cr
    else:
        cr = env_or_cr
        env = api.Environment(cr, SUPERUSER_ID, {})
    
    try:
        # Create default transaction types
        if 'simply.fleet.transaction.type' in env:
            default_transaction_types = [
                {'name': 'Cash', 'active': True},
                {'name': 'Debit card', 'active': True},
                {'name': 'Credit card', 'active': True},
                {'name': 'Check', 'active': True},
                {'name': 'Fuel card', 'active': True},
            ]

            TransactionType = env['simply.fleet.transaction.type']
            for type_data in default_transaction_types:
                if not TransactionType.search([('name', '=', type_data['name'])]):
                    TransactionType.create(type_data)

        # Create default equipment types
        if 'simply.fleet.equipment.type' in env:
            default_equipment_types = [
                'Lawn mower', 'Generator', 'Barcode scanner', 'Pallet jack',
                'Hand truck', 'Air compressor', 'Pressure washer',
                'Portable pump', 'Leaf blower', 'Chainsaw',
            ]

            EquipmentType = env['simply.fleet.equipment.type']
            for name in default_equipment_types:
                if not EquipmentType.search([('name', '=', name)]):
                    EquipmentType.create({'name': name})

        # NOTE: Clearing group restrictions on base fields via ir.model.fields.write()
        # is not allowed in Odoo 17. Override the field in Python model instead.
        _logger.info("Simply Fleet: Skipping group restriction change on hr.employee.last_attendance_id (not supported in Odoo 17)")
        
        cr.commit()
    except Exception as e:
        cr.rollback()
        raise e

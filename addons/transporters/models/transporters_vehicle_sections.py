from odoo import models, fields


class TransportersVehicleGroup(models.Model):
    """Vehicle Type Groups: groups of similar vehicle types (e.g. minibus, coaches)."""
    _name = 'transporters.vehicle.group'
    _description = 'Vehicle Type Group'
    _order = 'sequence, id'

    name = fields.Char(string='Group Name', required=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)


class TransportersVehicleStay(models.Model):
    """Vehicle Stay Rules: rules for how long a vehicle stays on a job."""
    _name = 'transporters.vehicle.stay'
    _description = 'Vehicle Stay'
    _order = 'id'

    name = fields.Char(string='Vehicle Stay Name', required=True)
    active = fields.Boolean(default=True)


class TransportersCargoGroup(models.Model):
    """Passengers/Luggage: top-level cargo categories (Passengers, Luggage, Pallets)."""
    _name = 'transporters.cargo.group'
    _description = 'Cargo Group'
    _order = 'sequence, id'

    name = fields.Char(string='Cargo Group', required=True)
    sequence = fields.Integer(default=10)
    min_count = fields.Integer(string='Min count', default=0)
    max_count = fields.Integer(string='Max count', default=0)
    public = fields.Boolean(string='Show on public quote form', default=True)
    active = fields.Boolean(default=True)


class TransportersCargoManifest(models.Model):
    """Cargo Manifests: default manifest used with a vehicle type."""
    _name = 'transporters.cargo.manifest'
    _description = 'Cargo Manifest'
    _order = 'id'

    name = fields.Char(string='Cargo Manifest', required=True)
    active = fields.Boolean(default=True)


class TransportersBaseLocation(models.Model):
    """Base Locations: company depot used as the start of dead-leg distance."""
    _name = 'transporters.base.location'
    _description = 'Base Location'
    _order = 'id'

    name = fields.Char(string='Base name', required=True)
    address = fields.Char(string='Address')
    latitude = fields.Float(string='Latitude', digits=(10, 6))
    longitude = fields.Float(string='Longitude', digits=(10, 6))
    active = fields.Boolean(default=True)

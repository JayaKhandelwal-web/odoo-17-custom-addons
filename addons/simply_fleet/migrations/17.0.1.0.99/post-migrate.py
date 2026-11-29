import logging

_logger = logging.getLogger(__name__)


def migrate(cr, version):
    """Show the photos of existing fill-ups in their Attachments field.

    Files were stored on the fill-up (res_model/res_id) but never added to the
    Attachments field, so the screens listed none: all imported/older entries, and
    every entry saved by a normal user through the background uploader. Idempotent,
    adds links only; no file is changed or removed."""
    cr.execute("""
        INSERT INTO fleet_fuel_log_attachment_rel (fuel_log_id, attachment_id)
        SELECT a.res_id, a.id
          FROM ir_attachment a
          JOIN simply_fleet_fuel_log f ON f.id = a.res_id
         WHERE a.res_model = 'simply.fleet.fuel.log'
           AND a.res_field IS NULL
           AND NOT EXISTS (SELECT 1 FROM fleet_fuel_log_attachment_rel r
                            WHERE r.fuel_log_id = a.res_id AND r.attachment_id = a.id)
    """)
    _logger.info("simply_fleet: linked %s existing fill-up photos to their entries", cr.rowcount)

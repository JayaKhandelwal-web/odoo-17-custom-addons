def migrate(cr, version):
    """Only kilometres is supported now; reset stored mile / nautical mile settings."""
    cr.execute(
        """
        UPDATE transporters_settings
           SET unit_of_distance = 'km'
         WHERE unit_of_distance IN ('mile', 'nmi')
        """
    )

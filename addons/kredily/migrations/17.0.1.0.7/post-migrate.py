def migrate(cr, version):
    """kredily_pf_applicable / kredily_esi_applicable were added with default=False,
    so every existing employee row reads as 'PF/ESI not applicable' even though no
    one has ever used the individual-override modal. Backfill them to the sane
    default (applicable) now that the payroll calculation engine actually reads
    these flags, so this only changes behaviour for employees an admin explicitly
    overrides going forward."""
    cr.execute("""
        UPDATE hr_employee
        SET kredily_pf_applicable = TRUE,
            kredily_esi_applicable = TRUE
        WHERE kredily_pf_applicable IS NOT TRUE
           OR kredily_esi_applicable IS NOT TRUE
    """)

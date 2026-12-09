"""Single source of truth for the company salary breakup.

Every payroll screen (Run Payroll / Pay Register, People & Salaries -> Salary
View, PF & ESI overview, Directory salary, letters) must call
``standard_breakup`` instead of re-implementing percentages, so the maths
below is applied identically everywhere.

All inputs/outputs are MONTHLY amounts, unrounded - callers round for display.

    Basic             = 45% of CTC
    HRA               = 0
    PF Employer       = 12% of PF wage, where PF wage is Basic, capped at
                        Rs. 25,000 when the PF ceiling applies
                        (company "Apply statutory minimum ceiling" setting, or
                        the employee's own Statutory Minimum flag)
    PF Employee       = same as PF Employer
    ESI Employer      = 3.25% of Gross Salary (employer share, part of CTC)
    ESI Employee      = 0.75% of Gross Salary
    Special Allowance = CTC - (Basic + PF Employer + ESI Employer)
    Gross Salary      = Basic + Special Allowance   (what the payslip lists as Earnings)
    Net Salary        = Gross - (PF Employee + ESI Employee)

ESI is charged on Gross Salary, and Special Allowance depends on the ESI
Employer share, so the two are solved together (iterated) - this matches the
payslips the original Kredily produces (CTC 14,900 -> Basic 7,450, Special
6,115, PF 894, ESI 102, Net 12,569).

``pf_applicable`` / ``esi_applicable`` switch the respective contribution off
(company PF/ESI settings, individual PF/ESI override flags, ESI wage limit) -
the contribution is then 0 and the other formulas follow from that.
"""

import calendar
from datetime import date, timedelta

BASIC_PCT = 0.45
PF_PCT = 0.12
PF_ADMIN_PCT = 0.005  # EPF administration charges (A/c 02), on PF wage
EDLI_PCT = 0.005  # EDLI contribution (A/c 21), on PF wage capped at the ceiling
ESI_EMPLOYER_PCT = 0.0325
ESI_EMPLOYEE_PCT = 0.0075
ESI_WAGE_LIMIT = 21000  # monthly CTC above which ESI does not apply
PF_WAGE_CEILING = 25000.0  # company PF wage ceiling (Rs. 25,000 per real Kredily settings)


def esi_wage_eligible(monthly_ctc):
    return bool(monthly_ctc) and monthly_ctc <= ESI_WAGE_LIMIT


def pf_ceiling_applies(settings, employee=None):
    """Whether PF must be computed on at most PF_WAGE_CEILING of Basic.

    settings: dict from kredily.payroll.settings.get_settings(). An employee's
    own Statutory Minimum flag forces the ceiling on, but only when individual
    PF/ESI overrides are allowed company-wide.
    """
    if (employee is not None and settings.get('allow_individual_pf_esi_override', True)
            and getattr(employee, 'kredily_statutory_minimum', False)):
        return True
    return bool(settings.get('pf_ceiling', True))


def breakup_kwargs(settings, employee=None, da=0.0, esi_overtime=0.0):
    """Keyword arguments for standard_breakup() taken from the company payroll
    settings (kredily.payroll.settings.get_settings()). DA and overtime only
    count when the matching company option is switched on."""
    basic_pct = settings.get('basic_pct') or None
    if employee is not None and getattr(employee, 'id', False):
        # Each salary structure can carry its own Basic % of CTC.
        contract = employee.env['hr.contract'].search(
            [('employee_id', '=', employee.id), ('state', 'not in', ['cancel'])],
            order='date_start desc', limit=1)
        if contract and contract.kredily_struct_id.kredily_basic_pct:
            basic_pct = contract.kredily_struct_id.kredily_basic_pct
    return {
        'pf_ceiling': pf_ceiling_applies(settings, employee),
        'pf_formula': settings.get('employee_contribution') or 'basic_12',
        'pf_in_ctc': bool(settings.get('pf_in_ctc', True)),
        'esi_in_ctc': bool(settings.get('esi_in_ctc', True)),
        'edli_admin_in_ctc': bool(settings.get('pf_edli_in_ctc', False)),
        'esi_new_wage_definition': bool(settings.get('esi_wage_based', False)),
        'basic_pct': basic_pct,
        'da': da if settings.get('enable_da') else 0.0,
        'esi_overtime': esi_overtime if settings.get('wage_esi_overtime') else 0.0,
    }


def standard_breakup(ctc, pf_applicable=True, esi_applicable=True, pf_ceiling=False,
                     pf_formula='basic_12', pf_in_ctc=True, esi_in_ctc=True,
                     edli_admin_in_ctc=False, esi_new_wage_definition=False,
                     da=0.0, esi_overtime=0.0, comp_in_ctc=0.0, esi_exempt=0.0, basic_pct=None):
    """Monthly salary breakup. Every keyword has a default that reproduces the
    original formula, so callers only pass what the company settings change."""
    ctc = float(ctc or 0.0)
    basic = ctc * ((basic_pct / 100.0) if basic_pct else BASIC_PCT)
    hra = 0.0
    da = max(float(da or 0.0), 0.0)

    # ESI is charged on Gross Salary (Basic + DA + components + Special
    # Allowance). Overtime only joins the ESI wage when the company opts in
    # (wage_esi_overtime); it is paid on top of CTC, so its ESI is never
    # carved out of the Special Allowance. esi_exempt is the part of CTC paid
    # as components flagged "ESI Applicable = No" (they never join the ESI wage).
    # Special Allowance is what is left of CTC after the employer PF / ESI that
    # are part of CTC, and both depend on it, so iterate to convergence.
    comp_in_ctc = max(float(comp_in_ctc or 0.0), 0.0)
    esi_exempt = max(float(esi_exempt or 0.0), 0.0)
    ot = max(float(esi_overtime or 0.0), 0.0)

    special_allowance = ctc - basic - da - comp_in_ctc
    pf_wage = pf_employer = edli_admin = 0.0
    esi_employer_base = esi_employee_base = 0.0
    for _ in range(100):
        gross_now = basic + da + comp_in_ctc + special_allowance
        esi_wage = max(gross_now - esi_exempt, 0.0)
        if esi_new_wage_definition:
            esi_wage = max(esi_wage, gross_now * 0.5)  # wages are at least 50% of remuneration
        esi_employer_base = esi_wage * ESI_EMPLOYER_PCT if esi_applicable else 0.0
        esi_employee_base = esi_wage * ESI_EMPLOYEE_PCT if esi_applicable else 0.0
        esi_carved = esi_employer_base if esi_in_ctc else 0.0

        pf_wage = pf_employer = edli_admin = 0.0
        if pf_applicable:
            # "Basic + Special Allowance" is circular too (Special Allowance is
            # what is left after PF).
            if pf_formula == 'basic_da_12':
                pf_wage = basic + da
            elif pf_formula == 'basic_sa_12':
                pf_wage = basic + special_allowance
            else:
                pf_wage = basic
            if pf_ceiling:
                pf_wage = min(pf_wage, PF_WAGE_CEILING)
            pf_employer = pf_wage * PF_PCT
            edli_admin = min(pf_wage, PF_WAGE_CEILING) * EDLI_PCT + pf_wage * PF_ADMIN_PCT
        new_special = (ctc - basic - da - comp_in_ctc - esi_carved
                       - (pf_employer if pf_in_ctc else 0.0)
                       - (edli_admin if edli_admin_in_ctc else 0.0))
        converged = abs(new_special - special_allowance) < 1e-9
        special_allowance = new_special
        if converged:
            break
    pf_employee = pf_employer
    esi_employer = esi_employer_base + (ot * ESI_EMPLOYER_PCT if esi_applicable else 0.0)
    esi_employee = esi_employee_base + (ot * ESI_EMPLOYEE_PCT if esi_applicable else 0.0)

    if special_allowance < 0 and comp_in_ctc > 0:
        # Components cannot exceed what is left of the CTC.
        comp_in_ctc = max(comp_in_ctc + special_allowance, 0.0)
        special_allowance = max(special_allowance, 0.0) if comp_in_ctc else special_allowance

    gross = basic + da + comp_in_ctc + special_allowance
    net = gross - (pf_employee + esi_employee)
    return {
        'ctc': ctc,
        'basic': basic,
        'hra': hra,
        'da': da,
        'pf_wage': pf_wage,
        'pf_employer': pf_employer,
        'pf_employee': pf_employee,
        'edli_admin': edli_admin,
        'esi_employer': esi_employer,
        'esi_employee': esi_employee,
        'special_allowance': special_allowance,
        'comp_in_ctc': comp_in_ctc,
        'gross': gross,
        'net': net,
    }


def effective_on(settings, key, period_start):
    """Whether the setting group dated by `key` (e.g. 'pf_effective_date')
    already applies to the payroll month of period_start. No date = always.
    Granularity is the month: a date inside a month covers that whole month."""
    raw = settings.get(key)
    if not raw or not period_start:
        return True
    if isinstance(raw, str):
        try:
            raw = date.fromisoformat(raw[:10])
        except ValueError:
            return True
    return (period_start.year, period_start.month) >= (raw.year, raw.month)


def pay_base_days(settings, period_start=None, holidays=0):
    """Day base that turns a monthly salary into a per-day rate (LOP deduction).

    Fixed Paydays wins; otherwise 30 days when weekly offs are paid. When
    they are not, the base is the pay cycle's days minus its Sundays; when
    holidays are not paid either, the cycle's (non-Sunday) holidays are taken
    off as well. Before the "Pay Days Calculation" effective date the plain
    30-day convention still applies."""
    if settings.get('fixed_paydays'):
        return max(int(settings.get('fixed_payday_val') or 30), 1)
    if period_start and not effective_on(settings, 'pay_days_effective_date', period_start):
        return 30
    weekly_offs = settings.get('include_weekly_offs', True)
    if period_start:
        start, end = cycle_dates(period_start, settings.get('pay_cycle_from') or 1)
        span = (end - start).days + 1
        sundays = sum(1 for i in range(span) if (start + timedelta(days=i)).weekday() == 6)
        days = 30 if weekly_offs else span - sundays
    else:
        days = 30 if weekly_offs else 26
    if not settings.get('include_holidays', True):
        days -= max(int(holidays or 0), 0)
    return max(days, 1)


def cycle_dates(period_start, cycle_from=1):
    """(start, end) of the cycle labelled with period_start's month.

    cycle_from = 1 is the calendar month; N > 1 runs from day N of the
    previous month to day N-1 of the labelled month (e.g. 26 -> 25)."""
    year, month = period_start.year, period_start.month
    last = calendar.monthrange(year, month)[1]
    n = int(cycle_from or 1)
    if n <= 1:
        return date(year, month, 1), date(year, month, last)
    py, pm = (year, month - 1) if month > 1 else (year - 1, 12)
    plast = calendar.monthrange(py, pm)[1]
    return date(py, pm, min(n, plast)), date(year, month, min(n - 1, last))


def compute_payable_days(settings, days_worked, holidays_count=0):
    """Payable days for a payroll cycle, from the company's "Pay Days
    Calculation" settings (kredily.payroll.settings).

    settings: dict as returned by kredily.payroll.settings.get_settings() -
        reads 'fixed_paydays', 'fixed_payday_val', 'include_weekly_offs',
        'include_holidays'.
    days_worked: days the employee actually attended in the cycle.
    holidays_count: declared holidays that fell within the cycle.

    Rules:
    1. Fixed Paydays ON overrides everything else - payable days is always
       fixed_payday_val (typically 30), regardless of attendance.
    2. Otherwise the cycle's day base is 30 with Include Weekly Offs ON, or
       26 with it OFF (26 = 30 - 4 week-offs).
    3. Include Holidays ON adds declared holidays to days worked as paid
       days (worked 24 + 2 holidays = 26 payable). OFF counts only days
       actually worked.
    Payable days never exceeds the cycle's day base.
    """
    if settings.get('fixed_paydays'):
        return int(settings.get('fixed_payday_val') or 30)

    base_days = 30 if settings.get('include_weekly_offs', True) else 26

    payable_days = float(days_worked or 0)
    if settings.get('include_holidays', True):
        payable_days += float(holidays_count or 0)

    return min(payable_days, base_days)


PAYSLIP_FORMATS = [str(i) for i in range(1, 16)] + ['Custom']
PAYSLIP_PALETTE = ['#2563eb', '#16a34a', '#dc2626', '#7c3aed', '#d97706', '#0891b2', '#db2777', '#4f46e5',
                   '#059669', '#ea580c', '#475569', '#0d9488', '#9333ea', '#b91c1c', '#1e293b']


def payslip_theme(fmt, custom_accent=None):
    """Look of payslip design `fmt` (1-15 or 'Custom'): accent colour, header
    layout (centre / left band / boxed), table style (tinted / solid) and
    font family. The same table drives the PDF and the on-screen preview."""
    fmt = str(fmt or '1')
    if fmt == 'Custom':
        return {'format': 'Custom', 'accent': custom_accent or '#1f2937', 'header': 'band',
                'table': 'solid', 'font': 'Helvetica', 'bold': 'Helvetica-Bold'}
    n = int(fmt) if fmt.isdigit() and 1 <= int(fmt) <= 15 else 1
    serif = n in (4, 8, 12)
    return {
        'format': str(n),
        'accent': PAYSLIP_PALETTE[n - 1],
        'header': ('center', 'band', 'boxed')[n % 3],
        'table': ('tinted', 'solid')[(n // 3) % 2],
        'font': 'Times-Roman' if serif else 'Helvetica',
        'bold': 'Times-Bold' if serif else 'Helvetica-Bold',
    }


_NEW_REGIME_SLABS = [(400000, 0.0), (800000, 0.05), (1200000, 0.10), (1600000, 0.15),
                     (2000000, 0.20), (2400000, 0.25), (float('inf'), 0.30)]
_OLD_REGIME_SLABS = [(250000, 0.0), (500000, 0.05), (1000000, 0.20), (float('inf'), 0.30)]


def compute_income_tax(taxable, regime='new'):
    """Annual income tax on `taxable` income: slabs, Section 87A rebate and 4% cess."""
    base = max(float(taxable or 0), 0.0)
    slabs = _OLD_REGIME_SLABS if regime == 'old' else _NEW_REGIME_SLABS
    tax, lower = 0.0, 0
    for upper, rate in slabs:
        if base > lower:
            tax += (min(base, upper) - lower) * rate
        lower = upper
    if regime == 'old':
        rebate = min(tax, 12500) if base <= 500000 else 0
    else:
        rebate = min(tax, 60000) if base <= 1200000 else 0
    after = tax - rebate
    cess = round(after * 0.04)
    return {'tax_on_income': round(tax), 'rebate': round(rebate), 'cess': cess,
            'total_tax': round(after) + cess}

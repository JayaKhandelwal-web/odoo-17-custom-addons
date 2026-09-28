"""Single source of truth for the company salary breakup.

Every payroll screen (Run Payroll / Pay Register, People & Salaries -> Salary
View, PF & ESI overview, Directory salary, letters) must call
``standard_breakup`` instead of re-implementing percentages, so the maths
below is applied identically everywhere.

All inputs/outputs are MONTHLY amounts, unrounded - callers round for display.

    Basic             = 45% of CTC
    HRA               = 0
    PF Employer       = 12% of Basic
    PF Employee       = 12% of Basic (same as PF Employer)
    ESI Employer      = 3.25% of CTC
    ESI Employee      = 0.75% of CTC
    Special Allowance = CTC - (Basic + PF Employer + ESI Employer)
    Gross Salary      = Basic + Special Allowance + ESI Employer + ESI Employee
    Net Salary        = Gross - (PF Employee + ESI Employee)

``pf_applicable`` / ``esi_applicable`` switch the respective contribution off
(company PF/ESI settings, individual PF/ESI override flags, ESI wage limit) -
the contribution is then 0 and the other formulas follow from that.
"""

BASIC_PCT = 0.45
PF_PCT = 0.12
ESI_EMPLOYER_PCT = 0.0325
ESI_EMPLOYEE_PCT = 0.0075
ESI_WAGE_LIMIT = 21000  # monthly CTC above which ESI does not apply


def esi_wage_eligible(monthly_ctc):
    return bool(monthly_ctc) and monthly_ctc <= ESI_WAGE_LIMIT


def standard_breakup(ctc, pf_applicable=True, esi_applicable=True):
    ctc = float(ctc or 0.0)
    basic = ctc * BASIC_PCT
    hra = 0.0
    pf_employer = basic * PF_PCT if pf_applicable else 0.0
    pf_employee = pf_employer
    esi_employer = ctc * ESI_EMPLOYER_PCT if esi_applicable else 0.0
    esi_employee = ctc * ESI_EMPLOYEE_PCT if esi_applicable else 0.0
    special_allowance = ctc - (basic + pf_employer + esi_employer)
    gross = basic + special_allowance + esi_employer + esi_employee
    net = gross - (pf_employee + esi_employee)
    return {
        'ctc': ctc,
        'basic': basic,
        'hra': hra,
        'pf_employer': pf_employer,
        'pf_employee': pf_employee,
        'esi_employer': esi_employer,
        'esi_employee': esi_employee,
        'special_allowance': special_allowance,
        'gross': gross,
        'net': net,
    }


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

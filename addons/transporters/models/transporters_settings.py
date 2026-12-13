from odoo import api, fields, models


class TransportersSettings(models.Model):
    """One settings record per company, backing the Transporters Settings pages."""
    _name = 'transporters.settings'
    _description = 'Transporters Settings'
    _rec_name = 'company_id'

    company_id = fields.Many2one('res.company', required=True, default=lambda self: self.env.company)

    # Company details
    trading_name = fields.Char(string='Trading name')
    language_code = fields.Char(string='Language', default='en_US')
    company_address = fields.Text(string='Postal address')
    company_telephone = fields.Char(string='Telephone')
    company_email = fields.Char(string='Email')
    company_website = fields.Char(string='Website')
    sender_name = fields.Char(string='Sender name')
    sender_address = fields.Char(string='Sender email address')

    # Units and measurements
    currency_code = fields.Char(string='Primary currency', default='INR')
    timezone = fields.Char(string='Timezone', default='Asia/Kolkata')
    unit_of_distance = fields.Selection([
        ('km', 'Kilometre'), ('mile', 'Mile'), ('nmi', 'Nautical mile'),
    ], string='Unit of distance', default='km')
    price_rounding = fields.Float(string='Price rounding', default=5.0)
    deposit_due_basis = fields.Selection([
        ('after_raised', 'Days after raised'), ('before_travel', 'Days before travel'),
    ], string='Deposit invoice due from', default='after_raised')
    deposit_due_days = fields.Integer(string='Deposit due days', default=0)
    other_due_basis = fields.Selection([
        ('after_raised', 'Days after raised'), ('before_travel', 'Days before travel'),
        ('after_travel', 'Days after travel'),
    ], string='Other invoice due from', default='after_raised')
    other_due_days = fields.Integer(string='Other invoice due days', default=14)
    deposit_percentage = fields.Float(string='Deposit percentage', default=25.0)
    deposit_fixed = fields.Float(string='Deposit fixed amount', default=0.0)
    deposit_cutoff_days = fields.Integer(string='Deposit cut off (days)', default=0)
    fixed_route_distance = fields.Float(string='Fixed route distance', default=5.0)
    calendar_uplift_max_range = fields.Float(string='Calendar uplift max range distance', default=0.0)
    regional_uplift_max_range = fields.Float(string='Regional uplift max range distance', default=0.0)

    # Driver general settings (Settings > Drivers > General)
    driver_default_action = fields.Selection([('email', 'Email'), ('sms', 'SMS')], string='Default action', default='email')
    driver_attach_job_sheet = fields.Boolean(string='Attach Job Sheet', default=False)
    driver_attach_daily_job_sheet = fields.Boolean(string='Attach daily job sheet(s)', default=False)
    driver_require_confirmation = fields.Boolean(string='Require confirmation', default=False)
    driver_app_gps = fields.Selection([('on', 'On'), ('off', 'Off')], string='Driver app GPS tracking', default='on')
    driver_default_quote_distance = fields.Float(string='Default distance for quote searches', default=50.0)
    driver_max_quote_distance = fields.Float(string='Max distance for quote searches', default=100.0)
    driver_default_quote_category_id = fields.Many2one(
        'transporters.driver.category', string='Default category for quote requests')
    driver_default_get_quote_origin_only = fields.Boolean(string='Default get quote from origin only', default=False)
    daily_jobsheet_footer = fields.Char(string='Daily Jobsheet Footer')
    daily_jobsheet_cutoff = fields.Char(string='Daily Jobsheet Cutoff Time', default='0:00')
    driver_show_photo_in_email = fields.Boolean(string='Show driver photo in customer email', default=False)
    driver_show_vehicle_photo_in_email = fields.Boolean(string='Show vehicle photo in customer email', default=False)
    driver_show_price_on_jobsheet = fields.Boolean(
        string='Show Customer Price and Balance Details On Daily Job Sheet', default=False)

    # Display options
    status_unopened = fields.Boolean(string='Unopened', default=True)
    status_quote = fields.Boolean(string='Quote', default=True)
    status_reserved = fields.Boolean(string='Reserved', default=True)
    status_confirmed = fields.Boolean(string='Confirmed', default=True)
    status_completed = fields.Boolean(string='Completed', default=True)
    status_cancelled = fields.Boolean(string='Cancelled', default=True)
    combine_prices = fields.Boolean(string='Combine prices', default=False)
    disable_order_pdf = fields.Boolean(string='Disable PDF attachments on order emails', default=False)
    disable_invoice_pdf = fields.Boolean(string='Disable PDF attachments on invoice emails', default=False)
    assign_supplier_action = fields.Selection([
        ('email', 'Email'), ('download', 'Download'), ('print', 'Print'), ('send_later', 'Email Later'),
    ], string='Assign supplier primary action', default='email')
    booking_details_box = fields.Selection([
        ('on', 'On'), ('off', 'Off'), ('internal', 'Internal'), ('internal_drivers', 'Internal + Drivers'),
    ], string='Booking details box', default='on')
    booking_details_description = fields.Text(string='Booking details box description')
    flight_details_mode = fields.Selection([
        ('off', 'Off'), ('optional', 'Optional'), ('always', 'Always'),
    ], string='Collect flight details', default='off')
    quote_form_oneway = fields.Boolean(string='One Way', default=True)
    quote_form_return = fields.Boolean(string='Return', default=True)
    quote_form_charter = fields.Boolean(string='Charter', default=True)
    quote_form_mode = fields.Selection([
        ('standard', 'Standard 2 Step Form'), ('multi_3step', '3 Step Multi Quote Form'),
    ], string='Quote Form Mode', default='standard')
    quote_form_multi_max = fields.Integer(string='Max Results', default=5)
    instant_price_to_invoice = fields.Boolean(string='Instant Prices invoice immediately', default=False)
    default_location_searchbox = fields.Char(string='Default location')
    public_colour_background = fields.Char(string='Background', default='#ffffff')
    public_colour_text = fields.Char(string='Text colour', default='#111827')
    public_colour_titles = fields.Char(string='Titles', default='#111827')
    public_colour_borders = fields.Char(string='Borders', default='#e5e7eb')
    public_colour_buttons = fields.Char(string='Buttons', default='#2563eb')
    public_custom_css = fields.Text(string='Custom CSS box')
    public_custom_css_pdf = fields.Text(string='Custom CSS box (PDF)')
    public_custom_js = fields.Text(string='Custom Javascript box')

    # Email senders: 'logged_in', 'company_default' or 'custom'
    safe_sending_domain = fields.Selection([
        ('off', 'Off'), ('default', 'Default'), ('all', 'All'),
    ], string='Safe sending domain', default='default')
    email_customer_mode = fields.Selection([
        ('logged_in', 'Logged in staff'), ('company_default', 'Company default'), ('custom', 'Custom'),
    ], string='Emails to customer', default='company_default')
    email_customer_name = fields.Char(string='Customer sender name')
    email_customer_address = fields.Char(string='Customer sender email')
    email_supplier_mode = fields.Selection([
        ('logged_in', 'Logged in staff'), ('company_default', 'Company default'), ('custom', 'Custom'),
    ], string='Emails to supplier', default='company_default')
    email_supplier_name = fields.Char(string='Supplier sender name')
    email_supplier_address = fields.Char(string='Supplier sender email')
    email_invoice_mode = fields.Selection([
        ('logged_in', 'Logged in staff'), ('company_default', 'Company default'), ('custom', 'Custom'),
    ], string='Emails for invoices/payments', default='company_default')
    email_invoice_name = fields.Char(string='Invoice sender name')
    email_invoice_address = fields.Char(string='Invoice sender email')
    email_other_mode = fields.Selection([
        ('logged_in', 'Logged in staff'), ('company_default', 'Company default'), ('custom', 'Custom'),
    ], string='Other', default='company_default')
    email_other_name = fields.Char(string='Other sender name')
    email_other_address = fields.Char(string='Other sender email')

    # Custom email provider
    smtp_enabled = fields.Boolean(string='Send this system\'s email through a custom provider', default=False)
    mail_provider = fields.Selection([
        ('smtp', 'SMTP'), ('sendgrid', 'SendGrid'), ('mailgun', 'Mailgun'), ('postmark', 'Postmark'),
    ], string='Provider', default='smtp')
    smtp_host = fields.Char(string='Host')
    smtp_port = fields.Integer(string='Port', default=587)
    smtp_encryption = fields.Selection([
        ('tls', 'TLS'), ('ssl', 'SSL'), ('none', 'None'),
    ], string='Encryption', default='tls')
    smtp_username = fields.Char(string='Username')
    smtp_password = fields.Char(string='Password')
    sendgrid_key = fields.Char(string='SendGrid API key')
    mailgun_domain = fields.Char(string='Domain')
    mailgun_region = fields.Selection([('us', 'US'), ('eu', 'EU')], string='Region', default='us')
    mailgun_key = fields.Char(string='Mailgun API key')
    postmark_token = fields.Char(string='Postmark server token')
    test_recipient = fields.Char(string='Send test to')

    # Quote confirmation and expiry
    quote_require_confirmation = fields.Boolean(string='Quotes need manual confirmation', default=False)
    customer_can_cancel_quote = fields.Boolean(string='Customers can cancel their quotes', default=False)
    quote_confirmation_message = fields.Text(string='Confirmation message')
    quote_expiry_mode = fields.Selection([
        ('off', 'Off'), ('days_after_priced', 'Days after priced'), ('days_before_travel', 'Days before travel'),
    ], string='Quote expiry', default='off')
    quote_expiry_days = fields.Float(string='Quote expiry days', default=0.0,
                                     help='Decimals are hours, eg. 0.12 days is 12 hours.')
    quote_expiry_message = fields.Text(string='Expiry message')

    _sql_constraints = [
        ('company_unique', 'unique(company_id)', 'Only one Transporters settings record per company.'),
    ]

    @api.model
    def get_dropdown_lists(self):
        """Option lists for the Settings dropdowns, taken from Odoo's own ISO/tz/currency data."""
        currencies = self.env['res.currency'].with_context(active_test=False).search([], order='name')
        tz_field = self.env['res.partner']._fields['tz']
        tz_choices = tz_field.selection
        if callable(tz_choices):
            tz_choices = tz_choices(self.env['res.partner'])
        return {
            'currencies': [[c.name, '%s - %s' % (c.name, c.full_name or c.name)] for c in currencies],
            'timezones': [[code, label] for code, label in tz_choices],
        }

    @api.model
    def get_current_id(self):
        """Return the settings record for the current company, creating it if needed."""
        company = self.env.company
        rec = self.search([('company_id', '=', company.id)], limit=1)
        if not rec:
            rec = self.create({'company_id': company.id})
        return rec.id


class TransportersCancelReason(models.Model):
    _name = 'transporters.cancel.reason'
    _description = 'Transporters Cancelled Reason'
    _order = 'sequence, id'

    name = fields.Char(string='Reason', required=True)
    sequence = fields.Integer(default=10)
    counts_as = fields.Selection([
        ('missing_info', 'Missing key information'),
        ('region', 'Vehicle not offered in that region'),
        ('spam_test', 'Spam or test'),
    ], string='Counts as')


class TransportersCompanyProfile(models.Model):
    _name = 'transporters.company.profile'
    _description = 'Transporters Company Profile'
    _order = 'id'

    name = fields.Char(string='Profile Name', required=True)
    email = fields.Char(string='Email')
    phone = fields.Char(string='Telephone')
    address = fields.Text(string='Address')
    website_domains = fields.Text(string='Website Domains')
    logo = fields.Binary(string='Profile Logo', attachment=True)
    sender_name = fields.Char(string='Email Sender Name')
    sender_address = fields.Char(string='Email Sender Address')
    custom_css = fields.Text(string='Custom CSS')
    colour = fields.Char(string='Colour', default='#f08a24')


class TransportersFollowupStage(models.Model):
    _name = 'transporters.followup.stage'
    _description = 'Transporters Followup Stage'
    _order = 'sequence, id'

    name = fields.Char(string='Stage name', required=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(string='Active (show in the Followups stage dropdown)', default=True)

    # Order status (leave all unticked for any status)
    status_unopened = fields.Boolean(string='Unopened')
    status_quote = fields.Boolean(string='Quote')
    status_priced = fields.Boolean(string='Priced')
    status_reserved = fields.Boolean(string='Reserved')
    status_confirmed = fields.Boolean(string='Confirmed')
    status_completed = fields.Boolean(string='Completed')

    # Lead stage: comma separated codes, E0..E8 (leave empty for any)
    lead_stages = fields.Char(string='Lead stage')

    # Tags
    tag_names = fields.Char(string='Tags')
    tag_mode = fields.Selection([('any', 'Any of these'), ('all', 'All of these')],
                                string='Tags match', default='any')

    price_filter = fields.Selection([('any', 'Any'), ('has', 'Has price (> 0)'), ('none', 'No price (0 / empty)')],
                                    string='Price', default='any')
    price_op = fields.Selection([('over', 'Over (>)'), ('under', 'Under (<)')], string='Price amount')
    price_value = fields.Float(string='Price amount value')

    balance_filter = fields.Selection([('any', 'Any'), ('has', 'Has balance (> 0)'), ('none', 'No balance')],
                                      string='Balance', default='any')

    driver_filter = fields.Selection([('any', 'Any'), ('yes', 'Yes — has allocation'), ('no', 'No driver')],
                                     string='Driver', default='any')
    driver_sent_filter = fields.Selection([('any', 'Any'), ('yes', 'Yes — sent'), ('no', 'Not sent')],
                                          string='Driver details sent', default='any')

    received_op = fields.Selection([
        ('at_least', 'At least (≥) … days ago'), ('within', 'Within … days'),
        ('between', 'Between … and … days ago'), ('this_week', 'This week (Mon–Sun)'),
        ('last_week', 'Last week (Mon–Sun)'), ('two_weeks', '2 weeks ago (Mon–Sun)'),
        ('this_month', 'This month'), ('last_month', 'Last month'),
    ], string='Received')
    received_value = fields.Integer(string='Received days')
    received_value_to = fields.Integer(string='Received days to')

    priced_op = fields.Selection([
        ('at_least', 'At least (≥) … days ago'), ('within', 'Within … days'),
        ('between', 'Between … and … days ago'), ('this_week', 'This week (Mon–Sun)'),
        ('last_week', 'Last week (Mon–Sun)'), ('two_weeks', '2 weeks ago (Mon–Sun)'),
        ('this_month', 'This month'), ('last_month', 'Last month'),
    ], string='Priced')
    priced_value = fields.Integer(string='Priced days')
    priced_value_to = fields.Integer(string='Priced days to')

    travel_op = fields.Selection([
        ('within', 'Travel within … days'), ('at_least', 'Travel in ≥ … days'),
        ('between', 'Travel between … and … days away'), ('this_week', 'Travelling this week (Mon–Sun)'),
        ('next_week', 'Travelling next week (Mon–Sun)'), ('this_month', 'Travelling this month'),
        ('next_month', 'Travelling next month'),
    ], string='Travel')
    travel_value = fields.Integer(string='Travel days')
    travel_value_to = fields.Integer(string='Travel days to')


class TransportersAbTest(models.Model):
    _name = 'transporters.ab.test'
    _description = 'Transporters A/B Test'
    _order = 'id'

    name = fields.Char(string='Test name', required=True)
    description = fields.Text(string='Description')
    active = fields.Boolean(default=True)
    code = fields.Char(string='Test code')
    tested = fields.Selection([
        ('copy', 'Page copy or design'), ('form', 'Quote form'), ('ad', 'Advert'),
        ('email', 'Customer email'), ('other', 'Other'),
    ], string='What is being tested', default='copy')
    status = fields.Selection([
        ('draft', 'Not started'), ('running', 'Running'), ('stopped', 'Stopped'),
    ], string='Status', default='draft')
    judge_on = fields.Selection([
        ('enquiry_to_booking', 'Enquiry to booking rate'),
        ('enquiries_per_visitor', 'Enquiries per 1,000 visitors'),
        ('form_completion', 'Form start to submit'),
        ('revenue_per_visitor', 'Revenue per visitor'),
        ('bookings', 'Bookings'),
        ('email_quote_views', 'Quote views from the email'),
    ], string='Judge it on', default='enquiry_to_booking')
    email_type = fields.Selection([
        ('unpriced_quote', 'Unpriced enquiry email'), ('priced_quote', 'Priced quote email'),
    ], string='Which email')
    change_type = fields.Selection([
        ('subject', 'Subject line'), ('template', 'Whole email (template)'),
    ], string='What the test changes (one thing only)')
    start_date = fields.Date(string='Start date')
    end_date = fields.Date(string='End date')
    websites = fields.Char(string='Websites')
    pages = fields.Text(string='Pages')
    except_pages = fields.Text(string='Except these pages')
    expectation = fields.Char(string='What you expect to happen')
    control_index = fields.Integer(string='Control arm', default=0)
    arms_json = fields.Text(string='Arms')

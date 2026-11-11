import hashlib
import hmac
from concurrent.futures import ThreadPoolExecutor
import json
import logging
import socket
import time
from datetime import timedelta
from urllib.parse import quote

from odoo import api, fields, models, _
from odoo.exceptions import UserError

_logger = logging.getLogger(__name__)

TOKEN_TTL = timedelta(hours=23)

# Video settings applied once to every camera when it first comes online (main stream only).
VIDEO_TARGET = {'GOP': 2, 'FPS': 15, 'Quality': 5, 'BitRate': 2048}

CONTROL_PORT = 34567   # Cofe / XMEye control port: open on every camera of this family
LIVE_LINK_TTL = 300    # seconds a signed live-view link stays valid


class JftechCamera(models.Model):
    _name = 'jftech.camera'
    _description = 'CCTV Camera (JFTECH cloud)'
    _inherit = ['mail.thread']
    _order = 'sequence, name'

    name = fields.Char(required=True, tracking=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)
    location = fields.Char(string='Location')
    site_id = fields.Many2one('jftech.site', string='Site', tracking=True, index=True,
                              help='The router / network this camera is on.')
    notes = fields.Text()
    serial_number = fields.Char(required=True, copy=False, tracking=True,
                                help='Device serial number as shown in the Cofe / XMEye app.')
    connection = fields.Selection([('local', 'Local network (direct)'), ('cloud', 'JFTECH cloud')],
                                  default='local', required=True, tracking=True,
                                  help='Local: Odoo reaches the camera by its IP address (same network or VPN). '
                                       'Cloud: through the JFTECH Open Platform account.')
    local_ip = fields.Char(string='Camera IP', tracking=True, help='The camera\'s address on its network, e.g. 192.168.88.253.')
    mac_address = fields.Char(string='MAC Address', copy=False)
    rtsp_port = fields.Integer(string='RTSP Port', default=554)
    device_username = fields.Char(string='Device Username', default='admin',
                                  groups='jftech_cctv.group_jftech_cctv_manager')
    device_password = fields.Char(string='Device Password',
                                  groups='jftech_cctv.group_jftech_cctv_manager')
    channel = fields.Integer(default=0, help='0 = first channel.')
    stream = fields.Selection([('0', 'High definition (main stream)'),
                               ('1', 'Standard definition (sub stream)')],
                              string='Recording stream', default='0', required=True)
    live_stream = fields.Selection([('0', 'Full HD (main stream)'),
                                    ('1', 'Standard definition (sub stream, lowest delay)')],
                                   string='Live view stream', default='0', required=True)
    protocol = fields.Selection([('flv', 'HTTP-FLV (lowest delay, ~1-2 s)'),
                                 ('flv-enhanced', 'HTTP-FLV enhanced (try if FLV shows no picture)'),
                                 ('hls-fmp4', 'HLS fMP4 (works with H.265 on Chrome/Safari with hardware decoding)'),
                                 ('hls-ts', 'HLS TS (H.264 cameras only)')],
                                default='flv', required=True)
    record_enabled = fields.Boolean(string='Record when online', default=True, tracking=True,
                                    help='The recorder saves this camera\'s footage whenever it is online.')
    recording_ids = fields.One2many('jftech.recording', 'camera_id')
    recording_count = fields.Integer(compute='_compute_recording_count')
    online_status = fields.Selection([('unknown', 'Unknown'), ('online', 'Online'), ('offline', 'Offline')],
                                     string='Cloud status', default='unknown', readonly=True, copy=False)
    last_online = fields.Datetime(readonly=True, copy=False)
    wan_ip = fields.Char(string='Public IP', readonly=True, copy=False)
    cloud_missing = fields.Boolean(string='Not in JFTECH account', readonly=True, copy=False, tracking=True,
                                   help='The camera is no longer in your JFTECH developer account (removed, or taken by another account).')
    video_settings_applied = fields.Boolean(readonly=True, copy=False, tracking=True,
                                            help='The standard video settings (2 s keyframes, 15 fps, quality 5) were applied.')
    encode_backup = fields.Text(groups='base.group_system', copy=False,
                                help='The camera\'s encoding settings before they were changed (JSON).')
    device_token = fields.Char(groups='base.group_system', copy=False)
    token_expiry = fields.Datetime(groups='base.group_system', copy=False)
    last_check = fields.Datetime(readonly=True)
    state = fields.Selection([('unknown', 'Not tested'), ('ok', 'Cloud OK'), ('error', 'Error')],
                             default='unknown', readonly=True, tracking=True)
    last_error = fields.Char(readonly=True)

    _sql_constraints = [('serial_unique', 'unique(serial_number)', 'This serial number already exists.')]

    def _compute_recording_count(self):
        data = self.env['jftech.recording']._read_group([('camera_id', 'in', self.ids)], ['camera_id'], ['__count'])
        counts = {cam.id: n for cam, n in data}
        for cam in self:
            cam.recording_count = counts.get(cam.id, 0)

    def action_view_recordings(self):
        self.ensure_one()
        return {'type': 'ir.actions.act_window', 'name': _('Recordings - %s') % self.name,
                'res_model': 'jftech.recording', 'view_mode': 'tree,form',
                'domain': [('camera_id', '=', self.id)], 'context': {'default_camera_id': self.id}}

    # -- API helpers ---------------------------------------------------------
    def _cache_write(self, vals):
        """Token caching is only an optimisation: if another process is updating the row, skip it."""
        try:
            with self.env.cr.savepoint():
                self.sudo().write(vals)
        except Exception as e:  # concurrent update (serialization failure)
            _logger.debug('JFTECH token cache write skipped: %s', e)

    def _get_token(self):
        self.ensure_one()
        cam = self.sudo()
        now = fields.Datetime.now()
        if cam.device_token and cam.token_expiry and cam.token_expiry > now:
            return cam.device_token
        tokens = self.env['jftech.api'].get_device_tokens([cam.serial_number])
        token = tokens.get(cam.serial_number)
        if not token:
            raise UserError(_('JFTECH returned no token for %s. Make sure the camera is added to your '
                              'developer account (console > Devices).') % cam.serial_number)
        cam._cache_write({'device_token': token, 'token_expiry': now + TOKEN_TTL})
        return token

    def _device_login(self):
        """Camera's own login, falling back to the shared default from Settings."""
        self.ensure_one()
        icp = self.env['ir.config_parameter'].sudo()
        user = self.sudo().device_username or icp.get_param('jftech_cctv.default_username') or 'admin'
        pwd = self.sudo().device_password or icp.get_param('jftech_cctv.default_password') or ''
        return user, pwd

    # -- Local (direct) connection -------------------------------------------------
    def _local_rtsp_url(self, stream=None):
        """RTSP address of the camera (Cofe / XMEye format). Contains the login: never send it to a browser."""
        self.ensure_one()
        cam = self.sudo()
        user, pwd = cam.device_username or 'admin', cam.device_password or ''   # the camera's own login only
        return 'rtsp://%s:%s/user=%s&password=%s&channel=%s&stream=%s.sdp?real_stream' % (
            cam.local_ip, cam.rtsp_port or 554, quote(user, safe=''), quote(pwd, safe=''),
            cam.channel + 1, stream if stream in ('0', '1') else cam.live_stream)

    def _local_is_up(self):
        self.ensure_one()
        try:
            with socket.create_connection((self.sudo().local_ip, CONTROL_PORT), timeout=2):
                return True
        except OSError:
            return False

    def _local_live_url(self, stream=None):
        """Signed, short-lived link to the live relay (the recorder container)."""
        self.ensure_one()
        icp = self.env['ir.config_parameter'].sudo()
        base = (icp.get_param('jftech_cctv.live_base_url') or 'http://localhost:8090').rstrip('/')
        secret = icp.get_param('jftech_cctv.recorder_token') or ''
        if not secret:
            raise UserError(_('The live relay is not configured (recorder token missing).'))
        stream = stream if stream in ('0', '1') else self.sudo().live_stream
        exp = int(time.time()) + LIVE_LINK_TTL
        sig = hmac.new(secret.encode(), ('%s:%s:%s' % (self.id, exp, stream)).encode(), hashlib.sha256).hexdigest()
        return '%s/live/%s.ts?exp=%s&s=%s&sig=%s' % (base, self.id, exp, stream, sig)

    def get_stream_url(self, protocol=None, stream=None):
        self.ensure_one()
        cam = self.sudo()
        protocol = protocol or cam.protocol
        api_ = self.env['jftech.api']
        for attempt in range(2):
            token = cam._get_token()
            try:
                user, pwd = cam._device_login()
                urls = api_.get_media_urls(token, user, pwd, protocol, cam.channel, int(stream or cam.stream))
                break
            except UserError:
                if attempt:
                    raise
                cam._cache_write({'device_token': False, 'token_expiry': False})  # retry with a fresh token
        if not urls:
            raise UserError(_('No stream URL returned for %s.') % cam.name)
        return urls[0]['url']

    # -- Actions -------------------------------------------------------------
    def action_test_connection(self):
        self.ensure_one()
        try:
            self.sudo().write({'device_token': False, 'token_expiry': False})
            self._get_token()
            vals = {'state': 'ok', 'last_error': False}
            msg, kind = _('Connected to the JFTECH cloud.'), 'success'
        except UserError as e:
            vals = {'state': 'error', 'last_error': str(e.args[0])[:250]}
            msg, kind = str(e.args[0]), 'danger'
        vals['last_check'] = fields.Datetime.now()
        self.sudo().write(vals)
        return {'type': 'ir.actions.client', 'tag': 'display_notification',
                'params': {'title': self.name, 'message': msg, 'type': kind, 'sticky': kind == 'danger'}}

    def action_live_view(self):
        self.ensure_one()
        return {'type': 'ir.actions.client', 'tag': 'jftech_cctv.live_view',
                'name': self.name, 'target': 'new',
                'params': {'camera_ids': [self.id]}}

    @api.model
    def action_live_wall(self):
        return {'type': 'ir.actions.client', 'tag': 'jftech_cctv.live_view',
                'name': _('Live Wall'), 'params': {'camera_ids': self.search([]).ids}}

    def action_unbind_cloud(self):
        """Remove the camera from the JFTECH developer account and archive it here."""
        self.ensure_one()
        sn = self.serial_number
        token = self.env['jftech.api'].get_device_tokens([sn]).get(sn)
        if not token:
            raise UserError(_('JFTECH returned no token for %s, so it cannot be unbound from here.') % sn)
        self.env['jftech.api']._call('/gwp/v3/rtc/device/unbind/%s' % token, {'sn': sn})
        self.sudo().write({'active': False, 'device_token': False, 'token_expiry': False})
        self.message_post(body=_('Camera was unbound from the JFTECH account and archived.'))
        return {'type': 'ir.actions.client', 'tag': 'display_notification',
                'params': {'title': self.name, 'message': _('Unbound from JFTECH and archived.'), 'type': 'success'}}

    # -- Online / offline tracking ------------------------------------------------
    @api.model
    def refresh_statuses(self):
        """Local cameras: try the camera directly. Cloud cameras: ask JFTECH (one request). Notify on changes."""
        self._refresh_local_statuses()
        cams = self.sudo().search([('cloud_missing', '=', False), ('connection', '=', 'cloud')])
        tokens, by_serial = [], {}
        for cam in cams:
            try:
                tokens.append(cam._get_token())
                by_serial[cam.serial_number] = cam
            except UserError:
                continue
        if not tokens:
            return
        try:
            status = self.env['jftech.api'].device_statuses(tokens)
        except UserError as e:
            _logger.info('JFTECH status refresh skipped: %s', e.args[0])
            return
        now = fields.Datetime.now()
        for sn, cam in by_serial.items():
            info = status.get(sn)
            if info is None:
                continue
            new = 'online' if info['online'] else 'offline'
            vals = {'online_status': new, 'wan_ip': info['ip'] or cam.wan_ip}
            if new == 'online':
                vals['last_online'] = now
            came_online = new == 'online' and cam.online_status != 'online'
            went_offline = new == 'offline' and cam.online_status == 'online'
            cam.write(vals)
            if came_online:
                cam.message_post(body=_('Camera is online (public IP %s).') % (info['ip'] or '?'))
                cam._notify_managers(_('%s is online') % cam.name, 'success')
            elif went_offline:
                cam.message_post(body=_('Camera went offline.'))
                cam._notify_managers(_('%s went offline') % cam.name, 'warning')

    @staticmethod
    def _probe_local(ip, was_online):
        """True if the camera answers. A camera that was online gets 2 more tries before it counts as offline."""
        for attempt in range(3 if was_online else 1):
            try:
                with socket.create_connection((ip, CONTROL_PORT), timeout=2):
                    return True
            except OSError:
                if attempt < 2 and was_online:
                    time.sleep(2)
        return False

    @api.model
    def _refresh_local_statuses(self):
        now = fields.Datetime.now()
        cams = self.sudo().search([('connection', '=', 'local'), ('local_ip', '!=', False)])
        jobs = [(c.local_ip, c.online_status == 'online') for c in cams]
        with ThreadPoolExecutor(max_workers=32) as pool:
            results = list(pool.map(lambda j: self._probe_local(*j), jobs))
        for cam, up in zip(cams, results):
            new = 'online' if up else 'offline'
            vals = {'last_check': now}
            if new == 'online':
                vals['last_online'] = now
            came_online = new == 'online' and cam.online_status != 'online'
            went_offline = new == 'offline' and cam.online_status == 'online'
            if new != cam.online_status:
                vals['online_status'] = new
            cam.write(vals)
            if came_online:
                cam.message_post(body=_('Camera is online (%s).') % cam.local_ip)
                cam._notify_managers(_('%s is online') % cam.name, 'success')
            elif went_offline:
                cam.message_post(body=_('Camera went offline.'))
                cam._notify_managers(_('%s went offline') % cam.name, 'warning')

    def action_check_local(self):
        """Check the camera right now and read its real serial number and model from it."""
        self.ensure_one()
        up = self._local_is_up()
        self.sudo().write({'online_status': 'online' if up else 'offline', 'last_check': fields.Datetime.now(),
                           **({'last_online': fields.Datetime.now()} if up else {})})
        msg = _('Camera answered at %s.') % self.local_ip if up else _('No answer from %s.') % self.local_ip
        return {'type': 'ir.actions.client', 'tag': 'display_notification',
                'params': {'title': self.name, 'message': msg, 'type': 'success' if up else 'danger'}}

    def _notify_managers(self, message, kind='info'):
        group = self.env.ref('jftech_cctv.group_jftech_cctv_manager')
        for user in group.users:
            self.env['bus.bus']._sendone(user.partner_id, 'simple_notification',
                                         {'title': 'CCTV', 'message': message, 'type': kind, 'sticky': False})

    # -- Standard video settings -------------------------------------------------
    def apply_video_settings(self):
        """Back up the camera's encoding settings, then apply VIDEO_TARGET to its main stream."""
        self.ensure_one()
        api_ = self.env['jftech.api']
        cam = self.sudo()
        token = cam._get_token()
        enc = api_._call('/gwp/v3/rtc/device/getconfig/%s' % token, {'Name': 'Simplify.Encode'})['Simplify.Encode']
        if not cam.encode_backup:
            cam.encode_backup = json.dumps(enc)
        new = json.loads(json.dumps(enc))
        new[0]['MainFormat']['Video'].update(VIDEO_TARGET)
        api_._call('/gwp/v3/rtc/device/setconfig/%s' % token, {'Name': 'Simplify.Encode', 'Simplify.Encode': new})
        after = api_._call('/gwp/v3/rtc/device/getconfig/%s' % token,
                           {'Name': 'Simplify.Encode'})['Simplify.Encode'][0]['MainFormat']['Video']
        cam.video_settings_applied = True
        self.message_post(body=_('Video settings applied: %(res)s, %(fps)s fps, keyframe every %(gop)s s, quality %(q)s, '
                                 '%(br)s kbps.', res=after.get('Resolution'), fps=after.get('FPS'),
                                 gop=after.get('GOP'), q=after.get('Quality'), br=after.get('BitRate')))
        return True

    def action_apply_video_settings(self):
        self.ensure_one()
        try:
            self.apply_video_settings()
            msg, kind = _('Video settings applied.'), 'success'
        except UserError as e:
            msg, kind = str(e.args[0]), 'danger'
        return {'type': 'ir.actions.client', 'tag': 'display_notification',
                'params': {'title': self.name, 'message': msg, 'type': kind, 'sticky': kind == 'danger'}}

    @api.model
    def cron_apply_video_settings(self):
        """Set up any camera that has not been configured yet, as soon as it is online."""
        for cam in self.sudo().search([('video_settings_applied', '=', False), ('connection', '=', 'cloud')]):
            try:
                cam.apply_video_settings()
                self.env.cr.commit()
            except UserError as e:
                _logger.info('JFTECH video settings for %s skipped: %s', cam.serial_number, e.args[0])
                self.env.cr.rollback()
            except Exception:
                _logger.exception('JFTECH video settings failed for %s', cam.serial_number)
                self.env.cr.rollback()

    # -- Auto sync from the JFTECH cloud ---------------------------------------
    @api.model
    def sync_from_cloud(self):
        """Mirror the JFTECH account: add new cameras, bring back returning ones, archive removed ones."""
        devices = self.env['jftech.api'].list_devices()
        listed = {d['sn'] for d in devices if d.get('sn')}
        Cam = self.sudo().with_context(active_test=False)
        by_serial = {c.serial_number: c for c in Cam.search([])}
        created = self.browse()
        for dev in devices:
            sn = dev.get('sn')
            if not sn:
                continue
            cam = by_serial.get(sn)
            if cam is None:
                created |= self.sudo().create({
                    'name': _('Camera %s') % sn[-6:].upper(),
                    'serial_number': sn,
                    'device_username': False,  # use the shared default login from Settings
                    'protocol': 'flv',
                    'stream': '0',
                })
            elif not cam.active:
                cam.active = True   # it is back in the JFTECH account
                cam.message_post(body=_('Camera is back in the JFTECH account, so it was restored.'))
        # A camera that vanished from the JFTECH account is only flagged (never archived or deleted).
        # Never act on an empty list: that is more likely a failed response than "everything was removed".
        if listed:
            flagged = self.sudo().search([('serial_number', 'not in', list(listed)), ('cloud_missing', '=', False)])
            for cam in flagged:
                cam.message_post(body=_('This camera is no longer in your JFTECH account. It stays in Odoo, '
                                        'but live view and recording will not work until it is registered again.'))
            flagged.write({'cloud_missing': True})
            back = self.sudo().search([('serial_number', 'in', list(listed)), ('cloud_missing', '=', True)])
            for cam in back:
                cam.message_post(body=_('The camera is back in your JFTECH account.'))
            back.write({'cloud_missing': False})
            if flagged:
                _logger.info('JFTECH sync: %s camera(s) no longer in the account: %s',
                             len(flagged), flagged.mapped('serial_number'))
        if created:
            _logger.info('JFTECH sync: added %s new camera(s): %s', len(created), created.mapped('serial_number'))
        return created

    @api.model
    def action_sync_cloud(self):
        try:
            created = self.sync_from_cloud()
            msg, kind = (_('%s new camera(s) added.') % len(created) if created else _('Camera list is in sync with JFTECH.')), 'success'
        except UserError as e:
            msg, kind = str(e.args[0]), 'danger'
        return {'type': 'ir.actions.client', 'tag': 'display_notification',
                'params': {'title': _('JFTECH sync'), 'message': msg, 'type': kind,
                           'sticky': kind == 'danger', 'next': {'type': 'ir.actions.client', 'tag': 'reload'}}}

    @api.model
    def cron_sync_cloud(self):
        try:
            self.sync_from_cloud()
        except UserError as e:
            _logger.warning('JFTECH scheduled sync skipped: %s', e.args[0])

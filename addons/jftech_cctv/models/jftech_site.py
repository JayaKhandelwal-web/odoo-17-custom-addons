import ipaddress
import logging
from concurrent.futures import ThreadPoolExecutor

from odoo import api, fields, models, _
from odoo.exceptions import ValidationError

from . import xm_client

_logger = logging.getLogger(__name__)


class JftechSite(models.Model):
    _name = 'jftech.site'
    _description = 'CCTV site (one router / camera network)'
    _inherit = ['mail.thread']
    _order = 'name'

    name = fields.Char(required=True, tracking=True, help='e.g. Depot A')
    active = fields.Boolean(default=True)
    network = fields.Char(string='Camera network', required=True, tracking=True, default='192.168.88.0/24',
                          help='The address range the cameras of this site live in, e.g. 192.168.88.0/24. '
                               'Each site needs its own range.')
    auto_discover = fields.Boolean(string='Add new cameras automatically', default=True, tracking=True,
                                   help='Every few minutes Odoo looks for new cameras in the range above and adds them.')
    default_username = fields.Char(string='Camera login', default='admin', groups='jftech_cctv.group_jftech_cctv_manager')
    default_password = fields.Char(string='Camera password', groups='jftech_cctv.group_jftech_cctv_manager',
                                   help='Tried when a new camera does not accept an empty password. Leave empty if your '
                                        'cameras have no password.')
    camera_ids = fields.One2many('jftech.camera', 'site_id')
    camera_count = fields.Integer(compute='_compute_camera_count')
    last_scan = fields.Datetime(readonly=True)
    last_scan_note = fields.Text(readonly=True)
    notes = fields.Text()

    @api.depends('camera_ids')
    def _compute_camera_count(self):
        for site in self:
            site.camera_count = len(site.camera_ids)

    @api.constrains('network', 'active')
    def _check_network(self):
        for site in self:
            try:
                net = ipaddress.ip_network((site.network or '').strip(), strict=False)
            except ValueError:
                raise ValidationError(_('"%s" is not a valid network. Use a form like 192.168.88.0/24.') % site.network)
            if net.version != 4 or net.prefixlen < 22:
                raise ValidationError(_('Use an IPv4 range of at most 1022 addresses (/22 or smaller).'))
            if site.active:
                for other in self.search([('id', '!=', site.id)]):
                    if ipaddress.ip_network(other.network.strip(), strict=False).overlaps(net):
                        raise ValidationError(_('The range %(net)s overlaps the site "%(site)s". Every site needs its own range.',
                                                net=site.network, site=other.name))

    # -- Discovery ----------------------------------------------------------------
    def _alive_hosts(self):
        net = ipaddress.ip_network(self.network.strip(), strict=False)
        hosts = [str(h) for h in net.hosts()]
        with ThreadPoolExecutor(max_workers=64) as pool:
            return [ip for ip, up in zip(hosts, pool.map(xm_client.port_open, hosts)) if up]

    def _read_camera(self, ip):
        """Read a camera's identity, trying an empty password first, then the site's password."""
        site = self.sudo()
        user = site.default_username or 'admin'
        tried = ['']
        if site.default_password:
            tried.append(site.default_password)
        last = None
        for pwd in tried:
            try:
                return xm_client.read_info(ip, user, pwd), user, pwd
            except PermissionError as e:
                last = e
        raise last or OSError('no answer')

    def discover(self):
        """Look for cameras in this site's range. Returns a short summary text."""
        self.ensure_one()
        Camera = self.env['jftech.camera'].sudo().with_context(active_test=False)
        known_ips = set(Camera.search([('local_ip', '!=', False)]).mapped('local_ip'))
        added, moved, problems = [], [], []
        alive = self._alive_hosts()
        for ip in alive:
            if ip in known_ips:
                continue
            try:
                info, user, pwd = self._read_camera(ip)
            except PermissionError:
                problems.append(_('%s answers like a camera but refused the login (password set?).') % ip)
                continue
            except (OSError, ValueError):
                continue   # not a camera that speaks this protocol
            cam = Camera.search([('serial_number', '=', info['serial'])], limit=1)
            vals = {'local_ip': ip, 'mac_address': info['mac'] or False, 'site_id': self.id, 'connection': 'local'}
            if pwd or user != 'admin':
                vals.update(device_username=user, device_password=pwd)
            if cam:
                was_archived = not cam.active
                if cam.local_ip != ip or was_archived or cam.site_id != self:
                    cam.write(dict(vals, active=True, online_status='online', last_online=fields.Datetime.now()))
                    cam.message_post(body=_('Camera found again at %(ip)s (site %(site)s).', ip=ip, site=self.name))
                    moved.append('%s -> %s' % (cam.name, ip))
            else:
                cam = Camera.create(dict(vals, name='Camera %s' % info['serial'][-6:].upper(),
                                         serial_number=info['serial'], live_stream='1', record_enabled=True,
                                         online_status='online', last_online=fields.Datetime.now()))
                cam.message_post(body=_('Camera added automatically at %(ip)s (%(model)s).', ip=ip, model=info['model']))
                cam._notify_managers(_('New camera added: %s') % cam.name, 'success')
                added.append(cam.name)
            known_ips.add(ip)
        parts = [_('%s device(s) answered on the camera port.') % len(alive)]
        if added:
            parts.append(_('Added: %s.') % ', '.join(added))
        if moved:
            parts.append(_('Updated: %s.') % ', '.join(moved))
        parts += problems
        self.sudo().write({'last_scan': fields.Datetime.now(), 'last_scan_note': ' '.join(parts)})
        return ' '.join(parts)

    def action_scan_now(self):
        self.ensure_one()
        note = self.discover()
        return {'type': 'ir.actions.client', 'tag': 'display_notification',
                'params': {'title': self.name, 'message': note, 'type': 'info', 'sticky': False}}

    @api.model
    def cron_discover(self):
        for site in self.sudo().search([('auto_discover', '=', True)]):
            try:
                site.discover()
                self.env.cr.commit()
            except Exception:
                self.env.cr.rollback()
                _logger.exception('Camera discovery failed for site %s', site.name)

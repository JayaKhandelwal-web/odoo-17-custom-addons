import hashlib
import hmac
import logging
import os
import time
from datetime import timedelta
from urllib.parse import quote

import requests

from odoo import api, fields, models, _
from odoo.tools import config

_logger = logging.getLogger(__name__)

DEFAULT_RETENTION_DAYS = 30
DEFAULT_MAX_STORAGE_GB = 40
FILE_LINK_TTL = 4 * 3600      # a playback link works for four hours


def recordings_root():
    return os.path.realpath(os.path.join(config['data_dir'], 'recordings'))


class JftechRecording(models.Model):
    _name = 'jftech.recording'
    _description = 'CCTV recording (video file)'
    _order = 'date_start desc, id desc'

    camera_id = fields.Many2one('jftech.camera', required=True, ondelete='cascade', index=True)
    state = fields.Selection([('recording', 'Recording'), ('done', 'Saved')], default='done', required=True,
                             index=True, help='A trip is "Recording" until the camera has been offline long enough to end it.')
    name = fields.Char(compute='_compute_name', store=True)
    filename = fields.Char(required=True, index=True, help='Path relative to the recordings folder.')
    date_start = fields.Datetime(required=True, index=True)
    duration = fields.Integer(string='Duration (s)')
    date_end = fields.Datetime(compute='_compute_date_end', store=True)
    size = fields.Integer(string='Size (bytes)')
    size_mb = fields.Float(string='Size (MB)', compute='_compute_size_mb', digits=(10, 1))
    video_html = fields.Html(compute='_compute_video_html', sanitize=False)

    _sql_constraints = [('filename_unique', 'unique(filename)', 'This recording is already registered.')]

    # -- Footage on a separate CCTV server --------------------------------------------------------------
    # When jftech_cctv.recordings_remote is on, the files live on the CCTV server's disk (next to the recorder).
    # Odoo then plays them through signed links to that server and asks it to delete old footage.
    @api.model
    def _remote(self):
        return (self.env['ir.config_parameter'].sudo().get_param('jftech_cctv.recordings_remote') or '').lower() in ('1', 'true', 'yes')

    @api.model
    def _file_sig(self, op, rel, exp):
        secret = self.env['ir.config_parameter'].sudo().get_param('jftech_cctv.recorder_token') or ''
        return hmac.new(secret.encode(), ('%s:%s:%s' % (op, rel, exp)).encode(), hashlib.sha256).hexdigest()

    def _file_url(self, op='file'):
        """Signed, time-limited link to this recording on the CCTV server."""
        self.ensure_one()
        base = (self.env['ir.config_parameter'].sudo().get_param('jftech_cctv.live_base_url') or 'http://localhost:8090').rstrip('/')
        exp = int(time.time()) + FILE_LINK_TTL
        return '%s/file/%s?e=%s&sig=%s' % (base, quote(self.filename, safe='/'), exp, self._file_sig(op, self.filename, exp))

    @api.depends('camera_id.name', 'date_start')
    def _compute_name(self):
        for rec in self:
            rec.name = '%s %s' % (rec.camera_id.name or '', fields.Datetime.to_string(rec.date_start) if rec.date_start else '')

    @api.depends('date_start', 'duration', 'state')
    def _compute_date_end(self):
        for rec in self:
            rec.date_end = (rec.date_start + timedelta(seconds=rec.duration or 0)
                            if rec.date_start and rec.state == 'done' else False)

    @api.depends('size')
    def _compute_size_mb(self):
        for rec in self:
            rec.size_mb = (rec.size or 0) / 1048576.0

    def _compute_video_html(self):
        for rec in self:
            if rec.state == 'recording':
                rec.video_html = ('<div class="alert alert-info">This trip is still being recorded. '
                                  'It becomes playable a few minutes after the camera stops.</div>')
            elif rec.id:
                src = rec._file_url() if rec._remote() else '/jftech_cctv/recording/%d' % rec.id
                rec.video_html = (
                    '<video controls preload="metadata" style="width:100%%;max-height:70vh;background:#000" '
                    'src="%s"></video>' % src)
            else:
                rec.video_html = False

    def _abs_path(self):
        self.ensure_one()
        root = recordings_root()
        path = os.path.realpath(os.path.join(root, self.filename))
        return path if path.startswith(root + os.sep) else None

    def unlink(self):
        remote = self._remote()
        for rec in self:
            if remote:
                # the file is on the CCTV server: ask it to delete (404 = already gone). A failure is logged and the
                # recorder's own safety-net cleanup removes the file later, so the disk cannot fill up.
                if rec.state == 'done' and rec.filename:
                    try:
                        r = requests.delete(rec._file_url('del'), timeout=15)
                        if r.status_code not in (200, 204, 404):
                            _logger.warning('CCTV server refused to delete %s: HTTP %s', rec.filename, r.status_code)
                    except requests.RequestException as e:
                        _logger.warning('Could not reach the CCTV server to delete %s: %s', rec.filename, e)
                continue
            path = rec._abs_path()
            if path and os.path.isfile(path):
                try:
                    os.remove(path)
                except OSError as e:
                    _logger.warning('Could not delete %s: %s', path, e)
        return super().unlink()

    @api.model
    def cron_cleanup(self):
        """Delete footage older than the retention period, then the oldest footage if over the storage cap."""
        icp = self.env['ir.config_parameter'].sudo()
        days = int(icp.get_param('jftech_cctv.retention_days') or DEFAULT_RETENTION_DAYS)
        cap = float(icp.get_param('jftech_cctv.max_storage_gb') or DEFAULT_MAX_STORAGE_GB) * 1073741824
        old = self.search([('state', '=', 'done'), ('date_start', '<', fields.Datetime.now() - timedelta(days=days))])
        _logger.info('CCTV cleanup: %s recording(s) older than %s days', len(old), days)
        old.unlink()
        total = sum(self.search([('state', '=', 'done')]).mapped('size'))
        if cap and total > cap:
            for rec in self.search([('state', '=', 'done')], order='date_start asc'):
                if total <= cap * 0.95:
                    break
                total -= rec.size or 0
                rec.unlink()
            _logger.warning('CCTV cleanup: storage cap exceeded, oldest footage removed')

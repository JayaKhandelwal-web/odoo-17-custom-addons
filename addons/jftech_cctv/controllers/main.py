import hmac
import os
from datetime import datetime

from odoo import http
from odoo.exceptions import AccessError, UserError
from odoo.http import request, Stream
from werkzeug.exceptions import NotFound

from ..models.jftech_recording import recordings_root


def friendly_error(msg):
    """Short, readable text for the common JFTECH errors shown on the live tiles."""
    msg = str(msg)
    if '4101' in msg:
        return 'DEVICE OFFLINE', True
    if 'Could not reach the JFTECH cloud' in msg:
        return 'CANNOT REACH JFTECH - CHECK THE INTERNET CONNECTION', False
    if '-99991' in msg or 'timeout' in msg.lower():
        return 'CAMERA NOT RESPONDING', False
    if '29010' in msg:
        return 'CAMERA NOT REGISTERED IN JFTECH', False
    return msg, False


class JftechCctvController(http.Controller):

    @http.route('/jftech_cctv/stream', type='json', auth='user')
    def stream(self, camera_id, protocol=None, quality=None):
        camera = request.env['jftech.camera'].browse(int(camera_id)).exists()
        if not camera:
            return {'error': 'Camera not found'}
        camera.check_access_rights('read')
        camera.check_access_rule('read')
        if camera.sudo().connection == 'local':
            if camera.sudo().online_status == 'offline':
                return {'error': 'DEVICE OFFLINE', 'offline': True}
            try:
                q = quality if quality in ('0', '1') else camera.sudo().live_stream
                return {'url': camera._local_live_url(q), 'protocol': 'mpegts', 'quality': q}
            except UserError as e:
                return {'error': str(e.args[0])}
        try:
            protocol = protocol or camera.sudo().protocol
            return {'url': camera.get_stream_url(protocol, camera.sudo().live_stream), 'protocol': protocol}
        except UserError as e:
            text, offline = friendly_error(e.args[0])
            return {'error': text, 'offline': offline}

    @http.route('/jftech_cctv/cameras', type='json', auth='user')
    def cameras(self, camera_ids=None):
        domain = [('id', 'in', camera_ids)] if camera_ids else []
        return [{'id': c.id, 'name': c.name, 'location': c.location or '', 'local': c.sudo().connection == 'local'}
                for c in request.env['jftech.camera'].search(domain)]

    # -- Recorder service API (token protected) -------------------------------
    def _recorder_ok(self, token):
        icp = request.env['ir.config_parameter'].sudo()
        expected = icp.get_param('jftech_cctv.recorder_token') or ''
        return bool(expected) and bool(token) and hmac.compare_digest(expected, str(token))

    @http.route('/jftech_cctv/rec/targets', type='json', auth='public', csrf=False)
    def rec_targets(self, token=None):
        if not self._recorder_ok(token):
            return {'error': 'forbidden'}
        cams = request.env['jftech.camera'].sudo().search([('record_enabled', '=', True), ('cloud_missing', '=', False)])
        return {'cameras': [{'id': c.id, 'name': c.name, 'serial': c.serial_number} for c in cams]}

    @http.route('/jftech_cctv/rec/local_source', type='json', auth='public', csrf=False)
    def rec_local_source(self, token=None, camera_id=None, stream=None):
        if not self._recorder_ok(token):
            return {'error': 'forbidden'}
        cam = request.env['jftech.camera'].sudo().browse(int(camera_id)).exists()
        if not cam or cam.connection != 'local' or not cam.local_ip:
            return {'error': 'not a local camera'}
        return {'rtsp': cam._local_rtsp_url(stream)}

    @http.route('/jftech_cctv/rec/stream', type='json', auth='public', csrf=False)
    def rec_stream(self, token=None, camera_id=None):
        if not self._recorder_ok(token):
            return {'error': 'forbidden'}
        cam = request.env['jftech.camera'].sudo().browse(int(camera_id)).exists()
        if not cam:
            return {'error': 'camera not found'}
        if cam.connection == 'local':
            if not cam.local_ip or not cam._local_is_up():
                return {'error': 'camera offline'}
            return {'url': cam._local_rtsp_url()}
        if cam.online_status == 'offline':
            return {'error': 'camera offline'}   # known from the status check: no need to ask JFTECH
        try:
            return {'url': cam.get_stream_url('hls-ts')}
        except UserError as e:
            return {'error': str(e.args[0])}

    @http.route('/jftech_cctv/rec/register', type='json', auth='public', csrf=False)
    def rec_register(self, token=None, camera_id=None, filename=None, start=None, duration=0, size=0):
        if not self._recorder_ok(token):
            return {'error': 'forbidden'}
        Rec = request.env['jftech.recording'].sudo()
        if not filename or '..' in filename or Rec.search_count([('filename', '=', filename)]):
            return {'ok': True, 'skipped': True}
        Rec.create({
            'camera_id': int(camera_id),
            'filename': filename,
            'date_start': datetime.strptime(start, '%Y-%m-%d %H:%M:%S'),
            'duration': int(duration or 0),
            'size': int(size or 0),
        })
        return {'ok': True}

    @http.route('/jftech_cctv/rec/start', type='json', auth='public', csrf=False)
    def rec_start(self, token=None, camera_id=None, filename=None, start=None):
        if not self._recorder_ok(token):
            return {'error': 'forbidden'}
        Rec = request.env['jftech.recording'].sudo()
        rec = Rec.search([('filename', '=', filename)], limit=1)
        if not rec:
            rec = Rec.create({'camera_id': int(camera_id), 'filename': filename, 'state': 'recording',
                              'date_start': datetime.strptime(start, '%Y-%m-%d %H:%M:%S')})
        return {'id': rec.id}

    @http.route('/jftech_cctv/rec/finish', type='json', auth='public', csrf=False)
    def rec_finish(self, token=None, record_id=None, filename=None, duration=0, size=0):
        if not self._recorder_ok(token):
            return {'error': 'forbidden'}
        rec = request.env['jftech.recording'].sudo().browse(int(record_id)).exists()
        if not rec:
            return {'error': 'record not found'}
        rec.write({'filename': filename or rec.filename, 'duration': int(duration or 0),
                   'size': int(size or 0), 'state': 'done'})
        return {'ok': True}

    @http.route('/jftech_cctv/rec/abort', type='json', auth='public', csrf=False)
    def rec_abort(self, token=None, record_id=None):
        if not self._recorder_ok(token):
            return {'error': 'forbidden'}
        rec = request.env['jftech.recording'].sudo().browse(int(record_id)).exists()
        if rec and rec.state == 'recording':
            rec.unlink()
        return {'ok': True}

    # -- Playback --------------------------------------------------------------
    @http.route('/jftech_cctv/recording/<int:rec_id>', type='http', auth='user')
    def recording_video(self, rec_id, **kw):
        rec = request.env['jftech.recording'].browse(rec_id).exists()
        if not rec:
            raise NotFound()
        rec.check_access_rights('read')
        rec.check_access_rule('read')
        if rec.state != 'done':
            raise NotFound()
        path = rec.sudo()._abs_path()
        if not path or not os.path.isfile(path):
            raise NotFound()
        stat = os.stat(path)
        stream = Stream(type='path', path=path, mimetype='video/mp4',
                        download_name=os.path.basename(path), etag='%s-%s' % (int(stat.st_mtime), stat.st_size),
                        last_modified=stat.st_mtime, size=stat.st_size, conditional=True, max_age=0)
        return stream.get_response()

    # -- Connect a new camera to WiFi with a QR code ---------------------------------
    @http.route('/jftech_cctv/connect/start', type='json', auth='user')
    def connect_start(self, ssid=None, password=None):
        try:
            return request.env['jftech.pairing'].connect_start(ssid, password)
        except (UserError, AccessError) as e:
            return {'error': str(e.args[0])}

    @http.route('/jftech_cctv/connect/check', type='json', auth='user')
    def connect_check(self, code=None, name=None, started=None):
        try:
            return request.env['jftech.pairing'].connect_check(code, name, started)
        except (UserError, AccessError) as e:
            return {'status': 'error', 'message': str(e.args[0])}

    @http.route('/jftech_cctv/connect/bind_serial', type='json', auth='user')
    def connect_bind_serial(self, serial=None, name=None, username=None, password=None):
        try:
            return request.env['jftech.pairing'].bind_serial(serial, name, username, password)
        except (UserError, AccessError) as e:
            return {'status': 'error', 'message': str(e.args[0])}

    @http.route('/jftech_cctv/connect/cameras', type='json', auth='user')
    def connect_cameras(self):
        try:
            return {'cameras': request.env['jftech.pairing'].list_cameras()}
        except (UserError, AccessError) as e:
            return {'error': str(e.args[0])}

    @http.route('/jftech_cctv/connect/online', type='json', auth='user')
    def connect_online(self, camera_id=None):
        try:
            return request.env['jftech.pairing'].check_camera_online(camera_id)
        except (UserError, AccessError) as e:
            return {'status': 'error', 'message': str(e.args[0])}

    @http.route('/jftech_cctv/connect/watch', type='json', auth='user')
    def connect_watch(self, baseline=None):
        try:
            return request.env['jftech.pairing'].watch_cameras(baseline)
        except (UserError, AccessError) as e:
            return {'status': 'error', 'message': str(e.args[0])}

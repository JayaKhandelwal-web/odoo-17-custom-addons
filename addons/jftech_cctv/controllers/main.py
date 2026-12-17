import hmac
import base64
import json
import os
import re
import time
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
        return {'rtsp': cam._local_rtsp_url(stream), 'af': cam._audio_filter(), 'fps': cam._default_fps(stream)}

    # -- Camera self-enrolment ---------------------------------------------------
    _ENROLL_LAST = {}       # public key -> time of its last request (simple flood guard)
    _KEY_RE = re.compile(r'^[A-Za-z0-9+/]{43}=$')
    _SERIAL_RE = re.compile(r'^[0-9a-fA-F]{12,16}$')
    _CODE_FAILS = {'t': 0, 'n': 0}

    def _json(self, code, body):
        return request.make_response(json.dumps(body), headers=[('Content-Type', 'application/json')], status=code)

    @http.route('/jftech_cctv/enroll', type='http', auth='public', methods=['POST'], csrf=False)
    def enroll(self, **kw):
        """A camera with the Annapurna firmware introduces itself. Body (JSON): token, serial, pubkey, mac, fw.
        Answers {status: pending} until a manager approves it (or at once for a serial that was added by hand),
        then {status: approved, ip, server_pubkey, endpoint, allowed}. The same request can be repeated safely."""
        icp = request.env['ir.config_parameter'].sudo()
        expected = icp.get_param('jftech_cctv.enroll_token') or ''
        raw = request.httprequest.get_data()
        try:
            data = json.loads(raw) if raw and len(raw) < 4096 else {}
        except ValueError:
            data = {}
        if not expected or not hmac.compare_digest(expected, str(data.get('token') or '')):
            return self._json(403, {'error': 'forbidden'})
        serial = str(data.get('serial') or '').strip().lower()
        pubkey = str(data.get('pubkey') or '').strip()
        mac = re.sub(r'[^0-9a-fA-F:]', '', str(data.get('mac') or ''))[:17].lower()
        if not self._SERIAL_RE.match(serial) or not self._KEY_RE.match(pubkey):
            return self._json(400, {'error': 'bad serial or key'})
        now = time.time()
        if now - self._ENROLL_LAST.get(pubkey, 0) < 5:
            return self._json(429, {'error': 'too many requests'})
        self._ENROLL_LAST[pubkey] = now
        if len(self._ENROLL_LAST) > 5000:
            self._ENROLL_LAST.clear()
        Cam = request.env['jftech.camera'].sudo().with_context(active_test=False)
        cam = Cam.search([('enroll_pubkey', '=', pubkey)], limit=1) or Cam.search([('serial_number', '=', serial)], limit=1)
        seen = {'enroll_seen': datetime.utcnow(), 'enroll_mac': mac or False}
        # A live one-time code from the Connect Camera screen (it travelled in the WiFi QR) approves the camera at once.
        pairing = request.env['jftech.pairing'].sudo()
        code = str(data.get('code') or '').strip()[:16]
        paired = False
        if code:
            if time.time() - self._CODE_FAILS.get('t', 0) > 3600:
                self._CODE_FAILS.update({'t': time.time(), 'n': 0})
            if self._CODE_FAILS['n'] >= 30:
                code = ''                                   # too many wrong codes this hour: codes are ignored
            elif pairing.pair_valid(code):
                paired = True
            else:
                self._CODE_FAILS['n'] += 1
        if paired:
            if not cam:
                cam = Cam.create(dict(seen, name='New camera %s' % serial, serial_number=serial, connection='local',
                                      camera_family='openipc', record_enabled=True, enroll_state='pending',
                                      enroll_pending_pubkey=pubkey))
            else:
                cam.write(seen)
                if not (cam.enroll_state == 'approved' and cam.enroll_pubkey == pubkey):
                    cam.write({'enroll_pending_pubkey': pubkey})
                    if cam.enroll_state == 'none':
                        cam.write({'enroll_state': 'pending'})
            if not (cam.enroll_state == 'approved' and cam.enroll_pubkey == pubkey):
                cam.action_approve_enrollment()
            typed = pairing.pair_claim(code, cam)
            if typed:
                cam.write({'name': typed})
            cam.message_post(body='Connected with a WiFi QR code from the Connect Camera screen; approved automatically.')
            return self._approved_reply(cam, icp)
        if not cam:
            cam = Cam.create(dict(seen, name='New camera %s' % serial, serial_number=serial, connection='local',
                                  camera_family='openipc', record_enabled=True, enroll_state='pending',
                                  enroll_pending_pubkey=pubkey))
            cam.message_post(body='New camera waiting for approval (serial %s).' % serial)
            return self._json(200, {'status': 'pending'})
        cam.write(seen)
        if cam.enroll_pubkey == pubkey and cam.enroll_state == 'approved':
            pass                                          # a known camera asking again: answer below
        elif cam.enroll_state == 'none' and not cam.enroll_pubkey:
            cam.write({'enroll_pubkey': pubkey, 'enroll_state': 'approved', 'record_enabled': True})   # added by hand beforehand = pre-registered
        elif cam.enroll_state == 'pending':
            # never approved yet: the latest key it presented is the one waiting
            if cam.enroll_pending_pubkey != pubkey:
                cam.write({'enroll_pending_pubkey': pubkey})
            return self._json(200, {'status': 'pending'})
        else:
            # approved camera, but this is a DIFFERENT key (re-flashed camera, or a copy): wait for a manager.
            # The working camera is left exactly as it is, so nobody can knock it offline by asking.
            if cam.enroll_pending_pubkey != pubkey:
                cam.write({'enroll_pending_pubkey': pubkey})
                cam.message_post(body='A different key was presented for this serial. Approve it only if the camera was re-flashed.')
            return self._json(200, {'status': 'pending'})
        return self._approved_reply(cam, icp)

    def _approved_reply(self, cam, icp):
        try:
            ip = cam._enroll_provision()
            srv = cam._gateway_call('GET', '/server')
        except UserError as e:
            return self._json(503, {'error': str(e.args[0])})
        return self._json(200, {'status': 'approved', 'ip': ip, 'server_pubkey': srv['pubkey'],
                                'endpoint': icp.get_param('jftech_cctv.gateway_endpoint') or '',
                                'allowed': '%s/32' % srv['server_ip'],
                                'admin_ssh_key': icp.get_param('jftech_cctv.admin_ssh_pubkey') or ''})

    @http.route('/jftech_cctv/rec/camera_secret', type='json', auth='public', csrf=False)
    def rec_camera_secret(self, token=None, ip=None, password=None):
        """The gateway passes on the password a camera made for itself (sent through its tunnel, so only that camera
        can have sent it)."""
        if not self._recorder_ok(token):
            return {'error': 'forbidden'}
        if not ip or not password or len(str(password)) < 12:
            return {'error': 'bad request'}
        cam = request.env['jftech.camera'].sudo().search([('local_ip', '=', ip), ('enroll_state', '=', 'approved')], limit=1)
        if not cam:
            return {'error': 'unknown camera'}
        cam.write({'device_password': str(password), 'device_username': 'root'})
        cam.message_post(body='The camera set its own password and sent it to Odoo (never shown).')
        return {'ok': True}

    @http.route('/jftech_cctv/rec/camera_poll', type='json', auth='public', csrf=False)
    def rec_camera_poll(self, token=None, ip=None, **kw):
        """A camera (through the gateway, identified by its tunnel address) asks whether it has work. Today: a WiFi
        change. The name and password travel base64-encoded so no character can break the camera's script."""
        if not self._recorder_ok(token):
            return {'error': 'forbidden'}
        cam = request.env['jftech.camera'].sudo().search([('local_ip', '=', ip), ('enroll_state', '=', 'approved')], limit=1)
        if not cam:
            return {}
        out = {}
        if cam.wifi_change_state == 'pending' and cam.wifi_change_ssid:
            out.update({'job': cam.wifi_change_job,
                        'ssid_b64': base64.b64encode(cam.wifi_change_ssid.encode()).decode(),
                        'pass_b64': base64.b64encode((cam.wifi_change_pass or '').encode()).decode()})
        return out

    @http.route('/jftech_cctv/rec/camera_wifi_result', type='json', auth='public', csrf=False)
    def rec_camera_wifi_result(self, token=None, ip=None, ok=None, message=None, job=None, **kw):
        if not self._recorder_ok(token):
            return {'error': 'forbidden'}
        cam = request.env['jftech.camera'].sudo().search([('local_ip', '=', ip), ('enroll_state', '=', 'approved')], limit=1)
        if not cam or cam.wifi_change_state != 'pending' or (job and job != cam.wifi_change_job):
            return {'error': 'no change waiting'}
        ssid = cam.wifi_change_ssid
        msg = str(message or '')[:200]
        cam.write({'wifi_change_state': 'applied' if ok else 'failed', 'wifi_change_pass': False,
                   'wifi_change_msg': msg})
        cam.message_post(body=('The camera joined "%s".' % ssid) if ok else
                         ('The camera could not use the new WiFi "%s" and went back to its old one. %s' % (ssid, msg)))
        return {'ok': True}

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
            return {'url': cam._local_rtsp_url(), 'af': cam._audio_filter(), 'fps': cam._default_fps()}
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
        if rec.sudo()._remote():      # footage lives on the CCTV server: send the browser there with a signed link
            return request.redirect(rec.sudo()._file_url(), local=False)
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
    def connect_start(self, ssid=None, password=None, stock=False, name=None):
        try:
            return request.env['jftech.pairing'].connect_start(ssid, password, bool(stock), name)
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

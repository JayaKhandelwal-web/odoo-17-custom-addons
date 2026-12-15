"""Cofe CCTV recorder - one recording per trip.

For each camera marked "Record when online" Odoo hands out a stream URL while the camera is online.
The recorder keeps ONE recording open for the whole time the camera is on:

  * camera comes online      -> a new session starts, ffmpeg stream-copies into a part file
  * short drop (tunnel, 4G)  -> reconnects and keeps adding parts to the same session
  * offline for GRACE_SECONDS -> the trip has ended: all parts are merged into a single MP4,
                                 registered in Odoo, and the part files are deleted.

Parts are fragmented MP4, so footage survives a crash or power cut; unfinished sessions are recovered
and merged when the recorder starts again.
"""
import hashlib
import hmac
import json
import logging
import os
import queue
import re
import shutil
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse, unquote
from datetime import datetime, timezone

import requests

ODOO_URL = os.environ.get('ODOO_URL', 'http://web:8069').rstrip('/')
TOKEN = os.environ['RECORDER_TOKEN']
RECORD_DIR = os.environ.get('RECORD_DIR', '/var/lib/odoo/recordings')
GRACE_SECONDS = int(os.environ.get('GRACE_SECONDS', '180'))   # offline this long = trip over
POLL_SECONDS = int(os.environ.get('POLL_SECONDS', '3'))   # how soon a camera that just booted is noticed
LIVE_PORT = int(os.environ.get('LIVE_PORT', '8090'))
SHORT_STREAM_SECONDS = 30    # a stream that ends sooner than this counts as a failure
BACKOFF_START = 60           # seconds to wait after the first failure, doubling each time
BACKOFF_MAX = 300

logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
log = logging.getLogger('recorder')


def rpc(path, **params):
    params['token'] = TOKEN
    r = requests.post(ODOO_URL + path, json={'jsonrpc': '2.0', 'method': 'call', 'params': params}, timeout=60)
    r.raise_for_status()
    body = r.json()
    if body.get('error'):
        raise RuntimeError(str(body['error'])[:200])
    result = body['result']
    if isinstance(result, dict) and result.get('error'):
        raise RuntimeError(str(result['error'])[:200])
    return result


def probe(path, entry, *extra, timeout=60):
    try:
        return subprocess.run(['ffprobe', '-v', 'error', *extra, '-show_entries', entry, '-of', 'csv=p=0', path],
                              capture_output=True, text=True, timeout=timeout).stdout.strip()
    except subprocess.TimeoutExpired:
        return ''


def probe_fps(url, default=12.0):
    """Frame rate of a camera's video. Used to give frames evenly spaced timestamps (see local_ts_filter)."""
    out = probe(url, 'stream=r_frame_rate', '-select_streams', 'v:0', '-rtsp_transport', 'tcp',
                '-analyzeduration', '1500000', '-probesize', '1000000', timeout=15)
    try:
        num, _, den = out.splitlines()[0].partition('/')
        fps = float(num) / float(den or 1)
        return fps if 1 <= fps <= 60 else None
    except (ValueError, ZeroDivisionError, IndexError):
        return None       # the camera did not answer (for example it was busy with other viewers)


_FPS_CACHE = {}
FPS_WAIT = 3          # seconds to wait for the first measurement of a camera (the right default is passed in)
FPS_REFRESH = 600     # measure again this often (a camera's frame rate can be changed)


def fps_for(key, url, default=12.0):
    """Frame rate to use right now. The first time a camera is seen we wait a few seconds for the real
    measurement (OpenIPC cameras answer in 1-3 s and send 30 fps, so assuming 12 would stamp their video
    2.5x too slow). Cofe cameras take 8-17 s to answer, so for them we give up waiting and use the usual
    12 fps; the real value is still learned in the background. It is re-measured every FPS_REFRESH s."""
    ent = _FPS_CACHE.get(key)

    def learn(e):
        got = probe_fps(url, default)
        e['fps'] = got or default
        # no answer: use the camera type's usual frame rate for now and ask again in a minute, not in ten
        e['at'] = time.time() if got else time.time() - FPS_REFRESH + 60
        e['done'].set()

    if ent is None:
        ent = _FPS_CACHE[key] = {'fps': default, 'at': time.time(), 'done': threading.Event()}
        threading.Thread(target=learn, args=(ent,), daemon=True).start()
        ent['done'].wait(FPS_WAIT)
    elif ent['done'].is_set() and time.time() - ent['at'] > FPS_REFRESH:
        ent['done'].clear()
        threading.Thread(target=learn, args=(ent,), daemon=True).start()
    return ent['fps']


def local_ts_filter(fps):
    """Evenly spaced video timestamps. Big Full HD frames arrive in bursts, so timestamps taken from the
    arrival clock repeat, and browsers reject such a stream ("file is corrupt")."""
    return 'setts=ts=N/%.4f/TB' % fps


def utc_str(ts):
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime('%Y-%m-%d %H:%M:%S')


RECORDING_CAMS = set()      # cameras the recorder is (or is about to be) pulling: live viewers wait for its feed


class Feed:
    """The camera's own recording pull, shared with live viewers: one RTSP connection serves recording AND live."""
    registry = {}
    reg_lock = threading.Lock()

    def __init__(self, cam_id, stream):
        self.cam_id, self.stream = cam_id, stream
        self.subs = set()
        self.lock = threading.Lock()
        self.buf = b''
        self.alive = True

    @classmethod
    def start(cls, cam_id, stream):
        f = cls(cam_id, stream)
        with cls.reg_lock:
            cls.registry[(cam_id, stream)] = f
        return f

    @classmethod
    def find(cls, cam_id, stream):
        """The recorder's feed of this camera. A viewer who asks for a stream the camera does not send (for example the
        small one, after the camera was set to one Full HD stream) is given the stream that is being recorded."""
        with cls.reg_lock:
            f = cls.registry.get((cam_id, stream))
            if not (f and f.alive):
                f = next((x for (c, _s), x in cls.registry.items() if c == cam_id and x.alive), None)
        return f

    def add(self):
        q = queue.Queue(maxsize=3000)
        with self.lock:
            self.subs.add(q)
        return q

    def leave(self, q):
        with self.lock:
            self.subs.discard(q)

    def feed(self, data):
        self.buf += data
        n = len(self.buf) - len(self.buf) % 188       # whole MPEG-TS packets so a late viewer can sync
        if not n:
            return
        out, self.buf = self.buf[:n], self.buf[n:]
        with self.lock:
            subs = list(self.subs)
        for q in subs:
            try:
                q.put_nowait(out)
            except queue.Full:
                # a viewer that cannot keep up skips ahead (its player resyncs at the next keyframe); disconnecting it
                # would only make the player reconnect again and again
                try:
                    while True:
                        q.get_nowait()
                except queue.Empty:
                    pass
                log.info('live %s: a viewer was too slow, skipped ahead', self.cam_id)
                try:
                    q.put_nowait(out)
                except queue.Full:
                    pass

    def end(self):
        self.alive = False
        with self.reg_lock:
            if self.registry.get((self.cam_id, self.stream)) is self:
                del self.registry[(self.cam_id, self.stream)]
        with self.lock:
            subs = list(self.subs)
            self.subs.clear()
        for q in subs:
            try:
                q.put_nowait(None)
            except queue.Full:
                pass


class CameraWorker(threading.Thread):
    def __init__(self, cam):
        super().__init__(daemon=True, name='cam-%s' % cam['id'])
        self.cam = cam
        self.stop = threading.Event()
        self.dir = os.path.join(RECORD_DIR, str(cam['id']))
        self.active = os.path.join(self.dir, 'active')
        self.state_file = os.path.join(self.active, 'session.json')
        os.makedirs(self.active, exist_ok=True)
        self.session = None       # {'start': epoch, 'record_id': int|None}
        self.last_seen = None     # epoch of the last moment footage was arriving
        self.proc = None
        self.failures = 0         # consecutive streams that ended almost at once

    # ---- session bookkeeping -------------------------------------------------
    def parts(self):
        return sorted(f for f in os.listdir(self.active) if f.startswith('part_') and f.endswith('.mp4'))

    def save_state(self):
        with open(self.state_file, 'w') as fh:
            json.dump({'start': self.session['start'], 'record_id': self.session['record_id'],
                       'last_seen': self.last_seen}, fh)

    def recover(self):
        """Pick up a session that was open when the recorder (or the machine) stopped."""
        if os.path.exists(self.state_file):
            try:
                d = json.load(open(self.state_file))
                self.session = {'start': d['start'], 'record_id': d.get('record_id')}
                self.last_seen = d.get('last_seen') or time.time()
                log.info('%s: recovered an unfinished trip', self.name)
            except Exception:
                os.remove(self.state_file)
        if not self.session and self.parts():
            first = os.path.join(self.active, self.parts()[0])
            self.session = {'start': os.path.getmtime(first), 'record_id': None}
            self.last_seen = max(os.path.getmtime(os.path.join(self.active, p)) for p in self.parts())

    def begin_session(self):
        start = time.time()
        self.session = {'start': start, 'record_id': None}
        self.last_seen = start
        self.try_register_start()
        self.save_state()
        log.info('%s: trip started', self.name)

    def final_name(self):
        return '%s/%s.mp4' % (self.cam['id'], datetime.fromtimestamp(self.session['start'], tz=timezone.utc).strftime('%Y%m%d_%H%M%S'))

    def try_register_start(self):
        if self.session['record_id']:
            return
        try:
            res = rpc('/jftech_cctv/rec/start', camera_id=self.cam['id'], filename=self.final_name(),
                      start=utc_str(self.session['start']))
            self.session['record_id'] = res.get('id')
        except Exception as e:
            log.warning('%s: could not register trip start yet: %s', self.name, e)

    # ---- one ffmpeg run ---------------------------------------------------------
    def record_part(self, url, af='', fps_default=12.0):
        local = url.startswith('rtsp://')    # a camera on our own network (no cloud): RTSP, G.711 audio
        if local:
            codec = probe(url, 'stream=codec_name', '-select_streams', 'v:0', '-rtsp_transport', 'tcp', '-analyzeduration', '500000', '-probesize', '500000', timeout=15)
        else:
            codec = probe(url, 'stream=codec_name', '-select_streams', 'v:0', '-rw_timeout', '10000000',
                          '-analyzeduration', '3000000', '-probesize', '1000000', timeout=25)
        tag = [] if codec.startswith('h264') else ['-tag:v', 'hvc1']   # unknown -> these cameras send H.265
        part = os.path.join(self.active, 'part_%s.mp4' % datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S'))
        if local:
            src = ['-rtsp_transport', 'tcp', '-timeout', '15000000', '-i', url]
            audio = (['-af', af] if af else []) + ['-c:a', 'aac', '-ar', '16000', '-ac', '1', '-b:a', '32k']   # browsers cannot play G.711; af = per-camera microphone clean-up
            tag += ['-bsf:v', local_ts_filter(fps_default)]   # the camera's frame rate is known (Odoo sends it): no 3 s measuring before recording starts
        else:
            src = ['-rw_timeout', '15000000', '-i', url]
            audio = ['-c:a', 'copy', '-bsf:a', 'aac_adtstoasc']
        mp4_opts = 'f=mp4:movflags=+frag_keyframe+empty_moov+default_base_moof'
        feed = None
        if local:
            m = re.search(r'stream=(\d)', url)
            feed = Feed.start(self.cam['id'], m.group(1) if m else '0')
            # one pull from the camera, written to the recording file and also sent to live viewers
            out = ['-f', 'tee', '[%s]%s|[f=mpegts:onfail=ignore]pipe:1' % (mp4_opts, part)]
        else:
            out = ['-f', 'mp4', '-movflags', '+frag_keyframe+empty_moov+default_base_moof', part]
        cmd = ['ffmpeg', '-hide_banner', '-loglevel', 'warning', *src,
               '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy', *audio, *tag, *out]
        errlog = os.path.join(self.active, 'ffmpeg.log')
        if local:
            time.sleep(1)   # the probe above just opened an RTSP session: OpenIPC's server refuses a quick next one
        self.proc = subprocess.Popen(cmd, stderr=open(errlog, 'w'), stdout=subprocess.PIPE if feed else subprocess.DEVNULL)
        if feed:
            def pump(p=self.proc, f=feed):
                try:
                    while True:
                        chunk = p.stdout.read1(65536)
                        if not chunk:
                            break
                        f.feed(chunk)
                finally:
                    f.end()
            threading.Thread(target=pump, daemon=True).start()
        log.info('%s: recording', self.name)
        grew = 0
        while self.proc.poll() is None and not self.stop.is_set():
            time.sleep(5)
            if os.path.exists(part) and os.path.getsize(part) != grew:
                grew = os.path.getsize(part)
                self.last_seen = time.time()
                self.save_state()
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        try:
            err = open(errlog).read()[-200:].replace(url, '<url>').strip()
        except OSError:
            err = ''
        self.proc = None
        if os.path.exists(part) and os.path.getsize(part) < 20000:
            os.remove(part)   # nothing useful was recorded
        log.info('%s: stream ended %s', self.name, err)

    # ---- finishing the trip -------------------------------------------------------
    def finish_session(self):
        parts = [os.path.join(self.active, p) for p in self.parts()]
        parts = [p for p in parts if os.path.getsize(p) > 20000]
        rec_id = self.session['record_id']
        if not parts:
            if rec_id:
                try:
                    rpc('/jftech_cctv/rec/abort', record_id=rec_id)
                except Exception:
                    pass
            self.reset_session()
            return
        final_rel = self.final_name()
        final = os.path.join(RECORD_DIR, final_rel)
        listing = os.path.join(self.active, 'concat.txt')
        with open(listing, 'w') as fh:
            for p in parts:
                fh.write("file '%s'\n" % p.replace("'", "'\\''"))
        tmp = final + '.tmp.mp4'
        res = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0',
                              '-i', listing, '-c', 'copy', '-movflags', '+faststart', tmp],
                             capture_output=True, text=True)
        if res.returncode != 0 or not os.path.exists(tmp):
            log.error('%s: merging failed, keeping parts: %s', self.name, res.stderr[-300:])
            return
        os.replace(tmp, final)
        size = os.path.getsize(final)
        duration = int(float(probe(final, 'format=duration') or 0))
        try:
            if not self.session['record_id']:
                self.try_register_start()
            rpc('/jftech_cctv/rec/finish', record_id=self.session['record_id'], filename=final_rel,
                duration=duration, size=size)
        except Exception as e:
            log.warning('%s: could not register the finished trip, will retry: %s', self.name, e)
            return
        log.info('%s: trip saved as one recording (%ss, %.0f MB)', self.name, duration, size / 1048576)
        for p in parts:
            os.remove(p)
        self.reset_session()

    def reset_session(self):
        self.session = None
        self.last_seen = None
        for f in ('session.json', 'concat.txt'):
            try:
                os.remove(os.path.join(self.active, f))
            except FileNotFoundError:
                pass

    # ---- main loop ---------------------------------------------------------------
    def run(self):
        self.recover()
        while not self.stop.is_set():
            try:
                res = None
                try:
                    res = rpc('/jftech_cctv/rec/stream', camera_id=self.cam['id'])
                except RuntimeError as e:
                    log.debug('%s: not available (%s)', self.name, e)
                if res and res.get('url'):
                    if not self.session:
                        self.begin_session()
                    else:
                        self.try_register_start()
                    began = time.time()
                    self.record_part(res['url'], res.get('af') or '', float(res.get('fps') or 12.0))
                    self.last_seen = time.time()
                    if self.session:
                        self.save_state()
                    if time.time() - began < SHORT_STREAM_SECONDS:
                        # JFTECH cut the stream almost at once: do not hammer it with new requests
                        self.failures += 1
                        wait = min(BACKOFF_START * 2 ** (self.failures - 1), BACKOFF_MAX)
                        if res['url'].startswith('rtsp://'):
                            # a camera on our own network is not rate-limited like the cloud: retry soon (5 s, 10 s, ... max 60 s)
                            wait = min(2 * 2 ** (self.failures - 1), 10)   # right after a camera boots, try again within seconds
                        log.info('%s: stream ended after %ss - waiting %ss before asking again',
                                 self.name, int(time.time() - began), wait)
                        self.stop.wait(wait)
                    else:
                        self.failures = 0
                elif self.session and time.time() - (self.last_seen or 0) >= GRACE_SECONDS:
                    log.info('%s: camera offline for %ss - trip over', self.name, GRACE_SECONDS)
                    self.finish_session()
            except Exception as e:
                log.warning('%s: %s', self.name, e)
            self.stop.wait(POLL_SECONDS)
        if self.session:      # told to stop (camera disabled or recorder shutting down)
            self.finish_session()



RECORD_HARD_DAYS = int(os.environ.get('RECORD_HARD_DAYS', '45'))   # safety net: footage older than this is removed even if Odoo never asked


def file_sig(op, rel, exp):
    """Odoo signs file links with the recorder token: op is 'file' (play) or 'del' (delete)."""
    return hmac.new(TOKEN.encode(), ('%s:%s:%s' % (op, rel, exp)).encode(), hashlib.sha256).hexdigest()


def safe_path(rel):
    """Absolute path of a finished recording inside RECORD_DIR, or None (no escapes, no half-written footage)."""
    root = os.path.realpath(RECORD_DIR)
    path = os.path.realpath(os.path.join(root, rel))
    if not path.startswith(root + os.sep) or '/active/' in path or not path.endswith('.mp4'):
        return None
    return path


def janitor():
    """Hourly: remove very old finished footage so the disk can never fill up if Odoo is unreachable for long."""
    while True:
        try:
            limit = time.time() - RECORD_HARD_DAYS * 86400
            for dirpath, dirs, files in os.walk(RECORD_DIR):
                if os.sep + 'active' in dirpath + os.sep:
                    continue
                for name in files:
                    full = os.path.join(dirpath, name)
                    if name.endswith('.mp4') and os.path.getmtime(full) < limit:
                        os.remove(full)
                        log.info('janitor: removed %s (older than %s days)', os.path.relpath(full, RECORD_DIR), RECORD_HARD_DAYS)
        except Exception as e:
            log.warning('janitor: %s', e)
        time.sleep(3600)


class LiveHandler(BaseHTTPRequestHandler):
    """Live view relay: /live/<camera id>.ts?exp=..&sig=.. -> the camera's RTSP video as MPEG-TS (no re-encoding).

    The link is signed by Odoo with the recorder token and valid for a few minutes, so the camera login never
    reaches the browser and the relay cannot be used without being logged in to Odoo first.
    """
    protocol_version = 'HTTP/1.0'

    def log_message(self, fmt, *args):
        log.debug('live: ' + fmt, *args)

    def deny(self, code):
        self.send_response(code)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Range')
        self.end_headers()

    def file_request(self, url, q, method):
        """/file/<relative path>?e=<expiry>&sig=<hmac>  GET (play, with Range) or DELETE (Odoo removing old footage)."""
        rel = unquote(url.path[len('/file/'):])
        try:
            exp, sig = int(q['e'][0]), q['sig'][0]
        except (KeyError, ValueError, IndexError):
            return self.deny(400)
        op = 'del' if method == 'DELETE' else 'file'
        if time.time() > exp or not hmac.compare_digest(file_sig(op, rel, exp), sig):
            return self.deny(403)
        path = safe_path(rel)
        if not path:
            return self.deny(400)
        if method == 'DELETE':
            try:
                os.remove(path)
                log.info('file: deleted %s', rel)
            except FileNotFoundError:
                pass                               # already gone: that is what Odoo wanted
            except OSError as e:
                log.warning('file: could not delete %s: %s', rel, e)
                return self.deny(500)
            self.send_response(204)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            return
        if not os.path.isfile(path):
            return self.deny(404)
        size = os.path.getsize(path)
        start, end = 0, size - 1
        rng = self.headers.get('Range', '')
        status = 200
        if rng.startswith('bytes='):
            try:
                a, _, b = rng[6:].split(',')[0].partition('-')
                if a == '':                         # "-N" = the last N bytes
                    start = max(0, size - int(b))
                else:
                    start = int(a)
                    end = min(int(b), size - 1) if b else size - 1
                if start > end or start >= size:
                    self.send_response(416)
                    self.send_header('Content-Range', 'bytes */%d' % size)
                    self.send_header('Access-Control-Allow-Origin', '*')
                    self.end_headers()
                    return
                status = 206
            except ValueError:
                start, end, status = 0, size - 1, 200
        self.send_response(status)
        self.send_header('Content-Type', 'video/mp4')
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(end - start + 1))
        if status == 206:
            self.send_header('Content-Range', 'bytes %d-%d/%d' % (start, end, size))
        self.send_header('Cache-Control', 'private, max-age=0')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        try:
            with open(path, 'rb') as fh:
                fh.seek(start)
                left = end - start + 1
                while left > 0:
                    chunk = fh.read(min(262144, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_DELETE(self):
        url = urlparse(self.path)
        if url.path.startswith('/file/'):
            return self.file_request(url, parse_qs(url.query), 'DELETE')
        return self.deny(404)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path.startswith('/file/'):
            return self.file_request(url, parse_qs(url.query), 'GET')
        parts = url.path.strip('/').split('/')
        q = parse_qs(url.query)
        try:
            cam_id = int(parts[1].split('.')[0]) if len(parts) == 2 and parts[0] == 'live' else None
            exp, sig, stream = int(q['exp'][0]), q['sig'][0], q.get('s', ['0'])[0]
        except (KeyError, ValueError, IndexError):
            return self.deny(400)
        good = hmac.new(TOKEN.encode(), ('%s:%s:%s' % (cam_id, exp, stream)).encode(), hashlib.sha256).hexdigest()
        if cam_id is None or time.time() > exp or not hmac.compare_digest(good, sig):
            return self.deny(403)
        # One camera connection serves every viewer of the same stream: the camera only allows about two connections
        # in all (one is the recorder), so a second viewer must not open a third.
        src, q = LiveSource.join(cam_id, stream)
        if q is None:
            return self.deny(502)
        log.info('live %s: viewer connected', cam_id)
        try:
            self.send_response(200)
            self.send_header('Content-Type', 'video/mp2t')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            while True:
                try:
                    chunk = q.get(timeout=20)
                except queue.Empty:
                    log.info('live %s: no data for 20 s, closing viewer', cam_id)
                    break                               # nothing for 20 s: the camera stalled; let the player reconnect
                if chunk is None:
                    log.info('live %s: stream ended, closing viewer', cam_id)
                    break
                self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError, OSError) as e:
            log.info('live %s: viewer went away (%s)', cam_id, type(e).__name__)
        finally:
            src.leave(q)
            log.info('live %s: viewer left', cam_id)


class LiveSource:
    """One ffmpeg pulling one camera stream, shared by all the viewers watching it."""
    registry = {}
    reg_lock = threading.Lock()

    def __init__(self, cam_id, stream):
        self.cam_id, self.stream = cam_id, stream
        self.subs = set()
        self.lock = threading.Lock()
        self.proc = None
        self.ready = threading.Event()
        self.ok = False
        self.closed = False

    @classmethod
    def join(cls, cam_id, stream):
        feed = Feed.find(cam_id, stream)
        if not feed and cam_id in RECORDING_CAMS:
            # the recorder owns the camera's connection and is about to (re)start: wait for it instead of opening
            # a second connection, which the camera would refuse (and which would keep the recorder out)
            for _ in range(40):
                time.sleep(0.5)
                feed = Feed.find(cam_id, stream)
                if feed:
                    break
        if feed:                                       # the recorder already pulls this stream: share its connection
            return feed, feed.add()
        key = (cam_id, stream)
        with cls.reg_lock:
            src = cls.registry.get(key)
            if src is None or src.closed:
                src = cls.registry[key] = cls(cam_id, stream)
                threading.Thread(target=src.run, daemon=True).start()
            q = queue.Queue(maxsize=300)
            with src.lock:
                src.subs.add(q)
        src.ready.wait(60)
        if not src.ok:
            src.leave(q)
            return src, None
        return src, q

    def leave(self, q):
        with self.lock:
            self.subs.discard(q)
            empty = not self.subs
        if empty:
            self.close()

    def close(self):
        with self.reg_lock:
            self.closed = True
            if self.registry.get((self.cam_id, self.stream)) is self:
                del self.registry[(self.cam_id, self.stream)]
        p = self.proc
        if p:
            try:
                p.kill()
            except Exception:
                pass

    def start_ffmpeg(self):
        """Try the wanted stream three times (2.5 s apart), then the other stream. Returns (proc, first chunk)."""
        cam_id, stream = self.cam_id, self.stream
        for n, s_try in enumerate((stream, stream, stream, '0' if stream == '1' else '1')):
            if n in (1, 2):
                time.sleep(2.5)
            if self.closed:
                return None, b''
            try:
                src = rpc('/jftech_cctv/rec/local_source', camera_id=cam_id, stream=s_try)
                rtsp, af, fps_hint = src['rtsp'], (src.get('af') or ''), float(src.get('fps') or 12.0)
            except Exception as e:
                log.warning('live %s: %s', cam_id, e)
                return None, b''
            cmd = ['ffmpeg', '-hide_banner', '-loglevel', 'error',
                   '-rtsp_transport', 'tcp', '-timeout', '8000000', '-i', rtsp, '-map', '0:v:0', '-map', '0:a:0?',
                   '-c:v', 'copy', '-bsf:v', local_ts_filter(fps_for((cam_id, s_try), rtsp, fps_hint)),
                   *(['-af', af] if af else []), '-c:a', 'aac', '-ar', '16000', '-ac', '1', '-b:a', '32k',
                   '-f', 'mpegts', 'pipe:1']   # G.711 -> AAC for browsers; af = per-camera microphone clean-up
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            threading.Thread(target=lambda p=proc, u=rtsp: [log.warning('live %s ffmpeg: %s', cam_id, l.decode(errors='ignore').replace(u, '<camera url>').strip()) for l in p.stderr], daemon=True).start()
            self.proc = proc
            first = proc.stdout.read1(65536)
            if first:
                if s_try != stream:
                    log.info('live %s: stream %s refused, using stream %s', cam_id, stream, s_try)
                return proc, first
            proc.kill()
            proc.wait()
        return None, b''

    def run(self):
        proc = None
        try:
            proc, first = self.start_ffmpeg()
            self.ok = bool(first)
            self.ready.set()
            if not first:
                return
            buf = first
            while not self.closed:
                n = len(buf) - len(buf) % 188          # hand out whole MPEG-TS packets so a late viewer can sync
                if n:
                    out, buf = buf[:n], buf[n:]
                    with self.lock:
                        subs = list(self.subs)
                    for q in subs:
                        try:
                            q.put_nowait(out)
                        except queue.Full:               # a viewer that cannot keep up is dropped, not waited for
                            with self.lock:
                                self.subs.discard(q)
                            try:
                                q.get_nowait()
                            except queue.Empty:
                                pass
                            q.put_nowait(None)
                chunk = proc.stdout.read1(65536)
                if not chunk:
                    break
                buf += chunk
        finally:
            self.ready.set()
            self.closed = True
            with self.reg_lock:
                if self.registry.get((self.cam_id, self.stream)) is self:
                    del self.registry[(self.cam_id, self.stream)]
            if proc:
                proc.kill()
                proc.wait()
            with self.lock:
                subs = list(self.subs)
                self.subs.clear()
            for q in subs:                                # tell the viewers the stream ended
                try:
                    q.put_nowait(None)
                except queue.Full:
                    pass


def main():
    server = ThreadingHTTPServer(('0.0.0.0', LIVE_PORT), LiveHandler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    log.info('live relay listening on port %s', LIVE_PORT)
    threading.Thread(target=janitor, daemon=True).start()
    workers = {}
    while True:
        try:
            cams = rpc('/jftech_cctv/rec/targets').get('cameras', [])
            wanted = {c['id']: c for c in cams}
            RECORDING_CAMS.clear()
            RECORDING_CAMS.update(wanted)
            for cid, cam in wanted.items():
                if cid not in workers or not workers[cid].is_alive():
                    workers[cid] = CameraWorker(cam)
                    workers[cid].start()
            for cid in list(workers):
                if cid not in wanted:
                    workers.pop(cid).stop.set()
        except Exception as e:
            log.warning('cannot reach Odoo: %s', e)
        time.sleep(30)


if __name__ == '__main__':
    main()

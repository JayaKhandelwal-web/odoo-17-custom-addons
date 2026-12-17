import base64
import io
import logging
import os
import re
import subprocess
import tempfile

from odoo import _, api, models

_logger = logging.getLogger(__name__)

try:
    import cv2
    import numpy as np
except Exception:  # the scanner is optional: without OpenCV files are kept as they are
    cv2 = None
    np = None

A4_PX = (2480, 3508)  # 300 dpi


def _order(p):
    s = p.sum(1)
    d = np.diff(p, axis=1).ravel()
    return np.float32([p[np.argmin(s)], p[np.argmin(d)], p[np.argmax(s)], p[np.argmax(d)]])


def _find_quad(im):
    """The four corners of the document when it lies on a background, else None."""
    h, w = im.shape[:2]
    sc = 500.0 / max(h, w)
    sm = cv2.resize(im, None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA)
    H, W = sm.shape[:2]
    mask = np.zeros((H, W), np.uint8)
    rect = (int(W * .04), int(H * .04), int(W * .92), int(H * .92))
    try:
        bg = np.zeros((1, 65), np.float64)
        fg = np.zeros((1, 65), np.float64)
        cv2.grabCut(sm, mask, rect, bg, fg, 6, cv2.GC_INIT_WITH_RECT)
    except Exception:
        return None
    m = np.where((mask == 1) | (mask == 3), 255, 0).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    cs, _h = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cs:
        return None
    big = max(cv2.contourArea(c) for c in cs)
    # Keep every large piece: a picture with the front and the back of a card side by side
    # is two pieces, and both must stay.
    keep = [c for c in cs if cv2.contourArea(c) >= 0.15 * big]
    c = np.concatenate(keep)
    hull = cv2.convexHull(c)
    a = cv2.contourArea(hull) / float(H * W)
    if a < 0.12 or a > 0.90:  # nothing to cut away: the document fills the frame
        return None
    per = cv2.arcLength(hull, True)
    pts = None
    for eps in (0.02, 0.03, 0.05, 0.08):
        ap = cv2.approxPolyDP(hull, eps * per, True)
        if len(ap) == 4:
            pts = ap.reshape(4, 2).astype(np.float32)
            break
    if pts is None:
        pts = cv2.boxPoints(cv2.minAreaRect(hull)).astype(np.float32)
    pts = pts / sc
    ctr = pts.mean(axis=0)
    pts = ctr + (pts - ctr) * 1.05  # a little margin so no edge of the document is cut
    return _order(pts.astype(np.float32))


def _warp(im, q):
    w = int(round(max(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[3]))))
    h = int(round(max(np.linalg.norm(q[3] - q[0]), np.linalg.norm(q[2] - q[1]))))
    M = cv2.getPerspectiveTransform(q, np.float32([[0, 0], [w, 0], [w, h], [0, h]]))
    return cv2.warpPerspective(im, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def _deskew(im):
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    sc = 900.0 / max(g.shape)
    s = cv2.resize(g, None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA)
    b = cv2.adaptiveThreshold(s, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 25, 15)
    best = (0.0, -1.0)
    for ang in np.arange(-20, 20.1, 0.5):
        M = cv2.getRotationMatrix2D((s.shape[1] / 2, s.shape[0] / 2), float(ang), 1)
        r = cv2.warpAffine(b, M, (s.shape[1], s.shape[0]))
        v = float(np.var(r.sum(1).astype(np.float64)))
        if v > best[1]:
            best = (float(ang), v)
    ang = best[0]
    if abs(ang) < 0.4:
        return im
    h, w = im.shape[:2]
    M = cv2.getRotationMatrix2D((w / 2, h / 2), ang, 1)
    c, s_ = abs(M[0, 0]), abs(M[0, 1])
    nw, nh = int(h * s_ + w * c), int(h * c + w * s_)
    M[0, 2] += nw / 2 - w / 2
    M[1, 2] += nh / 2 - h / 2
    return cv2.warpAffine(im, M, (nw, nh), flags=cv2.INTER_CUBIC, borderValue=(255, 255, 255))


def _whiten(im):
    lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB)
    L = lab[:, :, 0]
    bg = cv2.medianBlur(cv2.dilate(L, np.ones((31, 31), np.uint8)), 61)
    L2 = cv2.divide(L, bg, scale=255).astype(np.float32)
    lab[:, :, 0] = np.clip((L2 - 50) * 255 / (238 - 50), 0, 255).astype(np.uint8)
    return cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)


def _sharpen(im):
    return cv2.addWeighted(im, 1.5, cv2.GaussianBlur(im, (0, 0), 1.6), -0.5, 0)


def _osd_rotation(im):
    """Quarter turns needed (0/90/180/270, clockwise) according to tesseract, else 0."""
    try:
        s = 1400.0 / max(im.shape[:2])
        small = cv2.resize(im, None, fx=min(s, 1), fy=min(s, 1), interpolation=cv2.INTER_AREA)
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'a.png')
            cv2.imwrite(p, small)
            out = subprocess.run(['tesseract', p, 'stdout', '--psm', '0'], capture_output=True, text=True, timeout=60).stdout
        rot = int(re.search(r'Rotate:\s*(\d+)', out).group(1))
        conf = float(re.search(r'Orientation confidence:\s*([\d.]+)', out).group(1))
        return rot if conf >= 2 else 0
    except Exception:
        return 0


def _rotate(im, deg):
    return {90: cv2.rotate(im, cv2.ROTATE_90_CLOCKWISE), 180: cv2.rotate(im, cv2.ROTATE_180),
            270: cv2.rotate(im, cv2.ROTATE_90_COUNTERCLOCKWISE)}.get(deg, im)


def _white_border_share(im):
    h, w = im.shape[:2]
    b = max(2, int(min(h, w) * 0.03))
    strips = [im[:b], im[-b:], im[:, :b], im[:, -b:]]
    tot = sum(x.shape[0] * x.shape[1] for x in strips)
    white = sum(int((x.min(axis=2) > 225).sum()) for x in strips)
    return white / float(tot)


def _trim_to_content(im, pad=0.02):
    g = im.min(axis=2)
    ys, xs = np.where(g < 235)
    if len(ys) == 0:
        return im
    h, w = im.shape[:2]
    py, px = int(h * pad), int(w * pad)
    return im[max(0, ys.min() - py):min(h, ys.max() + py), max(0, xs.min() - px):min(w, xs.max() + px)]


def sf_scan_image(im, rendered=False):
    """One photo -> (clean picture on a white A4 page, 'card'|'page'|'plain')."""
    h0, w0 = im.shape[:2]
    if (rendered or w0 > 1.8 * h0) and _white_border_share(im) >= 0.85:
        # Already clean and on white (e.g. front and back of an RC side by side): only trim it.
        mode = 'plain'
        im = _trim_to_content(im)
    else:
        q = _find_quad(im)
        mode = 'card' if q is not None else 'page'
        if q is not None:
            im = _warp(im, q)
        else:
            im = _deskew(im)
    h, w = im.shape[:2]
    f = min(2400.0 / max(h, w), 3.0)
    if f > 1:
        im = cv2.resize(im, None, fx=f, fy=f, interpolation=cv2.INTER_LANCZOS4)
    if mode == 'page':
        im = _whiten(im)
    im = _sharpen(im)
    if mode in ('page', 'plain'):
        rot = _osd_rotation(im)
        if rot:
            im = _rotate(im, rot)
    cw, ch = A4_PX
    if im.shape[1] > im.shape[0] and mode in ('page', 'plain'):
        cw, ch = ch, cw  # a landscape page stays landscape
    margin = 0.05 if mode in ('card', 'plain') else 0.0
    h, w = im.shape[:2]
    f = min(cw * (1 - 2 * margin) / w, ch * (1 - 2 * margin) / h)
    nw, nh = int(w * f), int(h * f)
    r = cv2.resize(im, (nw, nh), interpolation=cv2.INTER_AREA if f < 1 else cv2.INTER_LANCZOS4)
    page = np.full((ch, cw, 3), 255, np.uint8)
    x = (cw - nw) // 2
    y = int(ch * margin) if mode in ('card', 'plain') else (ch - nh) // 2
    page[y:y + nh, x:x + nw] = r
    return page, mode


def sf_images_to_pdf(pages):
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas
    from PIL import Image
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    for pg in pages:
        h, w = pg.shape[:2]
        ok, jpg = cv2.imencode('.jpg', pg, [cv2.IMWRITE_JPEG_QUALITY, 92])
        pw, ph = (595.2756, 841.8898) if h >= w else (841.8898, 595.2756)
        c.setPageSize((pw, ph))
        c.drawImage(ImageReader(io.BytesIO(jpg.tobytes())), 0, 0, pw, ph)
        c.showPage()
    c.save()
    return buf.getvalue()


def _decode(raw):
    from PIL import Image, ImageOps
    im = Image.open(io.BytesIO(raw))
    im = ImageOps.exif_transpose(im).convert('RGB')
    return cv2.cvtColor(np.array(im), cv2.COLOR_RGB2BGR)


def _pdf_photos(raw):
    """Each page of a scanned PDF as a picture, as it looks when opened (None when it has none)."""
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, 'in.pdf')
        open(p, 'wb').write(raw)
        chk = subprocess.run(['pdfimages', '-list', p], capture_output=True, text=True, timeout=60).stdout.splitlines()[2:]
        if not chk:
            return None
        subprocess.run(['pdftoppm', '-r', '300', '-l', '10', '-png', p, os.path.join(d, 'pg')], capture_output=True, timeout=300)
        ims = []
        for f in sorted(x for x in os.listdir(d) if x.startswith('pg-')):
            im = cv2.imread(os.path.join(d, f))
            if im is not None:
                ims.append(im)
    return ims or None


def sf_has_text_layer(raw):
    try:
        from PyPDF2 import PdfFileReader
        r = PdfFileReader(io.BytesIO(raw), strict=False)
        t = ''.join((r.getPage(i).extractText() or '') for i in range(min(r.getNumPages(), 3)))
        return len(re.sub(r'\s', '', t)) >= 80
    except Exception:
        return False


def sf_scan_clean(raw):
    """Raw file bytes (photo or PDF) -> (clean PDF bytes, note). Text PDFs and failures come back unchanged (None, note)."""
    if cv2 is None:
        return None, 'scanner unavailable'
    if raw[:4] == b'%PDF':
        if sf_has_text_layer(raw):
            return None, 'text pdf'
        ims = _pdf_photos(raw)
        if not ims:
            return None, 'no photo in pdf'
    else:
        ims = [_decode(raw)]
    pages = []
    for im in ims[:10]:
        pg, _mode = sf_scan_image(im, rendered=raw[:4] == b'%PDF')
        pages.append(pg)
    return sf_images_to_pdf(pages), 'cleaned %d page(s)' % len(pages)


class SimplyFleetDocumentScan(models.Model):
    _inherit = 'simply.fleet.document'

    @api.model
    def sf_prepare_document(self, data, file_name, name_id):
        """Upload step: turn a photo into a clean A4 PDF (white background, straight).

        Returns {'error': text} to refuse, or {'file_data': base64, 'file_name': name, 'note': text}.
        """
        raw = base64.b64decode(data)
        is_pdf = raw[:4] == b'%PDF'
        if not is_pdf:
            try:
                _decode(raw)
            except Exception:
                return {'error': _('This file could not be read as a picture or a PDF. Please upload a PDF or a JPG/PNG photo.')}
        # Too small to ever be clear: refuse before spending time on it.
        problem = self._sf_file_quality_problem(data)
        if problem:
            return {'error': problem}
        pdf, note = sf_scan_clean(raw) if not (is_pdf and sf_has_text_layer(raw)) else (None, 'text pdf')
        if pdf is None and not is_pdf:
            return {'error': _('This photo could not be turned into a clean page. Please photograph the document flat, '
                               'in good light, on a plain background - or upload a PDF.')}
        out = base64.b64encode(pdf).decode() if pdf else data
        name = re.sub(r'\.[A-Za-z0-9]+$', '', file_name or 'document') + '.pdf'
        problem = self._sf_recognition_problem(out, name_id)
        if problem:
            return {'error': problem}
        return {'file_data': out, 'file_name': name, 'note': note}

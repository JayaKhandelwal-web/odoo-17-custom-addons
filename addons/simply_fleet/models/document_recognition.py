import base64
import io
import logging
import os
import re
import shutil
import subprocess
import tempfile

from odoo import _, api, models
from odoo.exceptions import ValidationError

_logger = logging.getLogger(__name__)

# What each kind of document is recognised by: phrases that appear on that
# document and not (as a phrase) on the others. A Vahan screenshot, for example,
# mentions "Insurance valid upto" and "Permit valid upto", so those are NOT used.
_SIGNS = {
    # (phrase, weight): a document's own title / form wording counts 3, supporting words 1.
    'insurance': [(r'insurance company', 3), (r'policy no', 3), (r'package policy', 3), (r'certificate of insurance', 3),
                  (r'policy schedule', 3), (r'period of insurance', 3), (r'policy period', 1), (r'insured', 1),
                  (r'premium', 1), (r'irda', 1)],
    'rc': [(r'registration certificate', 3), (r'certificate of registration', 3), (r'date of regn', 3),
           (r'form 23', 3), (r'regn\.? ?no', 1), (r'engine/motor no', 1), (r'chassis no', 1)],
    'fitness': [(r'certificate of fitness', 3), (r'form 38', 3), (r'fitness certificate', 3), (r'form 39', 1)],
    'permit': [(r'fresh permit', 3), (r'permit details', 3), (r'online permit', 3), (r'temporary permit', 3),
               (r'permit no', 3), (r'national permit', 3), (r'tourist permit', 3), (r'authori[sz]ation certificate', 3),
               (r'permit holder', 1), (r'permit number', 1)],
    'puc': [(r'pollution under control', 3), (r'puc certificate', 3), (r'emission test', 1)],
    'particulars': [(r'vehicle search', 3), (r'vehicle particulars', 3), (r'create virtual rc', 3),
                    (r'impounded', 1), (r'vehicle details', 1)],
}
_LABEL = {
    'insurance': 'an insurance policy', 'rc': 'an RC (registration certificate)', 'fitness': 'a fitness certificate',
    'permit': 'a permit', 'puc': 'a PUC (pollution) certificate', 'particulars': 'a Vahan vehicle-details print-out / screenshot',
}


def sf_kind_of_name(name):
    """Which kind of document a document *name* stands for (None: not a name we can check)."""
    n = (name or '').lower()
    if 'insur' in n:
        return 'insurance'
    if re.search(r'\brc\b|registration', n):
        return 'rc'
    if 'fitness' in n:
        return 'fitness'
    if 'permit' in n:
        return 'permit'
    if 'puc' in n or 'pollution' in n:
        return 'puc'
    if 'particular' in n:
        return 'particulars'
    return None


# A document of this kind may also legitimately be one of these.
_ALSO_OK = {'particulars': {'rc'}}


def sf_detect_kind(text):
    """(kind, score) of the clearest kind of document the text looks like, or (None, 0)."""
    t = (text or '').lower()
    scores = {k: sum(w * len(re.findall(p, t)) for p, w in pats) for k, pats in _SIGNS.items()}
    ranked = sorted(scores.items(), key=lambda kv: -kv[1])
    (best, s1), (_second, s2) = ranked[0], ranked[1]
    if s1 >= 3 and s1 >= 2 * max(s2, 1):
        return best, s1
    return None, s1


def sf_mismatch_message(name, text):
    """Plain-language problem if the text clearly is another kind of document than
    `name` says; False when it matches or cannot be told."""
    want = sf_kind_of_name(name)
    if not want:
        return False
    found, _score = sf_detect_kind(text)
    if not found or found == want or found in _ALSO_OK.get(want, ()):
        return False
    return _('The document name is "%(name)s", but the file looks like %(found)s. '
             'Choose the right document name, or upload the right file.',
             name=name, found=_LABEL[found])


def _words(t):
    return len(re.findall(r'[a-z]{4,}', (t or '').lower()))


def sf_read_text(raw):
    """Text of an uploaded PDF or picture, read on this server. Returns '' when it
    cannot be read (never raises)."""
    try:
        text = ''
        tmp = tempfile.mkdtemp()
        try:
            if raw.lstrip().startswith(b'%PDF'):
                try:
                    from PyPDF2 import PdfFileReader
                    reader = PdfFileReader(io.BytesIO(raw), strict=False)
                    if not reader.isEncrypted:
                        for i in range(min(reader.getNumPages(), 3)):
                            text += reader.getPage(i).extractText() or ''
                except Exception:
                    pass
                if len(text.strip()) >= 80:
                    return text
                if not (shutil.which('pdftoppm') and shutil.which('tesseract')):
                    return text
                pdf = os.path.join(tmp, 'in.pdf')
                with open(pdf, 'wb') as fh:
                    fh.write(raw)
                subprocess.run(['pdftoppm', '-r', '130', '-l', '2', '-png', pdf, os.path.join(tmp, 'p')],
                               capture_output=True, timeout=60)
                pages = sorted(f for f in os.listdir(tmp) if f.endswith('.png'))
            else:
                if not shutil.which('tesseract'):
                    return ''
                from PIL import Image
                path = os.path.join(tmp, 'p-1.png')
                Image.open(io.BytesIO(raw)).convert('RGB').save(path)
                pages = ['p-1.png']
            for name in pages[:2]:
                best, bw = '', -1
                path = os.path.join(tmp, name)
                for rot in (0, 90, 270, 180):
                    p = path
                    if rot:
                        from PIL import Image
                        p = os.path.join(tmp, 'r%s_%s' % (rot, name))
                        Image.open(path).rotate(-rot, expand=True).save(p)
                    out = subprocess.run(['tesseract', p, '-', '-l', 'eng'], capture_output=True,
                                         text=True, timeout=90).stdout
                    w = _words(out)
                    if w > bw:
                        best, bw = out, w
                    if bw >= 60:
                        break
                text += '\n' + best
            return text
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    except Exception:
        _logger.debug('sf_read_text failed', exc_info=True)
        return ''


class SimplyFleetDocumentRecognition(models.Model):
    _inherit = 'simply.fleet.document'

    @api.model
    def _sf_recognition_problem(self, data, name_id):
        """Problem text when the file clearly is not the kind of document that the
        chosen name says (e.g. an RC card uploaded as "Insurance"); else False."""
        if not data or not name_id:
            return False
        name = self.env['simply.fleet.document.name'].sudo().browse(name_id).name
        if not sf_kind_of_name(name):
            return False
        raw = base64.b64decode(data) if isinstance(data, (str, bytes)) else b''
        return sf_mismatch_message(name, sf_read_text(raw)) or False

    @api.model
    def sf_check_document(self, data, name_id):
        """Called by the vehicle form after a file or a document name is chosen."""
        return (self._sf_file_quality_problem(data) or self._sf_recognition_problem(data, name_id)) or False

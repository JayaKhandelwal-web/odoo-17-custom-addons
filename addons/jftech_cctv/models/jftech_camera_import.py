import re

from odoo import fields, models, _
from odoo.exceptions import AccessError, UserError

SERIAL_RE = re.compile(r'^[0-9a-fA-F]{16}$')


class JftechCameraImport(models.TransientModel):
    _name = 'jftech.camera.import'
    _description = 'Pre-register cameras by serial number'

    lines = fields.Text(string='Serial numbers', required=True,
                        help='One camera per line. Optionally add a name after a comma: 8f964e76f74056a4, Bus 12 front')
    result = fields.Text(readonly=True)
    state = fields.Selection([('draft', 'Draft'), ('done', 'Done')], default='draft')

    def _parse(self):
        """Serial numbers may be separated by new lines, commas, semicolons, tabs or spaces.
        A line with exactly one serial may carry a name: "8f964e76f74056a4, Bus 12 front"."""
        rows, errors, seen = [], [], set()
        for n, raw in enumerate((self.lines or '').splitlines(), 1):
            raw = raw.strip()
            if not raw:
                continue
            found = re.findall(r'(?<![0-9A-Za-z])[0-9a-fA-F]{16}(?![0-9A-Za-z])', raw)
            if not found:
                errors.append(_('Line %(n)s: no valid serial found in "%(raw)s" (a serial is 16 characters, 0-9 and a-f).', n=n, raw=raw))
                continue
            rest = raw
            for sn in found:
                rest = rest.replace(sn, ' ')
            rest = re.sub(r'^[\s,;:\t-]+|[\s,;:\t-]+$', '', re.sub(r'[,;\t]+', ' ', rest)).strip()
            if len(found) > 1 and rest:
                # several serials plus other text: anything that looks like a mistyped serial is an error
                bad = [t for t in re.split(r'[^0-9A-Za-z]+', rest) if len(t) >= 10 and t.isalnum()]
                if bad:
                    errors.append(_('Line %(n)s: "%(t)s" is not a valid serial (16 characters, 0-9 and a-f).', n=n, t=bad[0]))
                    continue
            name = rest if len(found) == 1 and rest else None
            if len(found) == 1 and rest and re.fullmatch(r'[0-9A-Za-z]{10,}', rest):
                errors.append(_('Line %(n)s: "%(t)s" looks like a serial but is not valid (16 characters, 0-9 and a-f).', n=n, t=rest))
                continue
            for sn in found:
                sn = sn.lower()
                if sn in seen:
                    errors.append(_('Line %(n)s: %(sn)s is listed twice.', n=n, sn=sn))
                else:
                    seen.add(sn)
                    rows.append((sn, name))
        return rows, errors

    def action_register(self):
        self.ensure_one()
        if not self.env.user.has_group('jftech_cctv.group_jftech_cctv_manager'):
            raise AccessError(_('Only CCTV managers can register cameras.'))
        rows, errors = self._parse()
        if errors:
            raise UserError('\n'.join(errors) + '\n\n' + _('Nothing was registered. Fix the lines above and try again.'))
        if not rows:
            raise UserError(_('Enter at least one serial number.'))
        if len(rows) > 100:
            raise UserError(_('Please register at most 100 cameras at a time.'))
        out = []
        Pairing = self.env['jftech.pairing']
        for sn, name in rows:
            existing = self.env['jftech.camera'].sudo().with_context(active_test=False).search([('serial_number', '=', sn)], limit=1)
            res = Pairing._bind_and_create(sn, 'admin', '', name)
            if res['status'] == 'done':
                out.append(('%s  OK    %s' % (sn, _('already in Odoo') if existing else _('registered and added to Odoo'))))
            else:
                out.append('%s  FAILED  %s' % (sn, res.get('message')))
        self.write({'result': '\n'.join(out), 'state': 'done'})
        return {'type': 'ir.actions.act_window', 'res_model': self._name, 'res_id': self.id,
                'view_mode': 'form', 'target': 'new'}

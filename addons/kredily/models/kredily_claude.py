import json
import logging

import requests

from odoo import api, models

_logger = logging.getLogger(__name__)

API_URL = 'https://api.anthropic.com/v1/messages'
DEFAULT_MODEL = 'claude-sonnet-5-5'

SYSTEM_PROMPT = (
    "You are KAI, an HR and payroll analyst inside Kredily for an Indian company. "
    "Given a JSON snapshot of company metrics, write ONE short CEO insight "
    "(max 40 words, plain text, no markdown). Mention the most important number "
    "changes, one risk or pending item, and use the rupee symbol for money. "
    "Use only the data provided. Do not invent figures."
)


class KredilyClaude(models.AbstractModel):
    _name = 'kredily.claude'
    _description = 'Kredily Claude (Anthropic) integration'

    @api.model
    def _config(self):
        icp = self.env['ir.config_parameter'].sudo()
        return {
            'key': (icp.get_param('kredily.anthropic_api_key') or '').strip(),
            'model': (icp.get_param('kredily.anthropic_model') or DEFAULT_MODEL).strip(),
        }

    @api.model
    def ask(self, system, user_text, max_tokens=300):
        """Call the Anthropic Messages API. Returns (text, error)."""
        cfg = self._config()
        if not cfg['key']:
            return None, 'not_configured'
        resp = None
        try:
            resp = requests.post(
                API_URL,
                headers={
                    'x-api-key': cfg['key'],
                    'anthropic-version': '2023-06-01',
                    'content-type': 'application/json',
                },
                json={
                    'model': cfg['model'],
                    'max_tokens': max_tokens,
                    'system': system,
                    'messages': [{'role': 'user', 'content': user_text}],
                },
                timeout=30,
            )
            resp.raise_for_status()
            blocks = resp.json().get('content') or []
            text = ''.join(b.get('text', '') for b in blocks if b.get('type') == 'text').strip()
            return text, None
        except Exception as exc:
            body = (resp.text or '')[:300] if resp is not None else ''
            _logger.warning('Claude API call failed: %s | response: %s', exc, body)
            return None, 'api_error'

    @api.model
    def chat(self, system, messages, tools, max_tokens=900):
        """One Messages API call with tool definitions. Returns (response_json, error)."""
        cfg = self._config()
        if not cfg['key']:
            return None, 'not_configured'
        resp = None
        try:
            resp = requests.post(
                API_URL,
                headers={
                    'x-api-key': cfg['key'],
                    'anthropic-version': '2023-06-01',
                    'content-type': 'application/json',
                },
                json={
                    'model': cfg['model'],
                    'max_tokens': max_tokens,
                    'system': system,
                    'messages': messages,
                    'tools': tools,
                },
                timeout=60,
            )
            resp.raise_for_status()
            return resp.json(), None
        except Exception as exc:
            body = (resp.text or '')[:300] if resp is not None else ''
            _logger.warning('Claude chat call failed: %s | response: %s', exc, body)
            return None, 'api_error'

    @api.model
    def ceo_insight(self, metrics):
        """metrics: small dict of dashboard numbers. Cached per day+metrics."""
        payload = json.dumps(metrics, sort_keys=True, default=str)
        icp = self.env['ir.config_parameter'].sudo()
        cache_key = 'kredily.ai_insight_cache'
        try:
            cached = json.loads(icp.get_param(cache_key) or '{}')
        except ValueError:
            cached = {}
        if cached.get('payload') == payload and cached.get('text'):
            return {'text': cached['text'], 'cached': True}
        text, err = self.ask(SYSTEM_PROMPT, payload)
        if err:
            return {'error': err}
        icp.set_param(cache_key, json.dumps({'payload': payload, 'text': text}))
        return {'text': text}

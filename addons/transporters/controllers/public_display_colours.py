import html
import re

from odoo import http
from odoo.http import request

HEX_RE = re.compile(r'^#[0-9a-fA-F]{6}$')

PAGE = """<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Public display colours preview</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/font-awesome@4.7.0/css/font-awesome.min.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@3.4.1/dist/css/bootstrap.min.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootswatch@3.4.1/cosmo/bootstrap.min.css">
<style>
.btn {{ margin-bottom: 5px; }}
.page-header {{ margin-top: 10px; }}
body {{ background-color: {background}; color: {text}; }}
.btn-primary {{ color: #ffffff; border-color: {buttons}; background-color: {buttons}; }}
.panel-primary {{ border-color: {borders}; }}
.panel-primary > .panel-heading {{ color: {titles}; border-color: {borders}; background-color: {buttons}; }}
</style>
</head>
<body>
<div class="container">
  <div class="bs-docs-section">
    <div class="page-header" style="margin-top: 0px;">
      <div class="row"><div class="col-xs-12"><h1 id="Panels">Panels</h1></div></div>
    </div>
    <div class="row">
      <div class="col-xs-12">
        <div class="bs-component">
          <div class="panel panel-primary">
            <div class="panel-heading"><h3 class="panel-title">Panel primary</h3></div>
            <div class="panel-body">Panel content</div>
          </div>
        </div>
      </div>
    </div>
  </div>
  <div class="bs-docs-section">
    <div class="page-header">
      <div class="row"><div class="col-xs-12"><h1 id="buttons">Buttons</h1></div></div>
    </div>
    <div class="row">
      <div class="col-xs-12">
        <a href="javascript:;" class="btn btn-primary btn-xs">Mini</a> <br>
        <a href="javascript:;" class="btn btn-primary btn-sm">Small</a> <br>
        <a href="javascript:;" class="btn btn-primary">Medium</a> <br>
        <a href="javascript:;" class="btn btn-primary btn-lg">Large</a>
      </div>
    </div>
  </div>
  <div class="bs-docs-section">
    <div class="page-header">
      <div class="row"><div class="col-xs-12"><h1 id="typography">Typography</h1></div></div>
    </div>
    <div class="row">
      <div class="col-xs-12">
        <h1 style="margin-top: 0px;">Heading 1</h1>
        <p class="lead">Vivamus sagittis lacus vel augue laoreet rutrum faucibus dolor auctor.</p>
      </div>
      <div class="col-xs-12">
        <h2>Example body text</h2>
        <p>Nullam quis risus eget <a href="#">urna mollis ornare</a> vel eu leo. Cum sociis natoque penatibus et magnis dis parturient montes, nascetur ridiculus mus. Nullam id dolor id nibh ultricies vehicula. </p>
        <p><small>This line of text is meant to be treated as fine print.</small></p>
        <p>The following snippet of text is <strong>rendered as bold text</strong>.</p>
        <p>The following snippet of text is <em>rendered as italicized text</em>.</p>
        <p>An abbreviation of the word attribute is <abbr title="attribute">attr</abbr>.</p>
      </div>
    </div>
  </div>
</div>
</body>
</html>
"""


class TransportersPublicDisplayColours(http.Controller):

    @http.route('/settings/public-display-colours', type='http', auth='user', methods=['GET'])
    def public_display_colours(self, **kw):
        defaults = {
            'background': '#ffffff',
            'text': '#333333',
            'titles': '#ffffff',
            'borders': '#2780e3',
            'buttons': '#2780e3',
        }
        params = {
            'background': kw.get('backgroundColour'),
            'text': kw.get('textColour'),
            'titles': kw.get('colourPickers_titles'),
            'borders': kw.get('colourPickers_borders'),
            'buttons': kw.get('colourPickers_buttons'),
        }
        values = {
            key: html.escape(params[key]) if params[key] and HEX_RE.match(params[key]) else defaults[key]
            for key in defaults
        }
        return request.make_response(
            PAGE.format(**values),
            headers=[
                ('Content-Type', 'text/html; charset=utf-8'),
                ('Cache-Control', 'no-store'),
            ],
        )

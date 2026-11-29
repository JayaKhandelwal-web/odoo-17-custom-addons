{
    'name': 'JFtech Camera Integration',
    'version': '17.0.1.0.0',
    'category': 'Tools',
    'summary': 'Connect a JFtech (Zhejiang JAIFY / iCSee) Open Platform account to Odoo: cameras, live view, snapshots and events',
    'description': """
JFtech Camera Integration
==========================

Connects Odoo to a JFtech (Zhejiang JAIFY / iCSee) **Application Open
Platform** account (OpenAPI v3) so cameras already registered there can be
viewed and monitored from Odoo. Built against the public developer docs at
docs.jftech.com.

Setup
-----
1. On https://auth.jftech.com sign in, then create a "Cloud-to-Cloud"
   Application under Application Management. Open its details page for the
   **UUID**, **AppKey**, **AppSecret** and **moveCard** values.
2. In Odoo go to **Settings -> JFtech Camera** and fill in the API Region
   (where your devices are registered - most India/APAC accounts use
   "Asia") and those four values.
3. Under **JFtech Cameras -> Cameras**, add a camera with its **Device
   Serial Number (sn)**. The device must already be bound to your
   application/account (via the JFtech app's pairing flow) - Odoo cannot
   discover devices on its own, since the OpenAPI has no "list my devices"
   endpoint, only per-device lookups by serial.
4. From Settings, click **Test Connection** (needs at least one camera
   added first).
5. On a camera, use **Refresh Status**, **Refresh Snapshot** and **Open
   Live View**. Use **Subscribe to Alarms** to have JFtech push motion/alarm
   events to this Odoo instance's `/jftech/webhook` endpoint - this only
   works if Odoo is reachable from the internet at its configured
   `web.base.url`, so it will not work against a plain local/Docker
   instance without a tunnel or public URL.

What it does
------------
* Handles the per-device access token (valid 24h, auto-refreshed) and the
  signed-header authentication JFtech's OpenAPI requires.
* **Cameras**: online status, hardware version, a refreshable snapshot
  (billed by JFtech per capture), and a live stream URL.
* **Events**: records alarm pushes received at `/jftech/webhook` once a
  camera is subscribed - there is no polling/list endpoint for alarms.
* An hourly scheduled action (disabled by default) to refresh all cameras'
  status and snapshots.

Two things worth knowing: the Device Cloud Snapshot call is a paid JFtech
feature (see their pricing page), and the custom request-signature
algorithm was ported from JFtech's published Java/JS reference code but its
own worked example in the docs did not reproduce in testing - verify it
with the "Debug" tool on docs.jftech.com once you have an Application, and
flag it here if Test Connection fails with a signature error.
""",
    'author': 'Ferhat Muhamad',
    'website': 'https://github.com/ferhatmuhamad',
    'license': 'LGPL-3',
    'depends': ['base'],
    'data': [
        'security/ir.model.access.csv',
        'views/jftech_views.xml',
        'views/jftech_settings_views.xml',
        'data/ir_cron.xml',
    ],
    'installable': True,
    'application': True,
    'auto_install': False,
}

from .jftech_client import JFtechClient

# Region -> API endpoint, per JFtech's "Access Address" documentation.
REGION_ENDPOINTS = [
    ('api-cn.jftechws.com', 'China (Mainland only)'),
    ('api-as-th.jftechws.com', 'Asia - Thailand only'),
    ('api-as.jftechws.com', 'Asia (incl. India, SE Asia, HK, Macao, Taiwan, Oceania)'),
    ('api-eu.jftechws.com', 'Europe (excl. Russia) & Africa countries'),
    ('api-na.jftechws.com', 'North America'),
    ('api-sa.jftechws.com', 'South America'),
    ('api-ru.jftechws.com', 'Russia'),
    ('api-oc.jftechws.com', 'Oceania'),
    ('api-af.jftechws.com', 'Africa'),
]
DEFAULT_REGION = 'api-as.jftechws.com'

# A device interface access token is valid 24h; refresh a bit earlier.
TOKEN_CACHE_SECONDS = 23 * 3600


def get_client(env):
    icp = env['ir.config_parameter'].sudo()
    region = icp.get_param('fm_jftech_camera.region') or DEFAULT_REGION
    move_card = icp.get_param('fm_jftech_camera.move_card')
    return JFtechClient(
        base_url=f"https://{region}",
        uuid=icp.get_param('fm_jftech_camera.uuid'),
        app_key=icp.get_param('fm_jftech_camera.app_key'),
        app_secret=icp.get_param('fm_jftech_camera.app_secret'),
        move_card=int(move_card) if move_card else 0,
    )

import re

filepath = "/mnt/extra-addons/addons/kredily/static/src/xml/kredily_dashboard_v2.xml"
with open(filepath, 'r', encoding='utf-8') as f:
    content = f.read()

# Remove inline styles from kd-launcher-icon
content = re.sub(
    r'(<div class="kd-launcher-icon [^"]+") style="background: transparent !important; box-shadow: none !important;">',
    r'\1>',
    content
)

# Remove inline styles from img and just leave class kd-launcher-img
content = re.sub(
    r'(<img src="/kredily/static/src/img/icon_[^"]+\.png") style="width: 100%; height: 100%; object-fit: contain; border-radius: 12px;"/>',
    r'\1 class="kd-launcher-img"/>',
    content
)

with open(filepath, 'w', encoding='utf-8') as f:
    f.write(content)
print("Removed inline styles from XML")

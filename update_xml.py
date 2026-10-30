import re

filepath = "/mnt/extra-addons/addons/kredily/static/src/xml/kredily_dashboard_v2.xml"
with open(filepath, 'r', encoding='utf-8') as f:
    content = f.read()

mapping = {
    'setup-icon': 'setup',
    'attendance-icon': 'attendance',
    'leave-icon': 'leave',
    'payroll-icon': 'payroll',
    'directory-icon': 'directory',
    'konnect-icon': 'konnect',
    'idcard-icon': 'id_card',
    'letter-icon': 'letter_ai',
    'insurance-icon': 'insurance',
    'pms-icon': 'pms',
    'expense-icon': 'expense',
    'support-icon': 'support'
}

for cls, img_name in mapping.items():
    pattern = r'(<div class="kd-launcher-icon ' + cls + r'">).*?(</div>)'
    def repl(match):
        badge = ""
        badge_match = re.search(r'(<span class="kd-launcher-badge[^>]*>.*?</span>)', match.group(0))
        if badge_match:
            badge = badge_match.group(1)
        new_div = f'<div class="kd-launcher-icon {cls}" style="background: transparent !important; box-shadow: none !important;">'
        img = f'<img src="/kredily/static/src/img/icon_{img_name}.png" style="width: 100%; height: 100%; object-fit: contain; border-radius: 12px;"/>'
        return f'{new_div}{img}{badge}</div>'
    content = re.sub(pattern, repl, content, flags=re.DOTALL)

with open(filepath, 'w', encoding='utf-8') as f:
    f.write(content)
print("Updated kredily_dashboard_v2.xml")

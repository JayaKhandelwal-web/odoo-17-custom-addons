import os

addons_dir = "/mnt/extra-addons/simply_fleet/static/src/js"
form_file = os.path.join(addons_dir, "vehicle_form_ui.js")

with open(form_file, "r", encoding="utf-8") as f:
    form_content = f.read()

# The original file has hideProxy() then schedule()
# I injected the sidebar code between hideProxy() and schedule()
start_marker = "    function hideProxy() {\n        const p = document.getElementById(PROXY_ID);\n        if (p) p.style.display = 'none';\n    }"
end_marker = "    /* ── debounced trigger (OWL re-renders can fire many mutations) ───── */"

if start_marker in form_content and end_marker in form_content:
    parts_start = form_content.split(start_marker)
    parts_end = parts_start[1].split(end_marker)
    
    # Reconstruct the file without the injected code
    new_content = parts_start[0] + start_marker + "\n\n" + end_marker + parts_end[1]
    
    # Remove ensureSFSidebar() from schedule()
    new_content = new_content.replace("document.querySelector(REAL_SEL) ? syncProxy() : hideProxy();\n            ensureSFSidebar();", 
                                      "document.querySelector(REAL_SEL) ? syncProxy() : hideProxy();")
                                      
    with open(form_file, "w", encoding="utf-8") as f:
        f.write(new_content)
    print("Reverted successfully!")
else:
    print("Markers not found!")

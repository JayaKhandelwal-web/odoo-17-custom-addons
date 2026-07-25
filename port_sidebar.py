import os

addons_dir = "/mnt/extra-addons/simply_fleet/static/src/js"
ui_file = os.path.join(addons_dir, "inspection_ui.js")
form_file = os.path.join(addons_dir, "vehicle_form_ui.js")

with open(ui_file, "r", encoding="utf-8") as f:
    lines = f.readlines()

# Extract lines 3838 to 4051 (0-indexed: 3837 to 4051)
sidebar_code = "".join(lines[3837:4051])

with open(form_file, "r", encoding="utf-8") as f:
    form_content = f.read()

if "ensureSFSidebar" not in form_content:
    # Inject sidebar code before the schedule function
    parts = form_content.split("/* ── debounced trigger (OWL re-renders can fire many mutations) ───── */")
    new_content = parts[0] + sidebar_code + "\n\n    /* ── debounced trigger (OWL re-renders can fire many mutations) ───── */" + parts[1]
    
    # Add ensureSFSidebar() call inside schedule function
    new_content = new_content.replace("document.querySelector(REAL_SEL) ? syncProxy() : hideProxy();", 
                                      "document.querySelector(REAL_SEL) ? syncProxy() : hideProxy();\n            ensureSFSidebar();")
                                      
    with open(form_file, "w", encoding="utf-8") as f:
        f.write(new_content)
    print("Injected successfully!")
else:
    print("Already injected!")

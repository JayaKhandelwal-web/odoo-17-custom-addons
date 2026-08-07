from PIL import Image

def slice_icons(img_path):
    img = Image.open(img_path)
    w, h = img.size
    cell_w = w / 5
    cell_h = h / 3
    
    keys = [
        ["setup", "attendance", "leave", "payroll", "directory"],
        ["konnect", "id_card", "letter_ai", "insurance", "pms"],
        ["expense", "support", None, None, None]
    ]
    
    for r in range(3):
        for c in range(5):
            key = keys[r][c]
            if not key: continue
            
            # center of cell top part
            cx = int(c * cell_w + cell_w / 2)
            cy = int(r * cell_h + cell_h * 0.40) # 40% from top
            
            # crop 86x86
            box = (cx - 43, cy - 43, cx + 43, cy + 43)
            icon = img.crop(box)
            icon.save(f'/mnt/extra-addons/kredily/static/src/img/icon_{key}.png')

slice_icons('/mnt/extra-addons/kredily/static/src/img/sprite.png')

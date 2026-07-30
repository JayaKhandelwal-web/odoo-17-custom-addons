from PIL import Image

def get_bounding_boxes(img_path):
    img = Image.open(img_path).convert('L')
    pixels = img.load()
    w, h = img.size
    boxes = []
    for r in range(3):
        for c in range(5):
            x0 = c * w // 5
            x1 = (c + 1) * w // 5
            y0 = r * h // 3
            y1 = (r + 1) * h // 3
            
            min_x, max_x, min_y, max_y = x1, x0, y1, y0
            for y in range(y0, y1):
                for x in range(x0, x1):
                    if pixels[x, y] < 250: # not white
                        if x < min_x: min_x = x
                        if x > max_x: max_x = x
                        if y < min_y: min_y = y
                        if y > max_y: max_y = y
            if min_x <= max_x and min_y <= max_y:
                boxes.append(((min_x, min_y, max_x+1, max_y+1), (r, c)))
    return boxes

boxes = get_bounding_boxes('/mnt/extra-addons/kredily/static/src/img/sprite.png')
for b, (r, c) in boxes:
    print(f"Row {r} Col {c}: {b}")

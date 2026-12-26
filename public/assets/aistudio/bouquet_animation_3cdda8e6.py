"""
Bouquet animation - inspired by the supplied reference video.
Output: bouquet_animation.mp4
Install:
    pip install pillow numpy imageio imageio-ffmpeg
Run:
    python bouquet_animation.py
"""

import math
import random
import numpy as np
import imageio.v2 as imageio
from PIL import Image, ImageDraw, ImageFilter

W, H = 576, 1024
FPS, DURATION = 30, 15
FRAMES = FPS * DURATION
SCALE = 2                       # supersampling for smoother edges
OUT = "bouquet_animation.mp4"

random.seed(17)

# Flower-head layout: (x, y, size). Coordinates are relative to the canvas.
FLOWERS = [
    (288, 330, 1.00), (235, 365, .91), (342, 360, .94),
    (190, 405, .82), (285, 405, .96), (385, 405, .82),
    (220, 455, .79), (285, 460, .88), (350, 455, .80),
    (250, 510, .72), (320, 510, .74),
    (165, 465, .67), (410, 465, .67),
    (205, 320, .66), (370, 320, .66),
    (260, 285, .65), (320, 285, .65),
]

def ease(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)

def xy(v):
    return int(v * SCALE)

def make_background():
    y, x = np.mgrid[0:H*SCALE, 0:W*SCALE]
    # Deep black with a subtle warm spotlight behind the bouquet.
    cx, cy = W*SCALE * .50, H*SCALE * .42
    r = np.sqrt(((x-cx)/(W*SCALE*.64))**2 + ((y-cy)/(H*SCALE*.50))**2)
    glow = np.clip(1-r, 0, 1)**2
    arr = np.zeros((H*SCALE, W*SCALE, 3), dtype=np.uint8)
    arr[:, :, 0] = (5 + glow*19).astype(np.uint8)
    arr[:, :, 1] = (4 + glow*10).astype(np.uint8)
    arr[:, :, 2] = (6 + glow*8).astype(np.uint8)
    return Image.fromarray(arr, "RGB")

BACKGROUND = make_background()

def polygon(draw, pts, fill, outline=None, width=1):
    pts = [(xy(x), xy(y)) for x, y in pts]
    draw.polygon(pts, fill=fill)
    if outline:
        draw.line(pts + [pts[0]], fill=outline, width=xy(width), joint="curve")

def draw_leaf(draw, x1, y1, x2, y2, width, color=(36, 91, 54)):
    dx, dy = x2-x1, y2-y1
    length = max(1, math.hypot(dx, dy))
    nx, ny = -dy/length, dx/length
    pts = [
        (x1, y1),
        (x1+dx*.28+nx*width, y1+dy*.28+ny*width),
        (x1+dx*.72+nx*width*.55, y1+dy*.72+ny*width*.55),
        (x2, y2),
        (x1+dx*.62-nx*width*.6, y1+dy*.62-ny*width*.6),
        (x1+dx*.25-nx*width, y1+dy*.25-ny*width),
    ]
    polygon(draw, pts, color, (19, 57, 36), 1)
    draw.line([(xy(x1),xy(y1)), (xy(x2),xy(y2))],
              fill=(82, 126, 71), width=xy(1))

def draw_stem_and_leaves(draw, x, y, scale, reveal):
    base_y = 720
    tip_y = y + 38*scale
    end_y = base_y - (base_y-tip_y)*reveal
    draw.line([(xy(x),xy(base_y)), (xy(x-5*scale),xy(end_y))],
              fill=(39, 100, 58), width=xy(5*scale))
    # Leaves grow from the stem as the bouquet assembles.
    leaf_specs = [
        (x-2, 665, x-75*scale, 570, 22*scale),
        (x-2, 625, x+70*scale, 535, 19*scale),
        (x-3, 685, x+48*scale, 615, 15*scale),
    ]
    for lx, ly, ex, ey, wid in leaf_specs:
        if reveal > .38:
            local = ease((reveal-.38)/.48)
            ex2 = lx + (ex-lx)*local
            ey2 = ly + (ey-ly)*local
            draw_leaf(draw, lx, ly, ex2, ey2, wid*local)

def draw_tulip(im, cx, cy, size, reveal, seed):
    if reveal <= 0:
        return
    layer = Image.new("RGBA", im.size, (0,0,0,0))
    d = ImageDraw.Draw(layer)
    s = size * reveal
    # Stem from the paper opening to the flower head.
    d.line([(xy(cx),xy(720)), (xy(cx-3*s),xy(cy+28*s))],
           fill=(48, 111, 62, 255), width=xy(max(2,4*s)))
    # Tulip silhouette, built from overlapping curved-looking petal ellipses.
    # Darker outer petals give the head depth.
    bbox = [cx-29*s, cy-25*s, cx+29*s, cy+34*s]
    d.ellipse(tuple(xy(v) for v in bbox), fill=(132, 48, 67, 255))
    petals = [
        (cx-23*s, cy-23*s, cx+2*s, cy+31*s, (203, 91, 117,255)),
        (cx-8*s, cy-32*s, cx+19*s, cy+30*s, (236, 143, 160,255)),
        (cx+3*s, cy-24*s, cx+29*s, cy+31*s, (190, 72, 99,255)),
        (cx-14*s, cy-16*s, cx+14*s, cy+32*s, (225, 119, 142,255)),
    ]
    for box in petals:
        coords = tuple(xy(v) for v in box[:4])
        d.ellipse(coords, fill=box[4])
    # Soft highlight and a narrow petal crease.
    d.ellipse((xy(cx-9*s),xy(cy-22*s),xy(cx-1*s),xy(cy+12*s)),
              fill=(255, 190, 196, 115))
    d.arc((xy(cx-23*s),xy(cy-26*s),xy(cx+24*s),xy(cy+31*s)),
          195, 330, fill=(255, 184, 193, 170), width=xy(max(1,s*2)))
    layer = layer.filter(ImageFilter.GaussianBlur(xy(.35)))
    im.alpha_composite(layer)

def draw_wrapping(im, reveal):
    if reveal <= 0:
        return
    layer = Image.new("RGBA", im.size, (0,0,0,0))
    d = ImageDraw.Draw(layer)
    t = ease(reveal)
    # Two broad folded kraft-paper wings.
    left = [(286,690),(142,565),(165,735),(244,855),(286,880)]
    right = [(290,690),(434,565),(411,735),(332,855),(290,880)]
    def lerp_pts(points):
        return [(286+(x-286)*t, 690+(y-690)*t) for x,y in points]
    polygon(d, lerp_pts(left), (139,91,55,245), (191,139,91,255), 3)
    polygon(d, lerp_pts(right), (165,111,69,245), (211,158,105,255), 3)
    # Inner folds and paper creases.
    d.line([(xy(286),xy(704)),(xy(220),xy(823)),(xy(266),xy(866))],
           fill=(218,170,116,190), width=xy(3))
    d.line([(xy(291),xy(704)),(xy(355),xy(823)),(xy(310),xy(866))],
           fill=(94,59,39,190), width=xy(3))
    # Bottom gathered paper cone.
    polygon(d, [(247,820),(329,820),(311,930),(265,930)],
            (125,78,48,255), (191,133,84,255), 2)
    im.alpha_composite(layer)

def draw_bow(im, reveal):
    if reveal <= 0:
        return
    layer = Image.new("RGBA", im.size, (0,0,0,0))
    d = ImageDraw.Draw(layer)
    t = ease(reveal)
    # Satin ribbon loops and hanging tails.
    d.ellipse((xy(205),xy(820),xy(282),xy(868)), fill=(174,73,98,255),
              outline=(241,158,174,255), width=xy(3))
    d.ellipse((xy(294),xy(820),xy(371),xy(868)), fill=(195,91,116,255),
              outline=(247,174,185,255), width=xy(3))
    polygon(d, [(278,840),(240,915),(263,922),(294,851)],
            (207,105,128,255), (244,164,178,255), 2)
    polygon(d, [(298,842),(340,915),(317,924),(285,851)],
            (181,75,102,255), (241,157,176,255), 2)
    d.ellipse((xy(267),xy(826),xy(310),xy(866)), fill=(226,129,151,255),
              outline=(255,190,201,255), width=xy(3))
    d.ellipse((xy(279),xy(835),xy(298),xy(856)), fill=(157,59,85,255))
    # Satin highlights.
    d.arc((xy(211),xy(824),xy(277),xy(862)), 190, 300,
          fill=(255,196,205,230), width=xy(3))
    d.arc((xy(300),xy(824),xy(365),xy(862)), 220, 345,
          fill=(255,196,205,230), width=xy(3))
    im.alpha_composite(layer)

# Petals drift in front of and behind the bouquet.
PETALS = []
for _ in range(72):
    PETALS.append({
        "x": random.uniform(20, W-20),
        "y": random.uniform(-H, H),
        "speed": random.uniform(35, 105),
        "drift": random.uniform(-22, 22),
        "size": random.uniform(2.2, 5.5),
        "phase": random.uniform(0, math.tau),
        "pink": random.choice([(238,139,157),(201,91,117),(255,181,190)])
    })

def draw_petals(im, seconds, alpha=1.0):
    d = ImageDraw.Draw(im, "RGBA")
    for p in PETALS:
        y = (p["y"] + seconds*p["speed"]) % (H+100) - 50
        x = p["x"] + math.sin(seconds*1.8+p["phase"])*p["drift"]
        rot = seconds*2.3+p["phase"]
        r = p["size"]
        # Tiny rotated petal diamond/oval.
        pts = []
        for k in range(8):
            a = rot + k*math.tau/8
            rr = r*(1 if k%2==0 else .55)
            pts.append((xy(x+math.cos(a)*rr*1.7), xy(y+math.sin(a)*rr)))
        col = (*p["pink"], int(190*alpha))
        d.polygon(pts, fill=col)
        d.ellipse((xy(x-r*.55),xy(y-r*.3),xy(x+r*.55),xy(y+r*.3)),
                  fill=(255,205,210,int(80*alpha)))

def add_light_rays(im, seconds):
    overlay = Image.new("RGBA", im.size, (0,0,0,0))
    d = ImageDraw.Draw(overlay)
    # Very subtle warm diagonal shafts.
    for i in range(5):
        x = 80 + i*105 + math.sin(seconds*.25+i)*10
        d.polygon([(xy(x),0),(xy(x+10),0),(xy(x+220),xy(760)),
                   (xy(x+180),xy(760))], fill=(255,183,127,7))
    overlay = overlay.filter(ImageFilter.GaussianBlur(xy(22)))
    im.alpha_composite(overlay)

def render_frame(frame):
    sec = frame / FPS
    im = BACKGROUND.convert("RGBA").copy()
    add_light_rays(im, sec)

    # Early floating petals, then stems and leaves.
    draw_petals(im, sec, .60)

    stem_reveal = ease(sec / 3.0)
    # Spread the stems slightly so the bouquet has a fan shape.
    for i, (x,y,size) in enumerate(FLOWERS):
        spread_x = x + (x-288)*.08
        draw_stem_and_leaves(ImageDraw.Draw(im), spread_x, y, size, stem_reveal)

    # Flower heads open one after another.
    for i, (x,y,size) in enumerate(FLOWERS):
        start = 1.0 + i*.105
        r = ease((sec-start)/.65)
        if r > 0:
            draw_tulip(im, x, y, size, r, i)

    # Paper comes in after the flowers begin to gather.
    paper = ease((sec-2.1)/1.35)
    draw_wrapping(im, paper)
    bow = ease((sec-3.0)/1.0)
    draw_bow(im, bow)

    # A soft vignette focuses attention on the bouquet.
    draw_petals(im, sec+1.7, .92)

    # Gentle final shimmer / glow around the bouquet.
    if sec > 4:
        glow = Image.new("RGBA", im.size, (0,0,0,0))
        gd = ImageDraw.Draw(glow)
        pulse = (math.sin(sec*1.2)+1)/2
        gd.ellipse((xy(115),xy(225),xy(460),xy(900)),
                   outline=(255,188,151,int(9+8*pulse)), width=xy(10))
        glow = glow.filter(ImageFilter.GaussianBlur(xy(20)))
        im.alpha_composite(glow)

    # Downsample with high-quality antialiasing.
    im = im.convert("RGB").resize((W,H), Image.Resampling.LANCZOS)

    # Developer signature / subtle watermark.
    signature = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(signature)
    try:
        from PIL import ImageFont
        font = ImageFont.truetype("DejaVuSans.ttf", 20)
    except Exception:
        font = ImageFont.load_default()
    label = "Ahmed.dev"
    bbox = sd.textbbox((0, 0), label, font=font, stroke_width=1)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (W - tw) // 2
    ty = 972
    sd.text((tx, ty), label, font=font, fill=(245, 220, 210, 185),
            stroke_width=1, stroke_fill=(20, 10, 10, 150))
    im = Image.alpha_composite(im.convert("RGBA"), signature).convert("RGB")
    return np.asarray(im)

def main():
    print(f"Rendering {FRAMES} frames at {FPS} FPS...")
    writer = imageio.get_writer(
        OUT, fps=FPS, codec="libx264", quality=8,
        macro_block_size=1, pixelformat="yuv420p"
    )
    try:
        for frame in range(FRAMES):
            writer.append_data(render_frame(frame))
            if frame % 30 == 0:
                print(f"{frame}/{FRAMES}")
    finally:
        writer.close()
    print(f"Done: {OUT}")

if __name__ == "__main__":
    main()

from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 527

USERNAME = "ahm3d.dev"
FONT_NAMES = "jetbrainsmono,dejavusansmono,consolas,couriernew,monospace"

# ASCII mosaic & optical grading parameters
CHAR_SIZE = 5
LINE_HEIGHT = 0.90
BOLD = True
CELL_SAMPLES = (3, 5)
CELL_FILL = 0.64
BRIGHTNESS = 1.44
SHARPNESS = 0.88
GLOW_INTENSITY = 0.96
GLOW_TINT = 0.36
EDGE_CONTRAST, EDGE_SHARE = 0.08, 0.28
EDGE_FILL = 0.32
EDGE_LIGHT = 1.18
DARKEST_LETTER = 0.028

BLOOM_SCALE = 3
BLOOM_THRESHOLD = 0.24
BLOOM_CEILING = 1.72
BLOOM_RADII = (2.0, 5.5, 14.0)
BLOOM_GAINS = (0.48, 0.38, 0.26)
BLOOM_TINT = (0.94, 0.84, 1.00)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs
BG_M = 0
STREET_M = 1
SILH_M = 2
UMBRELLA_M = 3
RAIN_M = 4
WARM_M = 5

WORDS = {
    STREET_M: "wetglow",
    SILH_M: "closeembrace",
    UMBRELLA_M: "sheltercanopy",
    RAIN_M: "/|\\:",
    WARM_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette
TWILIGHT_BLUE = np.array([0.14, 0.20, 0.42], np.float32)
SOFT_VIOLET = np.array([0.64, 0.44, 0.92], np.float32)
WARM_ROSE = np.array([0.96, 0.52, 0.68], np.float32)
WARM_GOLD = np.array([1.00, 0.80, 0.46], np.float32)

SILH_DARK = np.array([0.11, 0.11, 0.18], np.float32)
UMBR_DEEP = np.array([0.24, 0.18, 0.42], np.float32)
UMBR_RIM = np.array([0.82, 0.72, 1.00], np.float32)
RAIN_COOL = np.array([0.52, 0.68, 0.96], np.float32)
PAVEMENT_BASE = np.array([0.07, 0.08, 0.16], np.float32)


def smoothstep(a: np.ndarray | float, b: np.ndarray | float, x: np.ndarray | float) -> np.ndarray | float:
    span = b - a
    safe_span = np.where(np.abs(span) < 1e-6, np.where(span < 0, -1e-6, 1e-6), span)
    t = np.clip((x - a) / safe_span, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def ease(a: float, b: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - a) / max(1e-6, b - a)))
    return t * t * (3.0 - 2.0 * t)


def mix(a: np.ndarray, b: np.ndarray, t: np.ndarray) -> np.ndarray:
    return a + (b - a) * t[..., None]


def box_blur(arr: np.ndarray, radius: int, axis: int) -> np.ndarray:
    if radius <= 0:
        return arr
    size = arr.shape[axis]
    width = 2 * radius + 1
    pad = [(0, 0)] * arr.ndim
    pad[axis] = (radius, radius)
    padded = np.pad(arr, pad, mode="edge")
    zero = [(0, 0)] * arr.ndim
    zero[axis] = (1, 0)
    total = np.cumsum(np.pad(padded, zero, mode="constant"), axis=axis, dtype=np.float32)
    high = np.take(total, np.arange(width, width + size, dtype=np.intp), axis=axis)
    low = np.take(total, np.arange(size, dtype=np.intp), axis=axis)
    return ((high - low) / width).astype(np.float32)


def soft_blur(arr: np.ndarray, radius: int) -> np.ndarray:
    out = arr
    for _ in range(2):
        out = box_blur(box_blur(out, radius, 0), radius, 1)
    return out


def capsule_mask(xx: np.ndarray, yy: np.ndarray, x1: float, y1: float, x2: float, y2: float, r1: float, r2: float | None = None) -> np.ndarray:
    if r2 is None:
        r2 = r1
    vx, vy = x2 - x1, y2 - y1
    len2 = max(1e-4, vx * vx + vy * vy)
    t = np.clip(((xx - x1) * vx + (yy - y1) * vy) / len2, 0.0, 1.0)
    px = x1 + t * vx
    py = y1 + t * vy
    rad = r1 + (r2 - r1) * t
    d = np.sqrt((xx - px) ** 2 + (yy - py) ** 2)
    return smoothstep(rad + 1.6, rad - 0.8, d)


def build_embrace_umbrella(w: int, h: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a glowing translucent dome umbrella sprite sheltering the embracing couple."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx - (w - 1) * 0.5) / max(1.0, (w - 1) * 0.48)
    ny = yy / max(1.0, h - 1)

    # Scalloped canopy dome profile
    dome_top = 0.08 + 0.34 * (nx ** 2)
    scallop = 0.045 * np.abs(np.cos(nx * math.pi * 2.5))
    dome_bot = 0.44 + scallop
    dome_m = (
        smoothstep(0.98, 0.90, np.abs(nx))
        * smoothstep(dome_top - 0.025, dome_top + 0.02, ny)
        * smoothstep(dome_bot + 0.025, dome_bot - 0.02, ny)
    )
    # Canopy ribs & luminous rain rim
    ribs = np.exp(-((np.sin(nx * math.pi * 2.5)) / 0.14) ** 2) * 0.25
    rim = smoothstep(dome_top + 0.10, dome_top, ny) + smoothstep(dome_bot - 0.06, dome_bot, ny)
    canopy_col = mix(UMBR_DEEP, SOFT_VIOLET, np.clip(0.28 + 0.45 * (1.0 - np.abs(nx)) + ribs, 0.0, 1.0))
    canopy_col = mix(canopy_col, UMBR_RIM, np.clip(rim * 0.72, 0.0, 1.0))
    # Subtle warm glow diffusing underneath canopy onto shelter air
    under = np.exp(-((nx / 0.75) ** 2)) * smoothstep(dome_bot - 0.04, dome_bot + 0.02, ny) * smoothstep(0.75, dome_bot, ny) * 0.28
    # Central handle shaft
    shaft = smoothstep(0.022, 0.010, np.abs(nx)) * smoothstep(0.02, 0.06, ny) * smoothstep(0.72, 0.68, ny)

    rgb = canopy_col * dome_m[..., None] + WARM_ROSE * under[..., None] + UMBR_RIM * (shaft * 0.85)[..., None]
    alpha = np.clip(np.maximum(dome_m, shaft * 0.9), 0.0, 1.0)
    mat = np.where(alpha > 0.28, UMBRELLA_M, BG_M).astype(np.uint8)
    return np.clip(rgb, 0.0, 1.45).astype(np.float32), alpha.astype(np.float32), mat


class Scene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.rng = np.random.default_rng(SEED)
        s = width / 420.0
        self.s = s
        self.cx = width * 0.5
        self.ground_y = height * 0.79

        self.umbrella_sprite = build_embrace_umbrella(int(184 * s), int(214 * s))
        self._build_backdrop()
        self._build_couple_sprite()

        # Steady slanted rain curtains streaming outside the umbrella shelter
        n_rain = 128
        self.rain_x = self.rng.uniform(-36.0, width + 36.0, n_rain).astype(np.float32)
        self.rain_y = self.rng.uniform(0.0, height, n_rain).astype(np.float32)
        self.rain_spd = self.rng.uniform(200.0, 340.0, n_rain).astype(np.float32)
        self.rain_len = self.rng.uniform(14.0, 26.0, n_rain).astype(np.float32) * s

        # Drops cascading off the left & right umbrella tips
        self.drip_ph = self.rng.uniform(0.0, 1.0, 18).astype(np.float32)
        self.drip_side = np.array([-1.0 if i % 2 == 0 else 1.0 for i in range(18)], np.float32)

        # Warm glowing mist motes floating inside the embrace aura
        n_mote = 28
        self.mote_x = self.rng.normal(self.cx, 36.0 * s, n_mote).astype(np.float32)
        self.mote_y = self.rng.uniform(self.ground_y - 175 * s, self.ground_y - 25 * s, n_mote).astype(np.float32)
        self.mote_ph = self.rng.uniform(0.0, TAU, n_mote).astype(np.float32)

        # Wet ground ripple rings
        n_rip = 12
        self.rip_x = self.rng.uniform(26.0, width - 26.0, n_rip).astype(np.float32)
        self.rip_y = self.rng.uniform(self.ground_y + 12 * s, height - 18 * s, n_rip).astype(np.float32)
        self.rip_ph = self.rng.uniform(0.0, TAU, n_rip).astype(np.float32)

    def _build_backdrop(self) -> None:
        h, w = self.height, self.width
        s = self.s
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

        # Dreamy twilight haze + warm rose-gold shelter halo around the embracing couple
        bg = TWILIGHT_BLUE * (0.36 * (1.0 - yy / h))[..., None]
        aura_d = np.sqrt(((xx - self.cx) / (112.0 * s)) ** 2 + ((yy - (self.ground_y - 102 * s)) / (134.0 * s)) ** 2)
        bg += (np.exp(-(aura_d * aura_d)) * 0.44)[..., None] * WARM_ROSE
        bg += (np.exp(-(aura_d * aura_d * 2.4)) * 0.30)[..., None] * WARM_GOLD

        # Soft dreamy bokeh streetlights across the rainy night background
        bokeh_specs = [
            (0.16, 0.36, 18, WARM_GOLD, 0.24),
            (0.84, 0.32, 22, WARM_ROSE, 0.22),
            (0.76, 0.56, 16, WARM_GOLD, 0.26),
            (0.24, 0.58, 14, SOFT_VIOLET, 0.26),
            (0.10, 0.64, 11, WARM_ROSE, 0.18),
            (0.91, 0.62, 12, WARM_GOLD, 0.18),
        ]
        for bx, by, br, col, amt in bokeh_specs:
            bd = np.sqrt((xx - bx * w) ** 2 + (yy - by * h) ** 2)
            bg += (smoothstep(br * s, br * s * 0.52, bd) * amt)[..., None] * col

        # Shimmering wet cobblestone ground reflecting warm shelter glow
        g_m = smoothstep(self.ground_y - 3.0, self.ground_y + 5.0, yy)
        ref_d = np.sqrt(((xx - self.cx) / (86.0 * s)) ** 2 + ((yy - (self.ground_y + 38 * s)) / (44.0 * s)) ** 2)
        ground_col = mix(PAVEMENT_BASE, WARM_ROSE * 0.55 + WARM_GOLD * 0.25, np.exp(-(ref_d * ref_d)) * 0.90)
        bg = bg * (1.0 - g_m[..., None]) + ground_col * g_m[..., None]

        self.backdrop = bg.astype(np.float32)
        self.base_mat = np.zeros((h, w), np.uint8)
        self.base_mat[g_m > 0.35] = STREET_M

    def _build_couple_sprite(self) -> None:
        s = self.s
        w = int(132 * s)
        h = int(206 * s)
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        cx = w * 0.5
        bot = h - 4 * s

        # Taller partner on the left leaning gently inward in an intimate embrace
        ml = np.zeros((h, w), np.float32)
        ml = np.maximum(ml, capsule_mask(xx, yy, cx - 22 * s, bot - 88 * s, cx - 24 * s, bot, 9.5 * s, 7.0 * s))
        ml = np.maximum(ml, capsule_mask(xx, yy, cx - 8 * s, bot - 88 * s, cx - 8 * s, bot, 9.5 * s, 7.0 * s))
        ml = np.maximum(ml, capsule_mask(xx, yy, cx - 15 * s, bot - 82 * s, cx - 9 * s, bot - 144 * s, 15.5 * s, 19.0 * s))
        # Protective arms wrapped firmly around her back & shoulder
        ml = np.maximum(ml, capsule_mask(xx, yy, cx - 22 * s, bot - 134 * s, cx + 14 * s, bot - 108 * s, 6.2 * s, 4.8 * s))
        # Head tilted gently against hers
        m_head = smoothstep(13.8 * s, 11.2 * s, np.sqrt((xx - (cx - 6 * s)) ** 2 + ((yy - (bot - 165 * s)) / 1.12) ** 2))
        ml = np.maximum(ml, m_head)

        # Shorter partner on the right nestled close against his chest in warm coat
        wr = np.zeros((h, w), np.float32)
        wr = np.maximum(wr, capsule_mask(xx, yy, cx + 6 * s, bot - 78 * s, cx + 5 * s, bot, 8.2 * s, 5.5 * s))
        wr = np.maximum(wr, capsule_mask(xx, yy, cx + 18 * s, bot - 78 * s, cx + 19 * s, bot, 8.2 * s, 5.5 * s))
        wr = np.maximum(wr, capsule_mask(xx, yy, cx + 12 * s, bot - 70 * s, cx + 6 * s, bot - 132 * s, 18.0 * s, 13.0 * s))
        # Her arms reaching warmly up around his neck and shoulders
        wr = np.maximum(wr, capsule_mask(xx, yy, cx + 14 * s, bot - 126 * s, cx - 12 * s, bot - 140 * s, 5.2 * s, 3.8 * s))
        w_head = smoothstep(12.6 * s, 10.2 * s, np.sqrt((xx - (cx + 8 * s)) ** 2 + ((yy - (bot - 150 * s)) / 1.1) ** 2))
        # Soft flowing hair draping down her back
        hair = capsule_mask(xx, yy, cx + 14 * s, bot - 146 * s, cx + 22 * s, bot - 116 * s, 8.0 * s, 5.5 * s)
        wr = np.maximum(wr, np.maximum(w_head, hair))

        mask = np.maximum(ml, wr)
        edge = smoothstep(0.16, 0.86, mask) * smoothstep(0.99, 0.32, mask)
        # Warm rose-gold backlit silhouette rim wrapping their embrace
        col = mix(SILH_DARK, WARM_ROSE, np.clip(edge * 1.45, 0.0, 1.0))
        col += (edge * 0.72)[..., None] * WARM_GOLD

        # Tiny glowing heart pulse nestled softly between their chests (animated in render)
        self.couple_rgb = np.clip(col, 0.0, 1.4).astype(np.float32)
        self.couple_a = mask.astype(np.float32)
        self.couple_mat = np.where(mask > 0.30, SILH_M, BG_M).astype(np.uint8)

    def _blit_sprite(self, canvas: np.ndarray, mat_buf: np.ndarray, rgb, alpha, mat, cx: float, cy: float, fade: float) -> None:
        if fade <= 0.01:
            return
        sh, sw = rgb.shape[:2]
        x0 = int(round(cx - sw * 0.5))
        y0 = int(round(cy - sh * 0.5))
        lx0, lx1 = max(0, x0), min(self.width, x0 + sw)
        ly0, ly1 = max(0, y0), min(self.height, y0 + sh)
        if lx0 >= lx1 or ly0 >= ly1:
            return
        sx0, sy0 = lx0 - x0, ly0 - y0
        sx1, sy1 = sx0 + (lx1 - lx0), sy0 + (ly1 - ly0)
        s_a = alpha[sy0:sy1, sx0:sx1] * np.float32(fade)
        s_rgb = rgb[sy0:sy1, sx0:sx1]
        s_m = mat[sy0:sy1, sx0:sx1]
        dst = canvas[ly0:ly1, lx0:lx1]
        dst[:] = dst * (1.0 - s_a[..., None]) + s_rgb * s_a[..., None]
        shown = (s_a > 0.28) & (s_m > 0)
        mat_buf[ly0:ly1, lx0:lx1][shown] = s_m[shown]

    def _draw_rain_and_glow(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float, umb_cx: float, umb_cy: float, fade: float) -> None:
        if fade <= 0.01:
            return
        s = self.s

        # Soft breathing warm heart-glow halo floating gently between them
        pulse = 0.65 + 0.35 * math.sin(t_sec * 1.9)
        hx, hy = self.cx, self.ground_y - 122 * s
        reach = math.ceil(16 * s)
        x0, x1 = max(0, int(hx) - reach), min(self.width, int(hx) + reach + 1)
        y0, y1 = max(0, int(hy) - reach), min(self.height, int(hy) + reach + 1)
        dx = np.arange(x0, x1, dtype=np.float32)[None, :] - hx
        dy = np.arange(y0, y1, dtype=np.float32)[:, None] - hy
        h_glow = (fade * pulse * 0.68 * np.exp(-(dx * dx + dy * dy) / (46.0 * s))).astype(np.float32)
        canvas[y0:y1, x0:x1] += h_glow[..., None] * WARM_ROSE

        # Floating warm dust motes sheltered beneath the umbrella
        for mx, my, ph in zip(self.mote_x, self.mote_y, self.mote_ph):
            tw = max(0.0, 0.38 + 0.62 * math.sin(t_sec * 1.8 + float(ph))) ** 1.6
            amt = float(tw * fade * 0.85)
            if amt < 0.08:
                continue
            ix = int(mx + math.sin(t_sec * 0.8 + float(ph)) * 6.0)
            iy = int(my + math.cos(t_sec * 0.6 + float(ph)) * 4.0)
            if 1 <= ix < self.width - 1 and 1 <= iy < self.height - 1:
                canvas[iy, ix] += amt * WARM_GOLD
                mat_buf[iy, ix] = WARM_M

        # Raindrops cascading smoothly down off the left & right edges of the umbrella canopy
        for ph, side in zip(self.drip_ph, self.drip_side):
            life = ((t_sec * 0.85 + float(ph)) % 1.0)
            dx_d = umb_cx + float(side) * 86.0 * s + float(side) * life * 6.0 * s
            dy_d = umb_cy - 12.0 * s + life * life * (self.ground_y - (umb_cy - 12.0 * s))
            ix, iy = int(dx_d), int(dy_d)
            if 0 <= ix < self.width and 0 <= iy < self.height - 3:
                amt = float(fade * (1.0 - life * 0.45) * 0.82)
                canvas[iy:iy + 3, ix] += amt * UMBR_RIM
                mat_buf[iy, ix] = RAIN_M

        # Wet cobblestone ripple rings
        for rx, ry, ph in zip(self.rip_x, self.rip_y, self.rip_ph):
            life = ((t_sec * 0.78 + float(ph) / TAU) % 1.0)
            rad = (4.0 + 22.0 * life) * s
            amt = float(fade * (1.0 - life) * 0.56)
            lx0, lx1 = max(0, int(rx - rad - 3)), min(self.width, int(rx + rad + 4))
            ly0, ly1 = max(int(self.ground_y), int(ry - rad * 0.30 - 3)), min(self.height, int(ry + rad * 0.30 + 4))
            if lx0 >= lx1 or ly0 >= ly1:
                continue
            dx = np.arange(lx0, lx1, dtype=np.float32)[None, :] - rx
            dy = (np.arange(ly0, ly1, dtype=np.float32)[:, None] - ry) / 0.30
            ring = (amt * np.exp(-((np.sqrt(dx * dx + dy * dy) - rad) / 1.7) ** 2)).astype(np.float32)
            canvas[ly0:ly1, lx0:lx1] += ring[..., None] * UMBR_RIM

        # Slanted rain streaks parting softly around the protective umbrella dome
        slant_x = -0.18
        for rx, ry, spd, rlen in zip(self.rain_x, self.rain_y, self.rain_spd, self.rain_len):
            y_head = (float(ry) + t_sec * float(spd)) % (self.height + 36) - 18
            x_head = (float(rx) + t_sec * float(spd) * slant_x) % (self.width + 36) - 18
            # Hide rain falling inside the dry shelter cone beneath the umbrella
            if y_head > umb_cy - 10 * s and y_head < self.ground_y and abs(x_head - umb_cx) < 76 * s:
                continue
            for k in range(6):
                u = k / 5.0
                px = int(x_head - u * float(rlen) * slant_x)
                py = int(y_head - u * float(rlen))
                if 0 <= px < self.width and 0 <= py < self.height:
                    amt = float(fade * (1.0 - u * 0.65) * 0.58)
                    canvas[py, px] += amt * RAIN_COOL
                    if amt > 0.34:
                        mat_buf[py, px] = RAIN_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        bf = ease(0.0, 1.5, t_sec)
        canvas = self.backdrop * np.float32(bf)
        mat_buf = np.where(bf > 0.25, self.base_mat, 0).astype(np.uint8)

        # Gentle breathing sway of the embracing couple and shared umbrella
        breath = math.sin(t_sec * 1.15) * 2.2 * self.s
        sway = math.sin(t_sec * 0.72) * 3.0 * self.s
        c_fade = ease(0.4, 1.8, t_sec)
        self._blit_sprite(
            canvas,
            mat_buf,
            self.couple_rgb,
            self.couple_a,
            self.couple_mat,
            self.cx + sway,
            self.ground_y - 100 * self.s + breath * 0.3,
            c_fade,
        )

        umb_cx = self.cx + sway * 1.2
        umb_cy = self.ground_y - 182 * self.s + breath
        self._blit_sprite(
            canvas,
            mat_buf,
            self.umbrella_sprite[0],
            self.umbrella_sprite[1],
            self.umbrella_sprite[2],
            umb_cx,
            umb_cy,
            ease(0.7, 2.1, t_sec),
        )

        self._draw_rain_and_glow(canvas, mat_buf, t_sec, umb_cx, umb_cy, ease(0.1, 1.5, t_sec))
        return canvas, mat_buf


class Painter:
    def __init__(self, width: int, height: int):
        self.scene = Scene(width, height)
        self.chars = sorted({char for word in WORDS.values() for char in word} | set(EDGE_CHARS) | {" "})
        self.blank = self.chars.index(" ")
        self.cell = self._find_cell()
        self.cols = width // CELL_SAMPLES[0]
        self.rows = height // CELL_SAMPLES[1]
        self.grid_size = (self.cols * self.cell[0], self.rows * self.cell[1])
        self.canvas = pygame.Surface(self.grid_size)
        self._build_atlas()
        self._build_letters()
        self._build_bloom()

    def _find_cell(self):
        pygame.font.init()
        path = pygame.font.match_font(FONT_NAMES, bold=BOLD)
        if not path:
            raise SystemExit("Monospace font not found")
        self.font = pygame.font.Font(path, CHAR_SIZE)
        width = max(1, max(self.font.size(char)[0] for char in self.chars))
        height = max(1, round(self.font.get_linesize() * LINE_HEIGHT))
        return width, height

    def _build_atlas(self) -> None:
        cw, ch = self.cell
        self.atlas = np.zeros((len(self.chars), cw, ch), np.uint32)
        shapes = np.zeros((len(self.chars), CELL_SAMPLES[0] * CELL_SAMPLES[1]), np.float32)
        for i, char in enumerate(self.chars):
            cell = pygame.Surface((cw, ch))
            cell.fill((0, 0, 0))
            if char != " ":
                glyph = self.font.render(char, True, (255, 255, 255))
                cell.blit(glyph, ((cw - glyph.get_width()) // 2, (ch - glyph.get_height()) // 2))
            self.atlas[i] = pygame.surfarray.array3d(cell)[:, :, 0].astype(np.uint32) * 0x010101
            small = pygame.transform.smoothscale(cell, CELL_SAMPLES)
            shapes[i] = pygame.surfarray.array3d(small)[:, :, 0].T.ravel() / 255.0
        self.edge_codes = np.array([self.chars.index(char) for char in dict.fromkeys(EDGE_CHARS)], np.intp)
        shapes = shapes[self.edge_codes]
        shapes = shapes - shapes.mean(axis=1, keepdims=True)
        self.edge_shapes = (shapes / np.maximum(np.linalg.norm(shapes, axis=1, keepdims=True), 1e-6)).T

    def _build_letters(self) -> None:
        row, col = np.mgrid[0:self.rows, 0:self.cols]
        self.letters = np.full((WARM_M + 1, self.rows, self.cols), self.blank, np.intp)
        for kind, word in WORDS.items():
            codes = np.array([self.chars.index(char) for char in word], np.intp)
            self.letters[kind] = codes[(col + 5 * row) % len(word)]

    def _build_bloom(self) -> None:
        self.shrink = max(1, round(BLOOM_SCALE * self.scene.width / 420.0))
        self.small = tuple(max(2, math.ceil(side / self.shrink)) for side in (self.scene.height, self.scene.width))
        self.lerp = []
        for full, small in zip((self.scene.height, self.scene.width), self.small):
            place = np.clip((np.arange(full) + 0.5) / self.shrink - 0.5, 0, small - 1)
            low = np.minimum(place.astype(np.intp), small - 2)
            self.lerp.append((low, (place - low).astype(np.float32)))

    def _bloom(self, image: np.ndarray) -> np.ndarray:
        rows, cols = self.small
        padded = np.zeros((rows * self.shrink, cols * self.shrink, 3), np.float32)
        h = min(image.shape[0], padded.shape[0])
        w = min(image.shape[1], padded.shape[1])
        padded[:h, :w] = np.minimum(image[:h, :w], BLOOM_CEILING)
        small = padded.reshape(rows, self.shrink, cols, self.shrink, 3).mean(axis=(1, 3))
        peak = small.max(axis=2, keepdims=True)
        bright = small * np.clip((peak - BLOOM_THRESHOLD) / (1.0 - BLOOM_THRESHOLD), 0.0, 1.0)
        glow = sum(
            gain * soft_blur(bright, max(1, round(radius * self.scene.width / 420.0 / self.shrink * BLOOM_SCALE)))
            for radius, gain in zip(BLOOM_RADII, BLOOM_GAINS)
        )
        glow = np.maximum(glow * np.array(BLOOM_TINT, np.float32) * GLOW_INTENSITY - 0.002, 0.0)
        (low, part), (left, share) = self.lerp
        glow = glow[low] * (1.0 - part)[:, None, None] + glow[low + 1] * part[:, None, None]
        return glow[:, left] * (1.0 - share)[None, :, None] + glow[:, left + 1] * share[None, :, None]

    def _characters(self, image: np.ndarray, kind: np.ndarray):
        across, down = CELL_SAMPLES
        blocks = image.reshape(self.rows, down, self.cols, across, 3).transpose(0, 2, 1, 3, 4).reshape(self.rows, self.cols, down * across, 3)
        cell_kind = kind.reshape(self.rows, down, self.cols, across).max(axis=(1, 3))

        color = blocks.mean(axis=2)
        char = np.take_along_axis(self.letters, cell_kind[None].astype(np.intp), axis=0)[0]
        char[color.max(axis=2) < DARKEST_LETTER] = self.blank

        level = np.maximum(color @ LUMA, 1e-4)
        around = box_blur(box_blur(level, 1, 0), 1, 1)
        color = color * np.clip(1.0 + SHARPNESS * (1.0 - around / level), 0.65, 1.5)[..., None]

        front = self._expose(color)
        back = front * CELL_FILL

        light = blocks @ LUMA
        low, high = light.min(axis=2), light.max(axis=2)
        edge = np.flatnonzero(((high - low) > np.maximum(EDGE_CONTRAST, EDGE_SHARE * high)).ravel())
        if len(edge) > 0:
            block = blocks.reshape(-1, *blocks.shape[2:])[edge]
            e_light = light.reshape(-1, light.shape[2])[edge]
            lo, hi = low.ravel()[edge, None], high.ravel()[edge, None]
            share = (e_light - lo) / np.maximum(hi - lo, 1e-5)
            match = (share - share.mean(axis=1, keepdims=True)) @ self.edge_shapes
            special = (cell_kind.ravel()[edge] == WARM_M) | (cell_kind.ravel()[edge] == RAIN_M)
            char.reshape(-1)[edge] = np.where(special, char.ravel()[edge], self.edge_codes[np.argmax(match, axis=1)])
            bright = (block * (share ** 2)[..., None]).sum(axis=1) / np.maximum((share ** 2).sum(axis=1, keepdims=True), 1e-5)
            dark = (block * ((1.0 - share) ** 2)[..., None]).sum(axis=1) / np.maximum(((1.0 - share) ** 2).sum(axis=1, keepdims=True), 1e-5)
            front.reshape(-1, 3)[edge] = self._expose(bright * EDGE_LIGHT)
            back.reshape(-1, 3)[edge] = self._expose(dark + (block.mean(axis=1) - dark) * EDGE_FILL) * CELL_FILL
        return char, front, back

    @staticmethod
    def _expose(color: np.ndarray) -> np.ndarray:
        color = color * BRIGHTNESS
        peak = np.maximum(color.max(axis=-1, keepdims=True), 1e-6)
        shown = np.where(peak > 0.75, 1.0 - 0.25 * np.exp(-(np.maximum(peak, 0.75) - 0.75) / 0.25), peak)
        soft = np.where(color > 0.75, 1.0 - 0.25 * np.exp(-(np.maximum(color, 0.75) - 0.75) / 0.25), color)
        return 0.5 * (color * (shown / peak) + soft)

    def _layer(self, color: np.ndarray) -> pygame.Surface:
        pixels = (np.clip(color, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8).transpose(1, 0, 2)
        return pygame.transform.scale(pygame.surfarray.make_surface(pixels), self.grid_size).convert(self.canvas)

    def draw(self, t_sec: float = 8.0) -> pygame.Surface:
        image, kind = self.scene.render(float(t_sec))
        glow = self._bloom(image)
        char, front, back = self._characters(image + GLOW_TINT * glow, kind)

        ink = self.atlas[char.T].transpose(0, 2, 1, 3).reshape(self.grid_size)
        mask = pygame.Surface(self.grid_size, 0, 32)
        pygame.surfarray.blit_array(mask, ink)
        letters = self._layer(front)
        letters.blit(mask, (0, 0), special_flags=pygame.BLEND_RGB_MULT)

        pygame.surfarray.blit_array(mask, 0xFFFFFF - ink)
        ground = self._layer(back)
        ground.blit(mask, (0, 0), special_flags=pygame.BLEND_RGB_MULT)
        letters.blit(ground, (0, 0), special_flags=pygame.BLEND_RGB_ADD)

        light = pygame.surfarray.make_surface((np.clip(glow, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8).transpose(1, 0, 2))
        self.canvas.fill(BACKGROUND)
        self.canvas.blit(pygame.transform.smoothscale(light, self.grid_size), (0, 0))
        self.canvas.blit(letters, (0, 0), special_flags=pygame.BLEND_RGB_MAX)
        return self.canvas


_PAINTER: Painter | None = None


def art(t: float) -> np.ndarray:
    """Returns a rendered RGB frame at time t (seconds)."""
    global _PAINTER
    if _PAINTER is None:
        _PAINTER = Painter(WIDTH, HEIGHT)
    surf = _PAINTER.draw(t)
    return pygame.surfarray.array3d(surf).transpose(1, 0, 2)


def main() -> None:
    os.environ.setdefault("SDL_WINDOWS_DPI_AWARENESS", "permonitorv2")
    pygame.init()
    try:
        pygame.display.set_mode((1, 1), pygame.HIDDEN)
        painter = Painter(WIDTH, HEIGHT)
        image = painter.draw(8.0)
        path = Path(__file__).with_suffix(".png")
        pygame.image.save(image, str(path))
        print(f"Saved: {path}")
    finally:
        pygame.quit()


if __name__ == "__main__":
    main()

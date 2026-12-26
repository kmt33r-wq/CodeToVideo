from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 319

USERNAME = "ahm3d.dev"
FONT_NAMES = "jetbrainsmono,dejavusansmono,consolas,couriernew,monospace"

# ASCII mosaic & optical grading parameters
CHAR_SIZE = 5
LINE_HEIGHT = 0.90
BOLD = True
CELL_SAMPLES = (3, 5)
CELL_FILL = 0.64
BRIGHTNESS = 1.44
SHARPNESS = 0.86
GLOW_INTENSITY = 0.96
GLOW_TINT = 0.36
EDGE_CONTRAST, EDGE_SHARE = 0.08, 0.28
EDGE_FILL = 0.32
EDGE_LIGHT = 1.18
DARKEST_LETTER = 0.028

BLOOM_SCALE = 3
BLOOM_THRESHOLD = 0.24
BLOOM_CEILING = 1.70
BLOOM_RADII = (2.0, 5.5, 13.5)
BLOOM_GAINS = (0.48, 0.38, 0.26)
BLOOM_TINT = (0.76, 0.90, 1.00)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs
BG_M = 0
SEA_M = 1
WOOD_M = 2
SAIL_M = 3
RAIN_M = 4
LANTERN_M = 5

WORDS = {
    SEA_M: "deepwaves",
    WOOD_M: "oakvessel",
    SAIL_M: "windcanvas",
    RAIN_M: "/|\\:",
    LANTERN_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette
SKY_STORM = np.array([0.05, 0.11, 0.24], np.float32)
MOON_MIST = np.array([0.62, 0.80, 0.96], np.float32)
SEA_DEEP = np.array([0.03, 0.12, 0.26], np.float32)
SEA_CREST = np.array([0.16, 0.44, 0.66], np.float32)
FOAM_ICE = np.array([0.68, 0.86, 0.98], np.float32)

WOOD_DARK = np.array([0.14, 0.08, 0.06], np.float32)
WOOD_MID = np.array([0.36, 0.21, 0.13], np.float32)
SAIL_SHADE = np.array([0.36, 0.44, 0.58], np.float32)
SAIL_LIGHT = np.array([0.78, 0.84, 0.94], np.float32)

LANTERN_GOLD = np.array([1.00, 0.82, 0.36], np.float32)
LANTERN_AMBER = np.array([1.00, 0.54, 0.22], np.float32)
RAIN_STREAK = np.array([0.54, 0.76, 0.96], np.float32)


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


def build_wooden_boat(w: int, h: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a sculpted wooden sailboat sprite with billowing wet sail & bow lantern pole."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx - (w - 1) * 0.5) / max(1.0, (w - 1) * 0.5)
    ny = yy / max(1.0, h - 1)

    rgb = np.zeros((h, w, 3), np.float32)
    alpha = np.zeros((h, w), np.float32)
    mat = np.zeros((h, w), np.uint8)

    # Tall central mast & rigging line
    mast = smoothstep(0.032, 0.015, np.abs(nx + 0.02)) * smoothstep(0.10, 0.14, ny) * smoothstep(0.76, 0.72, ny)
    rgb = rgb * (1.0 - mast[..., None]) + WOOD_MID * mast[..., None]
    alpha = np.maximum(alpha, mast)
    mat = np.where(mast > 0.3, WOOD_M, mat).astype(np.uint8)

    # Main billowing curved sail on the right side of mast
    sail_curve = 0.52 * np.clip(np.sin(((ny - 0.14) / 0.54) * math.pi), 0.0, 1.0) ** 0.75 + 0.08
    sail_main = (
        smoothstep(-0.01, 0.03, nx)
        * smoothstep(sail_curve + 0.05, sail_curve - 0.02, nx)
        * smoothstep(0.13, 0.17, ny)
        * smoothstep(0.70, 0.65, ny)
    )
    # Jib foresail on the left side
    jib_edge = -0.05 - 0.46 * np.clip((ny - 0.18) / 0.48, 0.0, 1.0)
    sail_jib = (
        smoothstep(jib_edge - 0.04, jib_edge + 0.03, nx)
        * smoothstep(-0.02, -0.06, nx)
        * smoothstep(0.17, 0.22, ny)
        * smoothstep(0.66, 0.62, ny)
    )
    sail_m = np.maximum(sail_main, sail_jib)
    sail_lit = np.clip(0.32 + 0.45 * (1.0 - np.abs(nx - 0.12)) + 0.25 * (1.0 - ny), 0.0, 1.0)
    sail_col = mix(SAIL_SHADE, SAIL_LIGHT, sail_lit)
    # Subtle warm glow on lower sail from the bow lantern
    l_dist = np.sqrt((nx + 0.55) ** 2 + (ny - 0.66) ** 2)
    sail_col = sail_col + (np.exp(-l_dist * 2.8) * 0.42)[..., None] * LANTERN_AMBER
    rgb = rgb * (1.0 - sail_m[..., None]) + sail_col * sail_m[..., None]
    alpha = np.maximum(alpha, sail_m)
    mat = np.where(sail_m > 0.30, SAIL_M, mat).astype(np.uint8)

    # Curved wooden hull with upturned prow & keel shadow
    sheer_y = 0.72 + 0.05 * (nx ** 2) - 0.08 * np.clip(-nx - 0.35, 0.0, 0.65)
    hull_t = np.clip((ny - sheer_y) / 0.25, 0.0, 1.5)
    hull_w = 0.78 * np.clip(1.0 - hull_t ** 2.2, 0.0, 1.0)
    hull_m = (
        smoothstep(hull_w + 0.05, hull_w - 0.03, np.abs(nx))
        * smoothstep(sheer_y - 0.02, sheer_y + 0.02, ny)
        * smoothstep(0.95, 0.90, ny)
    )
    plank = 0.5 + 0.5 * np.sin((ny - sheer_y) * 58.0)
    hull_col = mix(WOOD_DARK, WOOD_MID, np.clip(0.28 + 0.42 * (1.0 - (ny - sheer_y) * 3.0) + 0.25 * plank, 0.0, 1.0))
    # Lantern bounce highlight along front gunwale
    hull_col += (np.exp(-l_dist * 3.6) * 0.48)[..., None] * LANTERN_GOLD
    rgb = rgb * (1.0 - hull_m[..., None]) + hull_col * hull_m[..., None]
    alpha = np.maximum(alpha, hull_m)
    mat = np.where(hull_m > 0.28, WOOD_M, mat).astype(np.uint8)

    return np.clip(rgb, 0.0, 1.45).astype(np.float32), alpha.astype(np.float32), mat


class Scene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.rng = np.random.default_rng(SEED)
        s = width / 420.0
        self.s = s
        self.horizon_y = height * 0.58

        # Precompute sky & moon backdrop
        yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
        self.xx = xx
        self.yy = yy
        ny = yy / height
        sky = SKY_STORM * np.clip(0.30 + 0.85 * (ny / 0.62), 0.0, 1.0)[..., None]
        mx, my = width * 0.28, height * 0.18
        md = np.sqrt((xx - mx) ** 2 + (yy - my) ** 2)
        sky += (np.exp(-md / (64.0 * s)) * 0.42)[..., None] * MOON_MIST
        sky += (smoothstep(22.0 * s, 17.0 * s, md) * 0.72)[..., None] * MOON_MIST
        # Soft rainy storm haze near the horizon
        haze = np.exp(-((yy - self.horizon_y) / (44.0 * s)) ** 2) * 0.28
        sky += haze[..., None] * SEA_CREST
        self.sky_bg = sky.astype(np.float32)

        # Sea mask & normalized sea depth for fast wave shading
        self.sea_mask = (yy >= self.horizon_y - 2.0).astype(np.float32)
        self.sea_depth = np.clip((yy - self.horizon_y) / max(1.0, height - self.horizon_y), 0.0, 1.0)
        self.sea_rows = np.arange(int(self.horizon_y), height, dtype=np.intp)
        self.sea_x = np.arange(width, dtype=np.float32)[None, :]
        self.sea_y = self.sea_rows.astype(np.float32)[:, None]
        self.sea_d = np.clip((self.sea_y - self.horizon_y) / max(1.0, height - self.horizon_y), 0.0, 1.0)

        # Boat sprite
        self.boat_sprite = build_wooden_boat(int(174 * s), int(186 * s))

        # Diagonal pouring rain streaks
        n_rain = 112
        self.rain_x = self.rng.uniform(-40.0, width + 40.0, n_rain).astype(np.float32)
        self.rain_y = self.rng.uniform(0.0, height, n_rain).astype(np.float32)
        self.rain_spd = self.rng.uniform(210.0, 340.0, n_rain).astype(np.float32)
        self.rain_len = self.rng.uniform(14.0, 28.0, n_rain).astype(np.float32) * s

        # Raindrop splash ripple rings on water surface
        n_rip = 14
        self.rip_x = self.rng.uniform(18.0, width - 18.0, n_rip).astype(np.float32)
        self.rip_y = self.rng.uniform(self.horizon_y + 18.0 * s, height - 24.0 * s, n_rip).astype(np.float32)
        self.rip_ph = self.rng.uniform(0.0, TAU, n_rip).astype(np.float32)

    def _draw_sea(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float, lantern_x: float, fade: float) -> None:
        if fade <= 0.01:
            return
        y0 = int(self.horizon_y)
        d = self.sea_d
        x = self.sea_x
        s = self.s

        # Layered perspective rolling ocean swells
        freq = 0.032 / np.maximum(d + 0.16, 0.16)
        w1 = np.sin(y0 * 0.1 + self.sea_y * freq * 2.2 - t_sec * 2.6 + np.sin(x * 0.025 + t_sec * 1.1) * 1.6)
        w2 = np.cos(self.sea_y * freq * 3.4 - t_sec * 1.9 - x * 0.018)
        crest = np.clip(0.5 + 0.34 * w1 + 0.22 * w2, 0.0, 1.0)
        foam = smoothstep(0.84, 0.98, crest) * (0.28 + 0.48 * d)

        col = mix(SEA_DEEP, SEA_CREST, smoothstep(0.18, 0.92, crest) * (0.35 + 0.65 * (1.0 - d * 0.45)))
        col = mix(col, FOAM_ICE, foam)

        # Shimmering moonlit reflection column on the left-side water
        moon_dx = (x - self.width * 0.28) / ((18.0 + 42.0 * d) * s)
        moon_ref = np.exp(-moon_dx * moon_dx) * (0.14 + 0.22 * np.clip(w1, 0.0, 1.0))
        col += moon_ref[..., None] * MOON_MIST

        # Warm golden lantern shimmer dancing beneath the rocking boat
        lan_dx = (x - lantern_x) / ((16.0 + 54.0 * d) * s)
        lan_dy = np.exp(-((self.sea_y - (self.horizon_y + 38.0 * s)) / (88.0 * s)) ** 2)
        lan_ref = np.exp(-lan_dx * lan_dx) * lan_dy * (0.55 + 0.45 * crest) * 0.92
        col += lan_ref[..., None] * LANTERN_GOLD

        canvas[y0:] = canvas[y0:] * (1.0 - fade) + col * np.float32(fade)
        mat_buf[y0:][crest > 0.22] = SEA_M

        # Expanding raindrop splash ellipses
        for rx, ry, ph in zip(self.rip_x, self.rip_y, self.rip_ph):
            life = ((t_sec * 0.72 + float(ph) / TAU) % 1.0)
            rad = (4.0 + 22.0 * life) * s
            amt = float(fade * (1.0 - life) * 0.52)
            reach_x = math.ceil(rad + 3)
            reach_y = math.ceil(rad * 0.34 + 3)
            lx0, lx1 = max(0, int(rx) - reach_x), min(self.width, int(rx) + reach_x + 1)
            ly0, ly1 = max(y0, int(ry) - reach_y), min(self.height, int(ry) + reach_y + 1)
            if lx0 >= lx1 or ly0 >= ly1:
                continue
            dx = np.arange(lx0, lx1, dtype=np.float32)[None, :] - rx
            dy = (np.arange(ly0, ly1, dtype=np.float32)[:, None] - ry) / 0.32
            dist = np.sqrt(dx * dx + dy * dy)
            ring = (amt * np.exp(-((dist - rad) / 1.8) ** 2)).astype(np.float32)
            canvas[ly0:ly1, lx0:lx1] += ring[..., None] * FOAM_ICE

    def _blit_boat(self, canvas: np.ndarray, mat_buf: np.ndarray, cx: float, cy: float, angle: float, fade: float) -> None:
        if fade <= 0.01:
            return
        rgb, alpha, mat = self.boat_sprite
        sh, sw = rgb.shape[:2]
        rad = math.hypot(sw, sh) * 0.52
        lx0, lx1 = max(0, int(cx - rad)), min(self.width, int(cx + rad) + 1)
        ly0, ly1 = max(0, int(cy - rad)), min(self.height, int(cy + rad) + 1)
        if lx0 >= lx1 or ly0 >= ly1:
            return
        dx = np.arange(lx0, lx1, dtype=np.float32)[None, :] - cx
        dy = np.arange(ly0, ly1, dtype=np.float32)[:, None] - cy
        ca, sa = math.cos(-angle), math.sin(-angle)
        ux = dx * ca - dy * sa + sw * 0.5
        uy = dx * sa + dy * ca + sh * 0.5
        inside = (ux >= 0) & (ux < sw - 1) & (uy >= 0) & (uy < sh - 1)
        ix = np.clip(ux.astype(np.intp), 0, sw - 1)
        iy = np.clip(uy.astype(np.intp), 0, sh - 1)
        s_a = np.where(inside, alpha[iy, ix], 0.0) * np.float32(fade)
        s_rgb = rgb[iy, ix]
        s_m = mat[iy, ix]
        dst = canvas[ly0:ly1, lx0:lx1]
        dst[:] = dst * (1.0 - s_a[..., None]) + s_rgb * s_a[..., None]
        shown = (s_a > 0.28) & (s_m > 0)
        mat_buf[ly0:ly1, lx0:lx1][shown] = s_m[shown]

    def _draw_lantern_and_rain(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float, lx: float, ly: float, fade: float) -> None:
        # Glowing bow lantern beacon
        if fade > 0.01:
            flicker = 0.86 + 0.14 * math.sin(t_sec * 4.5) * math.cos(t_sec * 2.1)
            amt = float(fade * flicker * 1.42)
            reach = math.ceil(22 * self.s)
            x0, x1 = max(0, int(lx) - reach), min(self.width, int(lx) + reach + 1)
            y0, y1 = max(0, int(ly) - reach), min(self.height, int(ly) + reach + 1)
            if x0 < x1 and y0 < y1:
                dx = np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - lx
                dy = np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - ly
                glow = (amt * np.exp(-(dx * dx + dy * dy) / (46.0 * self.s))).astype(np.float32)
                core = (amt * np.exp(-(dx * dx + dy * dy) / (7.5 * self.s))).astype(np.float32)
                canvas[y0:y1, x0:x1] += glow[..., None] * LANTERN_AMBER + core[..., None] * LANTERN_GOLD
                mat_buf[y0:y1, x0:x1][core > 0.35] = LANTERN_M

        # Slanted pouring rain streaks
        rf = ease(0.0, 1.4, t_sec)
        if rf > 0.01:
            slant_x = -0.26
            for rx, ry, spd, rlen in zip(self.rain_x, self.rain_y, self.rain_spd, self.rain_len):
                y_head = (float(ry) + t_sec * float(spd)) % (self.height + 40) - 20
                x_head = (float(rx) + t_sec * float(spd) * slant_x) % (self.width + 40) - 20
                steps = 6
                for k in range(steps):
                    u = k / max(1, steps - 1)
                    px = int(x_head - u * float(rlen) * slant_x)
                    py = int(y_head - u * float(rlen))
                    if 0 <= px < self.width and 0 <= py < self.height:
                        amt = float(rf * (1.0 - u * 0.65) * 0.66)
                        canvas[py, px] += amt * RAIN_STREAK
                        if amt > 0.34:
                            mat_buf[py, px] = RAIN_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        bf = ease(0.0, 1.6, t_sec)
        canvas = self.sky_bg * np.float32(bf)
        mat_buf = np.zeros((self.height, self.width), np.uint8)

        # Gentle distant lightning shimmer every ~7.5 seconds
        flash = max(0.0, math.sin(t_sec * 0.84) - 0.94) / 0.06
        if flash > 0.0:
            canvas[:int(self.horizon_y)] += (flash * 0.24) * MOON_MIST

        # Rocking boat position & pitch
        rock = math.sin(t_sec * 1.15) * 0.095 + math.sin(t_sec * 0.55) * 0.03
        boat_x = self.width * 0.54 + math.sin(t_sec * 0.48) * 10.0 * self.s
        boat_y = self.horizon_y - 24.0 * self.s + math.sin(t_sec * 1.15 - 0.6) * 6.5 * self.s

        # Bow lantern world coordinates matching hull prow
        l_local_x, l_local_y = -48.0 * self.s, 36.0 * self.s
        ca, sa = math.cos(rock), math.sin(rock)
        lx = boat_x + l_local_x * ca - l_local_y * sa
        ly = boat_y + l_local_x * sa + l_local_y * ca

        self._draw_sea(canvas, mat_buf, t_sec, lx, bf)
        self._blit_boat(canvas, mat_buf, boat_x, boat_y, rock, ease(0.4, 1.8, t_sec))
        self._draw_lantern_and_rain(canvas, mat_buf, t_sec, lx, ly, ease(0.8, 2.2, t_sec))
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
        self.letters = np.full((LANTERN_M + 1, self.rows, self.cols), self.blank, np.intp)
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
            special = (cell_kind.ravel()[edge] == LANTERN_M) | (cell_kind.ravel()[edge] == RAIN_M)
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

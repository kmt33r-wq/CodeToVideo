from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 74

USERNAME = "ahm3d.dev"
FONT_NAMES = "jetbrainsmono,dejavusansmono,consolas,couriernew,monospace"

# ASCII mosaic & optical grading parameters
CHAR_SIZE = 5
LINE_HEIGHT = 0.90
BOLD = True
CELL_SAMPLES = (3, 5)
CELL_FILL = 0.63
BRIGHTNESS = 1.38
SHARPNESS = 0.86
GLOW_INTENSITY = 0.92
GLOW_TINT = 0.34
EDGE_CONTRAST, EDGE_SHARE = 0.08, 0.28
EDGE_FILL = 0.32
EDGE_LIGHT = 1.16
DARKEST_LETTER = 0.032

BLOOM_SCALE = 3
BLOOM_THRESHOLD = 0.27
BLOOM_CEILING = 1.65
BLOOM_RADII = (2.0, 5.5, 13.0)
BLOOM_GAINS = (0.46, 0.36, 0.24)
BLOOM_TINT = (0.68, 0.88, 1.00)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs
BG_M = 0
TRUNK_M = 1
PINE_M = 2
SNOW_M = 3
LIGHT_M = 4
STAR_M = 5

WORDS = {
    TRUNK_M: "cedarwood",
    PINE_M: "evergreenpine",
    SNOW_M: "winterfrost",
    LIGHT_M: "warmglow",
    STAR_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette (linear-friendly RGB 0..1)
TRUNK_DARK = np.array([0.12, 0.07, 0.05], np.float32)
TRUNK_MID = np.array([0.28, 0.17, 0.11], np.float32)

PINE_SHADOW = np.array([0.03, 0.13, 0.11], np.float32)
PINE_DEEP = np.array([0.05, 0.28, 0.21], np.float32)
PINE_MID = np.array([0.11, 0.48, 0.34], np.float32)

SNOW_SHADE = np.array([0.34, 0.56, 0.78], np.float32)
SNOW_MID = np.array([0.74, 0.88, 0.98], np.float32)
SNOW_WHITE = np.array([0.96, 0.98, 1.00], np.float32)

WARM_GOLD = np.array([1.00, 0.84, 0.42], np.float32)
WARM_AMBER = np.array([1.00, 0.58, 0.28], np.float32)
STAR_ICE = np.array([1.00, 0.95, 0.78], np.float32)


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


def build_pine_bough(width: int, height: int, seed: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds one drooping snow-draped alpine pine tier sprite."""
    rng = np.random.default_rng(seed)
    w = max(44, int(width))
    h = max(28, int(height))
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx - (w - 1) * 0.5) / max(1.0, (w - 1) * 0.48)
    ny = yy / max(1.0, h - 1)

    # Scalloped drooping branches curving gently outward and downward
    p1 = float(rng.uniform(0.0, TAU))
    p2 = float(rng.uniform(0.0, TAU))
    scallop = 0.14 * np.sin(np.abs(nx) * 14.0 + p1) + 0.08 * np.cos(nx * 23.0 + p2)
    top_edge = 0.12 + 0.34 * (nx ** 2)
    bot_edge = 0.90 + scallop * (0.4 + 0.6 * np.abs(nx)) - 0.10 * (1.0 - np.abs(nx))
    max_x = np.clip(0.32 + 0.72 * ((ny + 0.1) ** 0.72), 0.0, 1.02)

    needle_tex = 0.5 + 0.5 * np.sin(nx * 46.0 + ny * 18.0 + p1)
    pine_mask = (
        smoothstep(max_x + 0.06, max_x - 0.08, np.abs(nx))
        * smoothstep(top_edge - 0.05, top_edge + 0.09, ny)
        * smoothstep(bot_edge + 0.04, bot_edge - 0.12, ny)
    )

    # Evergreen shading from cool dark interior to sunlit needle tips
    lit = np.clip(0.35 + 0.42 * (1.0 - ny) + 0.25 * needle_tex + 0.18 * (1.0 - np.abs(nx)), 0.0, 1.0)
    pine_col = mix(PINE_SHADOW, PINE_DEEP, smoothstep(0.05, 0.58, lit))
    pine_col = mix(pine_col, PINE_MID, smoothstep(0.55, 0.98, lit))

    # Thick snow blanket perched on upper crest and branch tips
    snow_depth = 0.28 + 0.16 * np.cos(nx * 7.5 + p2) + 0.10 * np.sin(nx * 13.0)
    snow_bottom = top_edge + snow_depth * (0.65 + 0.35 * np.abs(nx))
    snow_mask = (
        pine_mask
        * smoothstep(snow_bottom + 0.08, snow_bottom - 0.08, ny)
        * smoothstep(max_x + 0.02, max_x - 0.10, np.abs(nx))
    )
    snow_t = np.clip((snow_bottom - ny) / np.maximum(snow_depth, 0.12), 0.0, 1.0)
    snow_col = mix(SNOW_SHADE, SNOW_MID, smoothstep(0.0, 0.52, snow_t))
    snow_col = mix(snow_col, SNOW_WHITE, smoothstep(0.55, 0.95, snow_t))

    rgb = pine_col * (1.0 - snow_mask[..., None]) + snow_col * snow_mask[..., None]
    mat = np.where(pine_mask > 0.25, PINE_M, BG_M).astype(np.uint8)
    mat = np.where((pine_mask > 0.25) & (snow_mask > 0.42), SNOW_M, mat).astype(np.uint8)
    return np.clip(rgb, 0.0, 1.35).astype(np.float32), pine_mask.astype(np.float32), mat


class Scene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.rng = np.random.default_rng(SEED)
        s = width / 420.0

        self.cx = width * 0.5
        self.ground_y = height * 0.80

        # Precompute 6 layered snowy pine tiers from wide bottom up to crown
        tier_specs = [
            (280, 96, 368, 1.0),
            (238, 88, 312, 1.5),
            (196, 82, 260, 2.0),
            (154, 74, 210, 2.5),
            (114, 68, 162, 3.0),
            (72, 62, 118, 3.5),
        ]
        self.tiers = [
            (build_pine_bough(int(w * s), int(h * s), seed=90 + i * 19), self.cx, y * s, t0)
            for i, (w, h, y, t0) in enumerate(tier_specs)
        ]

        # Nestled warm fairy lights glowing through the snow-covered boughs
        self.lights = []
        for idx, (w, h, y, t0) in enumerate(tier_specs):
            n_l = max(2, 6 - idx)
            for j in range(n_l):
                frac = (j + 0.5) / n_l - 0.5
                lx = self.cx + frac * w * 0.72 * s + float(self.rng.uniform(-6, 6)) * s
                ly = (y + 12 + float(self.rng.uniform(-10, 16))) * s
                self.lights.append((lx, ly, float(self.rng.uniform(0.0, TAU)), t0 + 0.9, idx % 2 == 0))

        # Falling multi-depth winter snow
        n_snow = 92
        self.snow_x = self.rng.uniform(0.0, width, n_snow).astype(np.float32)
        self.snow_y = self.rng.uniform(0.0, height, n_snow).astype(np.float32)
        self.snow_spd = self.rng.uniform(14.0, 40.0, n_snow).astype(np.float32)
        self.snow_ph = self.rng.uniform(0.0, TAU, n_snow).astype(np.float32)
        self.snow_rad = (0.85 + 2.35 * self.rng.random(n_snow) ** 2.2).astype(np.float32)

        # Distant background stars
        n_stars = 36
        self.star_x = self.rng.uniform(12.0, width - 12.0, n_stars).astype(np.float32)
        self.star_y = self.rng.uniform(14.0, height * 0.58, n_stars).astype(np.float32)
        self.star_ph = self.rng.uniform(0.0, TAU, n_stars).astype(np.float32)

        # Precompute snow mound buffer so render() allocates zero full-frame grids
        yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
        nx = (xx - self.cx) / (width * 0.48)
        hill_y = self.ground_y + 18.0 * (nx ** 2) - 8.0 * np.cos(nx * 2.5)
        d_top = yy - hill_y
        self.mound_mask = (
            smoothstep(-1.5, 4.5, d_top)
            * smoothstep(1.02, 0.25, np.abs(nx))
            * smoothstep(height - 6.0, self.ground_y + 40.0, yy)
        ).astype(np.float32)
        t_col = np.clip(1.0 - d_top / 58.0, 0.0, 1.0)
        self.mound_premult = (self.mound_mask[..., None] * mix(SNOW_SHADE * 0.55, SNOW_WHITE, smoothstep(0.1, 0.92, t_col))).astype(np.float32)
        self.mound_mat_mask = self.mound_mask > 0.26

    def _draw_ground_and_trunk(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        g_fade = ease(0.0, 1.4, t_sec)
        if g_fade > 0.01:
            canvas += self.mound_premult * np.float32(g_fade)
            if g_fade > 0.26:
                mat_buf[self.mound_mat_mask] = SNOW_M

        tr_fade = ease(0.4, 1.8, t_sec)
        if tr_fade > 0.01:
            s = self.width / 420.0
            hw = 15.0 * s
            y0, y1 = int(self.ground_y - 98 * s), int(self.ground_y + 14 * s)
            x0, x1 = int(self.cx - hw), int(self.cx + hw)
            x0, x1 = max(0, x0), min(self.width, x1)
            y0, y1 = max(0, y0), min(self.height, y1)
            gx = (np.arange(x0, x1, dtype=np.float32)[None, :] - self.cx) / max(1.0, hw)
            lit = np.clip(0.42 + 0.52 * (-gx * 0.6 + 0.4), 0.0, 1.0)
            col = mix(TRUNK_DARK, TRUNK_MID, lit) * tr_fade
            a = np.full((y1 - y0, x1 - x0), tr_fade, np.float32)
            dst = canvas[y0:y1, x0:x1]
            dst[:] = dst * (1.0 - a[..., None]) + col * a[..., None]
            mat_buf[y0:y1, x0:x1][a > 0.3] = TRUNK_M

    def _blit_sprite(self, canvas: np.ndarray, mat_buf: np.ndarray, sprite, cx: float, cy: float, scale: float, fade: float) -> None:
        if fade <= 0.01 or scale <= 0.05:
            return
        rgb, alpha, mat = sprite
        sh, sw = rgb.shape[:2]
        dw = max(2, int(round(sw * scale)))
        dh = max(2, int(round(sh * scale)))
        x0 = int(round(cx - dw * 0.5))
        y0 = int(round(cy - dh * 0.5))
        lx0, lx1 = max(0, x0), min(self.width, x0 + dw)
        ly0, ly1 = max(0, y0), min(self.height, y0 + dh)
        if lx0 >= lx1 or ly0 >= ly1:
            return
        ix = np.clip(((np.arange(lx0, lx1) - x0) / dw * sw).astype(np.intp), 0, sw - 1)
        iy = np.clip(((np.arange(ly0, ly1) - y0) / dh * sh).astype(np.intp), 0, sh - 1)
        s_rgb = rgb[np.ix_(iy, ix)]
        s_a = alpha[np.ix_(iy, ix)] * np.float32(fade)
        s_m = mat[np.ix_(iy, ix)]
        dst = canvas[ly0:ly1, lx0:lx1]
        dst[:] = dst * (1.0 - s_a[..., None]) + s_rgb * s_a[..., None]
        shown = (s_a > 0.30) & (s_m > 0)
        mat_buf[ly0:ly1, lx0:lx1][shown] = s_m[shown]

    def _draw_star_and_lights(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        # Twinkling distant winter sky stars
        st_fade = ease(0.0, 2.0, t_sec)
        if st_fade > 0.01:
            for sx, sy, ph in zip(self.star_x, self.star_y, self.star_ph):
                tw = max(0.0, 0.45 + 0.55 * math.sin(t_sec * 1.6 + float(ph))) ** 2
                amt = float(tw * st_fade * 0.65)
                if amt < 0.08:
                    continue
                ix, iy = int(sx), int(sy)
                if 1 <= ix < self.width - 1 and 1 <= iy < self.height - 1:
                    canvas[iy - 1:iy + 2, ix - 1:ix + 2] += amt * 0.45 * SNOW_WHITE
                    canvas[iy, ix] += amt * 0.9 * SNOW_WHITE
                    mat_buf[iy, ix] = STAR_M

        # Warm glowing fairy lights inside the pine tree
        for lx, ly, ph, t0, is_gold in self.lights:
            lf = ease(t0, t0 + 1.2, t_sec)
            if lf <= 0.02:
                continue
            pulse = 0.68 + 0.32 * math.sin(t_sec * 2.2 + ph)
            amt = float(lf * pulse * 1.28)
            reach = 6
            x0, x1 = max(0, int(lx) - reach), min(self.width, int(lx) + reach + 1)
            y0, y1 = max(0, int(ly) - reach), min(self.height, int(ly) + reach + 1)
            if x0 >= x1 or y0 >= y1:
                continue
            dx = np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - lx
            dy = np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - ly
            glow = (amt * np.exp(-(dx * dx + dy * dy) / 5.5)).astype(np.float32)
            canvas[y0:y1, x0:x1] += glow[..., None] * (WARM_GOLD if is_gold else WARM_AMBER)
            mat_buf[y0:y1, x0:x1][glow > 0.32] = LIGHT_M

        # Radiant crown star atop the pine tree
        top_fade = ease(3.6, 5.2, t_sec)
        if top_fade > 0.01:
            s = self.width / 420.0
            tx, ty = self.cx, 82.0 * s
            pulse = 0.85 + 0.15 * math.sin(t_sec * 2.4)
            arm = float(18.0 * s * top_fade * pulse)
            reach = math.ceil(arm * 1.45)
            x0, x1 = max(0, int(tx) - reach), min(self.width, int(tx) + reach + 1)
            y0, y1 = max(0, int(ty) - reach), min(self.height, int(ty) + reach + 1)
            dx = np.abs(np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - tx)
            dy = np.abs(np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - ty)
            star = np.exp(-(dy / 1.1) ** 2 - (dx / (0.62 * arm)) ** 2)
            star += np.exp(-(dx / 1.1) ** 2 - (dy / (0.62 * arm)) ** 2)
            star += 0.9 * np.exp(-(dx * dx + dy * dy) / (10.0 * s))
            star = (star * top_fade * 1.25).astype(np.float32)
            canvas[y0:y1, x0:x1] += star[..., None] * STAR_ICE
            mat_buf[y0:y1, x0:x1][star > 0.28] = STAR_M

    def _draw_snowfall(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        sf = ease(0.2, 2.0, t_sec)
        if sf <= 0.01:
            return
        for sx, sy, spd, ph, rad in zip(self.snow_x, self.snow_y, self.snow_spd, self.snow_ph, self.snow_rad):
            x = (float(sx) + math.sin(t_sec * 0.72 + float(ph)) * 18.0 + t_sec * 5.0) % self.width
            y = (float(sy) + t_sec * float(spd)) % self.height
            tw = 0.72 + 0.28 * math.sin(t_sec * 2.0 + float(ph))
            amt = float(sf * tw * 1.05)
            reach = max(1, math.ceil(float(rad) * 2.2))
            x0, x1 = max(0, int(x) - reach), min(self.width, int(x) + reach + 1)
            y0, y1 = max(0, int(y) - reach), min(self.height, int(y) + reach + 1)
            if x0 >= x1 or y0 >= y1:
                continue
            gx = np.exp(-((np.arange(x0, x1, dtype=np.float32) + 0.5 - x) / float(rad)) ** 2)
            gy = np.exp(-((np.arange(y0, y1, dtype=np.float32) + 0.5 - y) / float(rad)) ** 2)
            flake = (amt * gy[:, None] * gx[None, :]).astype(np.float32)
            canvas[y0:y1, x0:x1] += flake[..., None] * SNOW_WHITE
            mat_buf[y0:y1, x0:x1][flake > 0.30] = STAR_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        canvas = np.zeros((self.height, self.width, 3), np.float32)
        mat_buf = np.zeros((self.height, self.width), np.uint8)

        self._draw_ground_and_trunk(canvas, mat_buf, t_sec)

        # Tiered snow-laden pine boughs grow upward from ground to crown
        sway_base = math.sin(t_sec * 0.75) * 2.2 * ease(3.8, 6.2, t_sec)
        for idx, (spr, bx, by, t0) in enumerate(self.tiers):
            tf = ease(t0, t0 + 1.35, t_sec)
            sway = sway_base * (0.2 + 0.16 * idx)
            self._blit_sprite(canvas, mat_buf, spr, bx + sway, by, 0.72 + 0.28 * tf, tf)

        self._draw_star_and_lights(canvas, mat_buf, t_sec)
        self._draw_snowfall(canvas, mat_buf, t_sec)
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
        self.letters = np.full((STAR_M + 1, self.rows, self.cols), self.blank, np.intp)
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
            star = cell_kind.ravel()[edge] == STAR_M
            char.reshape(-1)[edge] = np.where(star, char.ravel()[edge], self.edge_codes[np.argmax(match, axis=1)])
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

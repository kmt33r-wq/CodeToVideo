from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 204

USERNAME = "ahm3d.dev"
FONT_NAMES = "jetbrainsmono,dejavusansmono,consolas,couriernew,monospace"

# ASCII mosaic & optical grading parameters
CHAR_SIZE = 5
LINE_HEIGHT = 0.90
BOLD = True
CELL_SAMPLES = (3, 5)
CELL_FILL = 0.64
BRIGHTNESS = 1.42
SHARPNESS = 0.86
GLOW_INTENSITY = 0.95
GLOW_TINT = 0.36
EDGE_CONTRAST, EDGE_SHARE = 0.08, 0.28
EDGE_FILL = 0.32
EDGE_LIGHT = 1.18
DARKEST_LETTER = 0.028

BLOOM_SCALE = 3
BLOOM_THRESHOLD = 0.24
BLOOM_CEILING = 1.68
BLOOM_RADII = (2.0, 5.5, 13.5)
BLOOM_GAINS = (0.48, 0.38, 0.26)
BLOOM_TINT = (0.86, 0.92, 1.00)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs
BG_M = 0
PINE_M = 1
SNOW_M = 2
WOOD_M = 3
WINDOW_M = 4
STAR_M = 5

WORDS = {
    PINE_M: "alpinepine",
    SNOW_M: "wintervillage",
    WOOD_M: "timbercabin",
    WINDOW_M: "warmhearth",
    STAR_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette
SKY_BLUE = np.array([0.08, 0.16, 0.34], np.float32)
AURORA_TEAL = np.array([0.16, 0.68, 0.66], np.float32)
MOON_WHITE = np.array([0.92, 0.96, 1.00], np.float32)

MTN_DARK = np.array([0.08, 0.14, 0.26], np.float32)
MTN_SNOW = np.array([0.48, 0.66, 0.86], np.float32)

SNOW_SHADE = np.array([0.28, 0.44, 0.68], np.float32)
SNOW_MID = np.array([0.66, 0.82, 0.96], np.float32)
SNOW_BRIGHT = np.array([0.96, 0.98, 1.00], np.float32)

WOOD_DARK = np.array([0.18, 0.11, 0.08], np.float32)
WOOD_MID = np.array([0.38, 0.24, 0.16], np.float32)

PINE_DARK = np.array([0.04, 0.16, 0.14], np.float32)
PINE_MID = np.array([0.09, 0.32, 0.24], np.float32)

WINDOW_GOLD = np.array([1.00, 0.82, 0.40], np.float32)
WINDOW_WARM = np.array([1.00, 0.62, 0.26], np.float32)
SMOKE_COL = np.array([0.52, 0.62, 0.78], np.float32)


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


def build_snow_cottage(w: int, h: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[tuple[float, float]]]:
    """Builds a cozy alpine timber cottage sprite with snow-laden gabled roof & glowing windows."""
    w = max(48, int(w))
    h = max(44, int(h))
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx - (w - 1) * 0.5) / max(1.0, (w - 1) * 0.5)
    ny = yy / max(1.0, h - 1)

    rgb = np.zeros((h, w, 3), np.float32)
    alpha = np.zeros((h, w), np.float32)
    mat = np.zeros((h, w), np.uint8)

    # Timber walls below roofline (ny from 0.44 to 0.96, |nx| <= 0.68)
    wall_mask = smoothstep(0.72, 0.65, np.abs(nx)) * smoothstep(0.42, 0.48, ny) * smoothstep(0.99, 0.94, ny)
    plank = 0.5 + 0.5 * np.sin(ny * 46.0)
    wall_col = mix(WOOD_DARK, WOOD_MID, np.clip(0.32 + 0.36 * plank + 0.25 * (1.0 - np.abs(nx)), 0.0, 1.0))
    rgb = rgb * (1.0 - wall_mask[..., None]) + wall_col * wall_mask[..., None]
    alpha = np.maximum(alpha, wall_mask)
    mat = np.where(wall_mask > 0.3, WOOD_M, mat).astype(np.uint8)

    # Warm glowing mullioned windows + arched front door light
    win_centers = [(-0.34, 0.68), (0.34, 0.68)]
    win_glow_pts = []
    for wx, wy in win_centers:
        in_w = smoothstep(0.16, 0.12, np.abs(nx - wx)) * smoothstep(0.14, 0.10, np.abs(ny - wy))
        # Dark cross mullions
        mull = smoothstep(0.015, 0.032, np.abs(nx - wx)) * smoothstep(0.015, 0.032, np.abs(ny - wy))
        w_col = mix(WINDOW_WARM, WINDOW_GOLD, np.clip(1.0 - np.abs(ny - wy) * 4.0, 0.0, 1.0)) * (0.25 + 0.75 * mull) * 1.32
        rgb = rgb * (1.0 - in_w[..., None]) + w_col * in_w[..., None]
        mat = np.where(in_w > 0.35, WINDOW_M, mat).astype(np.uint8)
        win_glow_pts.append((wx * 0.5 * w + w * 0.5, wy * h))

    # Cozy glowing cottage doorway
    door = smoothstep(0.12, 0.08, np.abs(nx)) * smoothstep(0.62, 0.66, ny) * smoothstep(0.96, 0.92, ny)
    rgb = rgb * (1.0 - door[..., None]) + (WOOD_DARK * 0.65) * door[..., None]
    door_win = smoothstep(0.06, 0.035, np.abs(nx)) * smoothstep(0.06, 0.035, np.abs(ny - 0.75))
    rgb = rgb * (1.0 - door_win[..., None]) + (WINDOW_WARM * 1.15) * door_win[..., None]
    mat = np.where(door_win > 0.35, WINDOW_M, mat).astype(np.uint8)

    # Small chimney perched on right slope
    chim = smoothstep(0.12, 0.08, np.abs(nx - 0.42)) * smoothstep(0.06, 0.10, ny) * smoothstep(0.40, 0.35, ny)
    rgb = rgb * (1.0 - chim[..., None]) + (WOOD_DARK * 0.85) * chim[..., None]
    alpha = np.maximum(alpha, chim)
    mat = np.where(chim > 0.3, WOOD_M, mat).astype(np.uint8)

    # Snow-capped gabled roof overhanging walls
    roof_top = 0.08 + 0.46 * np.abs(nx)
    roof_bot = roof_top + 0.18 + 0.04 * np.cos(nx * 14.0)
    roof_mask = smoothstep(0.98, 0.90, np.abs(nx)) * smoothstep(roof_top - 0.03, roof_top + 0.04, ny) * smoothstep(roof_bot + 0.03, roof_bot - 0.04, ny)
    # Gable triangle fill under roof peak
    gable = smoothstep(0.68, 0.62, np.abs(nx)) * smoothstep(roof_top + 0.12, roof_top + 0.18, ny) * smoothstep(0.49, 0.44, ny)
    rgb = rgb * (1.0 - gable[..., None]) + (WOOD_DARK * 0.95) * gable[..., None]
    alpha = np.maximum(alpha, gable)

    snow_lit = np.clip(1.0 - (ny - roof_top) / 0.19, 0.0, 1.0)
    snow_col = mix(SNOW_SHADE, SNOW_BRIGHT, smoothstep(0.15, 0.88, snow_lit))
    rgb = rgb * (1.0 - roof_mask[..., None]) + snow_col * roof_mask[..., None]
    alpha = np.maximum(alpha, roof_mask)
    mat = np.where(roof_mask > 0.32, SNOW_M, mat).astype(np.uint8)

    return np.clip(rgb, 0.0, 1.4).astype(np.float32), alpha.astype(np.float32), mat, win_glow_pts


def build_mini_pine(w: int, h: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a snow-dusted miniature alpine pine tree."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx - (w - 1) * 0.5) / max(1.0, (w - 1) * 0.48)
    ny = yy / max(1.0, h - 1)
    tier = 0.72 + 0.28 * ((ny * 3.6) % 1.0)
    cone = np.clip(ny * 1.02 * tier, 0.0, 1.0)
    mask = smoothstep(cone + 0.08, cone - 0.08, np.abs(nx)) * smoothstep(0.99, 0.92, ny)
    snow_band = smoothstep(0.32, 0.06, (ny * 3.6) % 1.0) * mask
    col = mix(PINE_DARK, PINE_MID, np.clip(1.0 - np.abs(nx) * 0.65, 0.0, 1.0))
    col = mix(col, SNOW_MID, snow_band * 0.82)
    mat = np.where(mask > 0.28, PINE_M, BG_M).astype(np.uint8)
    mat = np.where(snow_band > 0.42, SNOW_M, mat).astype(np.uint8)
    return col.astype(np.float32), mask.astype(np.float32), mat


class Scene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.rng = np.random.default_rng(SEED)
        s = width / 420.0
        self.s = s

        # Precompute sky, moon, aurora glow, mountains, snow hills & winding glowing path
        self._build_backdrop()

        # Precompute 3 village cottages positioned on hillside terraces
        self.cottages = [
            (build_snow_cottage(int(76 * s), int(68 * s)), 108 * s, 368 * s, 0.8),
            (build_snow_cottage(int(102 * s), int(88 * s)), 214 * s, 396 * s, 0.5),
            (build_snow_cottage(int(72 * s), int(64 * s)), 322 * s, 372 * s, 1.1),
        ]

        # Precompute snow-dusted alpine pines framing the village
        p_sm = build_mini_pine(int(36 * s), int(66 * s))
        p_md = build_mini_pine(int(48 * s), int(86 * s))
        self.trees = [
            (p_md, 42 * s, 392 * s),
            (p_sm, 166 * s, 356 * s),
            (p_sm, 272 * s, 356 * s),
            (p_md, 380 * s, 394 * s),
            (p_sm, 66 * s, 444 * s),
            (p_md, 354 * s, 452 * s),
        ]

        # Chimney smoke origins (above right roof edge of each cottage)
        self.chimneys = [
            (108 * s + 16 * s, 368 * s - 28 * s, 0.0),
            (214 * s + 22 * s, 396 * s - 36 * s, 2.1),
            (322 * s + 15 * s, 372 * s - 26 * s, 4.0),
        ]

        # Warm glowing village lampposts flanking the snowy lane
        self.lamps = [
            (156 * s, 434 * s, 0.3),
            (266 * s, 456 * s, 1.8),
        ]

        # Stars & falling snowfall
        n_stars = 42
        self.star_x = self.rng.uniform(10.0, width - 10.0, n_stars).astype(np.float32)
        self.star_y = self.rng.uniform(14.0, height * 0.44, n_stars).astype(np.float32)
        self.star_ph = self.rng.uniform(0.0, TAU, n_stars).astype(np.float32)

        n_snow = 104
        self.snow_x = self.rng.uniform(0.0, width, n_snow).astype(np.float32)
        self.snow_y = self.rng.uniform(0.0, height, n_snow).astype(np.float32)
        self.snow_spd = self.rng.uniform(14.0, 42.0, n_snow).astype(np.float32)
        self.snow_ph = self.rng.uniform(0.0, TAU, n_snow).astype(np.float32)
        self.snow_rad = (0.8 + 2.2 * self.rng.random(n_snow) ** 2.2).astype(np.float32)

    def _build_backdrop(self) -> None:
        h, w = self.height, self.width
        s = self.s
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        nx = xx / w
        ny = yy / h

        # Subtle northern sky gradient & moon halo
        sky = SKY_BLUE * (0.65 * (1.0 - ny) ** 2.0)[..., None]
        mx, my = 0.78 * w, 0.16 * h
        md = np.sqrt((xx - mx) ** 2 + (yy - my) ** 2)
        moon_halo = np.exp(-md / (48.0 * s)) * 0.42
        # Crescent moon cutout
        moon_disc = smoothstep(24.0 * s, 21.5 * s, md)
        cut = smoothstep(18.0 * s, 21.0 * s, np.sqrt((xx - mx + 9.0 * s) ** 2 + (yy - my + 4.0 * s) ** 2))
        crescent = moon_disc * cut
        sky += moon_halo[..., None] * SNOW_MID + (crescent * 1.32)[..., None] * MOON_WHITE

        # Faint distant alpine mountain ridges
        ridge1 = 0.48 * h - 54.0 * s * np.abs(np.sin(nx * math.pi * 2.4 + 0.4)) - 18.0 * s * np.cos(nx * 14.0)
        mtn1 = smoothstep(ridge1 - 2.0, ridge1 + 3.0, yy) * smoothstep(0.76 * h, 0.62 * h, yy)
        snow_cap1 = smoothstep(ridge1 + 26.0 * s, ridge1 + 2.0, yy) * mtn1
        mtn_col = mix(MTN_DARK, MTN_SNOW, snow_cap1 * 0.78)
        bg = sky * (1.0 - mtn1[..., None]) + mtn_col * mtn1[..., None]

        # Rolling foreground snow hills covering lower village valley
        hill1 = 0.68 * h + 16.0 * s * np.sin(nx * math.pi * 2.0 - 0.5)
        hill2 = 0.78 * h - 18.0 * s * np.cos((nx - 0.5) * math.pi * 2.2)
        h1_m = smoothstep(hill1 - 2.0, hill1 + 4.0, yy)
        h2_m = smoothstep(hill2 - 2.0, hill2 + 4.0, yy)
        # Winding snowy footpath curving toward front center
        path_cx = (0.51 + 0.10 * np.sin((ny - 0.72) * 9.5)) * w
        path_hw = (8.0 + 34.0 * np.clip((ny - 0.68) / 0.30, 0.0, 1.0)) * s
        path_m = smoothstep(path_hw + 5.0, path_hw - 3.0, np.abs(xx - path_cx)) * h1_m

        g1_col = mix(SNOW_SHADE * 0.68, SNOW_MID, smoothstep(hill1 + 48.0 * s, hill1, yy))
        g2_col = mix(SNOW_SHADE * 0.85, SNOW_BRIGHT, smoothstep(hill2 + 54.0 * s, hill2, yy))
        bg = bg * (1.0 - h1_m[..., None]) + g1_col * h1_m[..., None]
        bg = bg * (1.0 - h2_m[..., None]) + g2_col * h2_m[..., None]
        bg = bg * (1.0 - (path_m * 0.36)[..., None]) + (SNOW_SHADE * 0.55) * (path_m * 0.36)[..., None]

        # Aurora ribbons mask (modulated over time in render)
        a_wave = 0.24 * h + 16.0 * s * np.sin(nx * 6.4)
        self.aurora_band = (
            np.exp(-((yy - a_wave) / (30.0 * s)) ** 2)
            * smoothstep(0.05, 0.32, nx)
            * smoothstep(0.95, 0.65, nx)
        ).astype(np.float32)

        self.backdrop = bg.astype(np.float32)
        self.base_mat = np.zeros((h, w), np.uint8)
        self.base_mat[crescent > 0.35] = STAR_M
        self.base_mat[h1_m > 0.35] = SNOW_M
        self.base_mat[h2_m > 0.35] = SNOW_M

    def _blit_sprite(self, canvas: np.ndarray, mat_buf: np.ndarray, sprite, cx: float, cy: float, fade: float) -> None:
        if fade <= 0.01:
            return
        rgb, alpha, mat = sprite[:3]
        sh, sw = rgb.shape[:2]
        x0 = int(round(cx - sw * 0.5))
        y0 = int(round(cy - sh * 0.5))
        lx0, lx1 = max(0, x0), min(self.width, x0 + sw)
        ly0, ly1 = max(0, y0), min(self.height, y0 + sh)
        if lx0 >= lx1 or ly0 >= ly1:
            return
        sx0, sy0 = lx0 - x0, ly0 - y0
        sx1, sy1 = sx0 + (lx1 - lx0), sy0 + (ly1 - ly0)
        s_rgb = rgb[sy0:sy1, sx0:sx1]
        s_a = alpha[sy0:sy1, sx0:sx1] * np.float32(fade)
        s_m = mat[sy0:sy1, sx0:sx1]
        dst = canvas[ly0:ly1, lx0:lx1]
        dst[:] = dst * (1.0 - s_a[..., None]) + s_rgb * s_a[..., None]
        shown = (s_a > 0.28) & (s_m > 0)
        mat_buf[ly0:ly1, lx0:lx1][shown] = s_m[shown]

    def _draw_atmosphere(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        # Twinkling stars
        st_f = ease(0.0, 1.8, t_sec)
        if st_f > 0.01:
            for sx, sy, ph in zip(self.star_x, self.star_y, self.star_ph):
                tw = max(0.0, 0.44 + 0.56 * math.sin(t_sec * 1.5 + float(ph))) ** 2
                amt = float(tw * st_f * 0.72)
                if amt < 0.08:
                    continue
                ix, iy = int(sx), int(sy)
                if 1 <= ix < self.width - 1 and 1 <= iy < self.height - 1:
                    canvas[iy, ix] += amt * MOON_WHITE
                    mat_buf[iy, ix] = STAR_M

        # Rising gentle chimney smoke puffs
        sm_f = ease(1.2, 2.8, t_sec)
        if sm_f > 0.01:
            for cx, cy, ph in self.chimneys:
                for k in range(5):
                    life = ((t_sec * 0.34 + k * 0.2 + ph * 0.1) % 1.0)
                    px = cx + math.sin(life * 5.0 + ph) * 8.0 * self.s + life * 16.0 * self.s
                    py = cy - life * 58.0 * self.s
                    rad = (3.5 + 8.5 * life) * self.s
                    amt = float(sm_f * (1.0 - life) * math.sin(life * math.pi) * 0.36)
                    reach = math.ceil(rad * 1.8)
                    x0, x1 = max(0, int(px) - reach), min(self.width, int(px) + reach + 1)
                    y0, y1 = max(0, int(py) - reach), min(self.height, int(py) + reach + 1)
                    if x0 >= x1 or y0 >= y1:
                        continue
                    dx = np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - px
                    dy = np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - py
                    puff = (amt * np.exp(-(dx * dx + dy * dy) / max(1.0, rad * rad))).astype(np.float32)
                    canvas[y0:y1, x0:x1] += puff[..., None] * SMOKE_COL

        # Warm glowing village lampposts casting golden halos onto the snow
        lf = ease(1.0, 2.6, t_sec)
        if lf > 0.01:
            for lx, ly, ph in self.lamps:
                # Thin pole
                ix = int(lx)
                y_bot = int(ly + 24 * self.s)
                if 1 <= ix < self.width - 1:
                    canvas[max(0, int(ly)):min(self.height, y_bot), ix - 1:ix + 1] = WOOD_DARK * 0.85
                pulse = 0.88 + 0.12 * math.sin(t_sec * 2.0 + ph)
                amt = float(lf * pulse * 1.25)
                reach = math.ceil(16 * self.s)
                x0, x1 = max(0, int(lx) - reach), min(self.width, int(lx) + reach + 1)
                y0, y1 = max(0, int(ly) - reach), min(self.height, int(ly) + reach + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                dx = np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - lx
                dy = np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - ly
                glow = (amt * np.exp(-(dx * dx + dy * dy) / (28.0 * self.s))).astype(np.float32)
                canvas[y0:y1, x0:x1] += glow[..., None] * WINDOW_GOLD
                mat_buf[y0:y1, x0:x1][glow > 0.35] = WINDOW_M

        # Multi-depth drifting winter snowfall
        sf = ease(0.2, 1.8, t_sec)
        if sf > 0.01:
            for sx, sy, spd, ph, rad in zip(self.snow_x, self.snow_y, self.snow_spd, self.snow_ph, self.snow_rad):
                x = (float(sx) + math.sin(t_sec * 0.72 + float(ph)) * 18.0 + t_sec * 7.0) % self.width
                y = (float(sy) + t_sec * float(spd)) % self.height
                tw = 0.72 + 0.28 * math.sin(t_sec * 1.8 + float(ph))
                amt = float(sf * tw * 1.02)
                reach = max(1, math.ceil(float(rad) * 2.0))
                x0, x1 = max(0, int(x) - reach), min(self.width, int(x) + reach + 1)
                y0, y1 = max(0, int(y) - reach), min(self.height, int(y) + reach + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                gx = np.exp(-((np.arange(x0, x1, dtype=np.float32) + 0.5 - x) / float(rad)) ** 2)
                gy = np.exp(-((np.arange(y0, y1, dtype=np.float32) + 0.5 - y) / float(rad)) ** 2)
                flake = (amt * gy[:, None] * gx[None, :]).astype(np.float32)
                canvas[y0:y1, x0:x1] += flake[..., None] * SNOW_BRIGHT
                mat_buf[y0:y1, x0:x1][flake > 0.32] = STAR_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        bf = ease(0.0, 1.6, t_sec)
        canvas = self.backdrop * np.float32(bf)
        mat_buf = np.where(bf > 0.25, self.base_mat, 0).astype(np.uint8)

        # Gentle breathing aurora ribbon in the night sky
        aur_amt = float(bf * (0.20 + 0.10 * math.sin(t_sec * 0.65)))
        canvas += (self.aurora_band * aur_amt)[..., None] * AURORA_TEAL

        # Pines behind cottages
        for spr, tx, ty in self.trees[:4]:
            self._blit_sprite(canvas, mat_buf, spr, tx, ty, ease(0.3, 1.8, t_sec))

        # Village cottages lighting up warmly
        for spr, cx, cy, t0 in self.cottages:
            self._blit_sprite(canvas, mat_buf, spr, cx, cy, ease(t0, t0 + 1.4, t_sec))

        # Foreground framing pines
        for spr, tx, ty in self.trees[4:]:
            self._blit_sprite(canvas, mat_buf, spr, tx, ty, ease(0.8, 2.2, t_sec))

        self._draw_atmosphere(canvas, mat_buf, t_sec)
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

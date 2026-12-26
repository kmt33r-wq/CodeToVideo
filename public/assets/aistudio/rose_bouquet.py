from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 108

USERNAME = "ahm3d.dev"
FONT_NAMES = "jetbrainsmono,dejavusansmono,consolas,couriernew,monospace"

# ASCII mosaic & optical grading parameters
CHAR_SIZE = 5
LINE_HEIGHT = 0.90
BOLD = True
CELL_SAMPLES = (3, 5)
CELL_FILL = 0.64
BRIGHTNESS = 1.40
SHARPNESS = 0.88
GLOW_INTENSITY = 0.94
GLOW_TINT = 0.34
EDGE_CONTRAST, EDGE_SHARE = 0.08, 0.28
EDGE_FILL = 0.32
EDGE_LIGHT = 1.18
DARKEST_LETTER = 0.030

BLOOM_SCALE = 3
BLOOM_THRESHOLD = 0.26
BLOOM_CEILING = 1.65
BLOOM_RADII = (2.0, 5.5, 13.0)
BLOOM_GAINS = (0.46, 0.36, 0.24)
BLOOM_TINT = (1.00, 0.80, 0.86)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs
BG_M = 0
WRAP_M = 1
LEAF_M = 2
ROSE_M = 3
RIBBON_M = 4
SPARK_M = 5

WORDS = {
    WRAP_M: "silkpaper",
    LEAF_M: "emeraldleaf",
    ROSE_M: "velvetrose",
    RIBBON_M: "satinbow",
    SPARK_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette
STEM_DARK = np.array([0.05, 0.18, 0.11], np.float32)
STEM_LIGHT = np.array([0.14, 0.48, 0.26], np.float32)

WRAP_DARK = np.array([0.26, 0.18, 0.15], np.float32)
WRAP_MID = np.array([0.58, 0.44, 0.36], np.float32)
WRAP_CREAM = np.array([0.88, 0.78, 0.68], np.float32)

RIBBON_DEEP = np.array([0.48, 0.07, 0.16], np.float32)
RIBBON_MID = np.array([0.82, 0.18, 0.32], np.float32)
RIBBON_HI = np.array([1.00, 0.62, 0.68], np.float32)

SPARK_GOLD = np.array([1.00, 0.86, 0.52], np.float32)
BABY_WHITE = np.array([1.00, 0.96, 0.92], np.float32)

ROSE_PALETTES = [
    (np.array([0.36, 0.03, 0.10], np.float32), np.array([0.84, 0.12, 0.28], np.float32), np.array([1.00, 0.58, 0.68], np.float32)),
    (np.array([0.48, 0.08, 0.22], np.float32), np.array([0.92, 0.30, 0.48], np.float32), np.array([1.00, 0.76, 0.82], np.float32)),
    (np.array([0.52, 0.24, 0.22], np.float32), np.array([0.96, 0.58, 0.54], np.float32), np.array([1.00, 0.90, 0.80], np.float32)),
]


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


def build_bouquet_rose(radius: int, palette_idx: int, seed: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds one sculpted layered rose blossom sprite with spiral petal shading."""
    rng = np.random.default_rng(seed)
    c_deep, c_mid, c_hi = ROSE_PALETTES[palette_idx % len(ROSE_PALETTES)]
    pad = max(8, radius // 4)
    size = 2 * (radius + pad)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    cx = (size - 1) * 0.5
    dx = (xx - cx) / max(1.0, float(radius))
    dy = (yy - cx) / max(1.0, float(radius))
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)
    p0 = float(rng.uniform(0.0, TAU))

    # Layered overlapping phyllotaxis petals creating lush rosette silhouette
    rgb = np.zeros((size, size, 3), np.float32)
    alpha = np.zeros((size, size), np.float32)

    rings = [
        (5, 0.90, 0.44, 0.25, 0.0),
        (6, 0.72, 0.39, 0.45, 0.55),
        (5, 0.52, 0.34, 0.68, 1.15),
        (4, 0.34, 0.27, 0.88, 1.75),
    ]
    for count, dist, rad_p, shade_bias, phase_off in rings:
        for k in range(count):
            a = p0 + phase_off + k * TAU / count + float(rng.uniform(-0.08, 0.08))
            px = math.cos(a) * dist * 0.56
            py = math.sin(a) * dist * 0.56
            # Local rotated ellipse coordinates per petal
            ca, sa = math.cos(-a), math.sin(-a)
            lx = (dx - px) * ca - (dy - py) * sa
            ly = (dx - px) * sa + (dy - py) * ca
            pd = np.sqrt((lx / (rad_p * 0.72)) ** 2 + (ly / (rad_p * 1.12)) ** 2)
            # Subtle scalloped ruffled petal edge
            ruffle = 0.06 * np.sin(np.arctan2(ly, lx) * 4.0 + k * 1.7)
            mask = smoothstep(1.04 + ruffle, 0.86 + ruffle, pd)
            if not np.any(mask > 0.01):
                continue
            rim = smoothstep(0.68, 0.98, pd)
            cup = np.clip(0.35 + 0.50 * (lx / max(0.05, rad_p) + 0.45) + 0.15 * shade_bias, 0.0, 1.0)
            p_col = mix(c_deep, c_mid, smoothstep(0.05, 0.65, cup))
            p_col = mix(p_col, c_hi, np.clip(rim * 0.72 + (1.0 - shade_bias) * 0.20, 0.0, 1.0))
            # Soft contact shadow beneath overlapping petal edge
            rgb = rgb * (1.0 - mask[..., None]) + p_col * mask[..., None]
            alpha = np.maximum(alpha, mask)

    # Spiral center core bud with golden velvet glow
    core_swirl = 0.5 + 0.5 * np.sin(r * 24.0 + ang * 2.0 + p0)
    core_mask = smoothstep(0.28, 0.08, r)
    core_col = mix(c_deep * 0.85, c_hi, smoothstep(0.2, 0.95, core_swirl) * 0.65)
    rgb = rgb * (1.0 - core_mask[..., None]) + core_col * core_mask[..., None]
    alpha = np.maximum(alpha, core_mask)

    mat = np.where(alpha > 0.26, ROSE_M, BG_M).astype(np.uint8)
    return np.clip(rgb, 0.0, 1.35).astype(np.float32), alpha.astype(np.float32), mat


def build_leaf_sprite(length: int, width: int, seed: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a curved serrated emerald foliage leaf."""
    w = max(22, int(width))
    h = max(36, int(length))
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = yy / max(1.0, h - 1)
    v = (xx - (w - 1) * 0.5) / max(1.0, (w - 1) * 0.45)
    # Teardrop leaf envelope with soft serration
    base_env = np.clip(np.sin(math.pi * u), 0.0, 1.0) ** 0.72
    serr = 1.0 + 0.08 * np.sin(u * 26.0 + seed)
    env = base_env * serr
    mask = smoothstep(env + 0.08, env - 0.08, np.abs(v))
    vein = np.exp(-((v / 0.12) ** 2)) * 0.45
    lit = np.clip(0.30 + 0.48 * (1.0 - u) + 0.22 * (1.0 - np.abs(v)) + vein, 0.0, 1.0)
    rgb = mix(STEM_DARK, STEM_LIGHT, lit)
    mat = np.where(mask > 0.28, LEAF_M, BG_M).astype(np.uint8)
    return rgb.astype(np.float32), mask.astype(np.float32), mat


class Scene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.rng = np.random.default_rng(SEED)
        s = width / 420.0
        self.s = s
        self.cx = width * 0.5

        # Precompute 11 rose blossoms arranged in an overflowing dome bouquet
        rose_specs = [
            # (dx, y, radius, palette_idx, t0)
            (-112, 224, 34, 1, 2.2),
            (114, 228, 33, 2, 2.3),
            (-64, 168, 36, 0, 1.8),
            (66, 172, 36, 1, 1.9),
            (0, 148, 38, 2, 1.6),
            (-88, 272, 34, 0, 2.4),
            (88, 272, 34, 0, 2.5),
            (-42, 232, 38, 2, 1.4),
            (44, 234, 38, 0, 1.5),
            (0, 206, 42, 1, 1.2),
            (0, 278, 39, 0, 2.1),
        ]
        self.roses = [
            (build_bouquet_rose(int(rad * s), p_idx, 300 + i * 29), self.cx + dx * s, y * s, t0, float(self.rng.uniform(0, TAU)))
            for i, (dx, y, rad, p_idx, t0) in enumerate(rose_specs)
        ]

        # Precompute emerald foliage fan framing the roses
        self.leaf_spr_l = build_leaf_sprite(int(96 * s), int(48 * s), 7)
        self.leaf_spr_r = build_leaf_sprite(int(90 * s), int(44 * s), 19)
        self.leaf_specs = [
            (-128, 260, -0.78, 0.9),
            (128, 258, 0.78, 0.9),
            (-104, 180, -0.46, 1.0),
            (106, 180, 0.46, 1.0),
            (-144, 218, -1.05, 1.1),
            (142, 218, 1.05, 1.1),
            (-46, 134, -0.25, 1.2),
            (48, 134, 0.25, 1.2),
        ]

        # Precompute delicate baby's-breath clusters
        self.babies = []
        for _ in range(38):
            ang = float(self.rng.uniform(-math.pi * 0.92, -math.pi * 0.08))
            rad = float(self.rng.uniform(55.0, 148.0)) * s
            bx = self.cx + math.cos(ang) * rad * 1.08
            by = 282 * s + math.sin(ang) * rad * 0.96
            self.babies.append((bx, by, float(self.rng.uniform(1.8, 3.2)) * s, float(self.rng.uniform(0, TAU))))

        # Precompute static parchment wrapping cone + soft creases
        self._build_wrap_layer()

        # Floating golden sparkles & drifting petals
        n_sp = 54
        self.sp_x = self.rng.uniform(16.0, width - 16.0, n_sp).astype(np.float32)
        self.sp_y = self.rng.uniform(24.0, height - 30.0, n_sp).astype(np.float32)
        self.sp_ph = self.rng.uniform(0.0, TAU, n_sp).astype(np.float32)
        self.sp_spd = self.rng.uniform(8.0, 24.0, n_sp).astype(np.float32)

        n_pt = 22
        self.pt_x = self.rng.uniform(20.0, width - 20.0, n_pt).astype(np.float32)
        self.pt_y = self.rng.uniform(0.0, height, n_pt).astype(np.float32)
        self.pt_spd = self.rng.uniform(16.0, 34.0, n_pt).astype(np.float32)
        self.pt_ph = self.rng.uniform(0.0, TAU, n_pt).astype(np.float32)

    def _build_wrap_layer(self) -> None:
        h, w = self.height, self.width
        s = self.s
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        dx = (xx - self.cx) / s
        # Flared layered bouquet cone wrapping from waist (y=415) up to shoulder (y=235) and skirt down to y=515
        y_top_back = 185.0 + 0.0022 * (dx ** 2)
        y_waist = 416.0
        half_w_top = np.clip(46.0 + (y_waist - yy / s) * 0.62, 34.0, 172.0)
        half_w_bot = np.clip(38.0 + (yy / s - y_waist) * 0.24, 34.0, 68.0)
        cone_hw = np.where(yy / s < y_waist, half_w_top, half_w_bot)
        # Flared outer paper ears on left and right
        edge_wave = 8.0 * np.sin((yy / s) * 0.045) * smoothstep(y_waist, 240.0, yy / s)
        wrap_mask = (
            smoothstep(cone_hw + edge_wave + 3.0, cone_hw + edge_wave - 3.0, np.abs(dx))
            * smoothstep(y_top_back - 4.0, y_top_back + 6.0, yy / s)
            * smoothstep(516.0, 496.0, yy / s)
        )
        # Front overlap fold V-shape
        front_edge = 296.0 + 0.72 * np.abs(dx)
        front_mask = wrap_mask * smoothstep(front_edge - 4.0, front_edge + 5.0, yy / s)
        fold_shade = 0.5 + 0.5 * np.cos(dx * 0.095 + np.sin(yy * 0.02) * 0.8)
        wrap_lit = np.clip(0.24 + 0.42 * fold_shade + 0.30 * (1.0 - np.abs(dx) / np.maximum(cone_hw, 40.0)), 0.0, 1.0)
        # Golden-cream rim on outer paper edges
        rim = smoothstep(cone_hw - 12.0, cone_hw - 2.0, np.abs(dx)) * wrap_mask
        wrap_col = mix(WRAP_DARK, WRAP_MID, smoothstep(0.08, 0.62, wrap_lit))
        wrap_col = mix(wrap_col, WRAP_CREAM, np.clip(rim * 0.65 + smoothstep(0.68, 0.98, wrap_lit) * 0.42, 0.0, 1.0))
        self.back_wrap_rgb = (wrap_col * 0.72).astype(np.float32)
        self.back_wrap_a = (wrap_mask * (1.0 - front_mask * 0.5)).astype(np.float32)
        self.front_wrap_rgb = (wrap_col * 1.04).astype(np.float32)
        self.front_wrap_a = front_mask.astype(np.float32)

        # Satin ribbon band & double bow at the waist
        band_mask = wrap_mask * smoothstep(14.0, 6.0, np.abs(yy / s - y_waist))
        # Left & right bow loops
        dl = np.sqrt(((dx + 32.0) / 28.0) ** 2 + ((yy / s - y_waist + 2.0) / 14.0) ** 2)
        dr = np.sqrt(((dx - 32.0) / 28.0) ** 2 + ((yy / s - y_waist + 2.0) / 14.0) ** 2)
        knot = np.sqrt((dx / 12.0) ** 2 + ((yy / s - y_waist) / 11.0) ** 2)
        # Flowing tails curving down
        tail_l_x = -8.0 - (yy / s - y_waist) * 0.34 + 6.0 * np.sin((yy / s - y_waist) * 0.08)
        tail_r_x = 8.0 + (yy / s - y_waist) * 0.32 + 5.0 * np.sin((yy / s - y_waist) * 0.08)
        tails = (
            smoothstep(10.0, 4.0, np.abs(dx - tail_l_x))
            + smoothstep(10.0, 4.0, np.abs(dx - tail_r_x))
        ) * smoothstep(y_waist, y_waist + 8.0, yy / s) * smoothstep(508.0, 480.0, yy / s)

        rib_mask = np.clip(
            np.maximum(
                np.maximum(band_mask, smoothstep(1.05, 0.72, dl)),
                np.maximum(smoothstep(1.05, 0.72, dr), smoothstep(1.05, 0.72, knot)),
            ),
            0.0,
            1.0,
        )
        rib_mask = np.maximum(rib_mask, np.clip(tails, 0.0, 1.0))
        rib_sheen = np.clip(0.32 + 0.55 * np.exp(-((np.abs(yy / s - y_waist + 2.0)) / 9.0) ** 2) + 0.28 * np.cos(dx * 0.14), 0.0, 1.0)
        rib_col = mix(RIBBON_DEEP, RIBBON_MID, smoothstep(0.05, 0.62, rib_sheen))
        rib_col = mix(rib_col, RIBBON_HI, smoothstep(0.70, 0.99, rib_sheen))
        self.ribbon_rgb = rib_col.astype(np.float32)
        self.ribbon_a = rib_mask.astype(np.float32)

    def _blit_sprite(self, canvas: np.ndarray, mat_buf: np.ndarray, sprite, cx: float, cy: float, scale: float, fade: float, angle: float = 0.0) -> None:
        if fade <= 0.01 or scale <= 0.05:
            return
        rgb, alpha, mat = sprite
        sh, sw = rgb.shape[:2]
        if abs(angle) < 1e-3:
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
            shown = (s_a > 0.28) & (s_m > 0)
            mat_buf[ly0:ly1, lx0:lx1][shown] = s_m[shown]
            return

        # Rotated blit for angled leaves
        rad = math.hypot(sw, sh) * 0.5 * scale
        lx0, lx1 = max(0, int(cx - rad)), min(self.width, int(cx + rad) + 1)
        ly0, ly1 = max(0, int(cy - rad)), min(self.height, int(cy + rad) + 1)
        if lx0 >= lx1 or ly0 >= ly1:
            return
        dx = (np.arange(lx0, lx1, dtype=np.float32)[None, :] - cx) / max(0.05, scale)
        dy = (np.arange(ly0, ly1, dtype=np.float32)[:, None] - cy) / max(0.05, scale)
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

    def _draw_babies_and_sparkles(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        bf = ease(2.0, 3.6, t_sec)
        if bf > 0.01:
            for bx, by, rad, ph in self.babies:
                sway = math.sin(t_sec * 1.1 + ph) * 1.6
                tw = 0.78 + 0.22 * math.sin(t_sec * 2.1 + ph)
                amt = float(bf * tw * 1.05)
                x, y = bx + sway, by
                reach = max(2, math.ceil(rad * 1.8))
                x0, x1 = max(0, int(x) - reach), min(self.width, int(x) + reach + 1)
                y0, y1 = max(0, int(y) - reach), min(self.height, int(y) + reach + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                dx = np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - x
                dy = np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - y
                g = (amt * np.exp(-(dx * dx + dy * dy) / max(1.0, rad * rad))).astype(np.float32)
                canvas[y0:y1, x0:x1] += g[..., None] * BABY_WHITE
                mat_buf[y0:y1, x0:x1][g > 0.34] = SPARK_M

        sf = ease(0.4, 2.0, t_sec)
        if sf > 0.01:
            for sx, sy, ph, spd in zip(self.sp_x, self.sp_y, self.sp_ph, self.sp_spd):
                tw = max(0.0, 0.42 + 0.58 * math.sin(t_sec * 2.2 + float(ph))) ** 1.8
                amt = float(tw * sf * 0.92)
                if amt < 0.08:
                    continue
                y = (float(sy) - t_sec * float(spd) * 0.32) % self.height
                x = float(sx) + math.sin(t_sec * 0.9 + float(ph)) * 10.0
                ix, iy = int(x), int(y)
                if 2 <= ix < self.width - 2 and 2 <= iy < self.height - 2:
                    canvas[iy - 1:iy + 2, ix - 1:ix + 2] += amt * 0.35 * SPARK_GOLD
                    canvas[iy, ix] += amt * 0.95 * SPARK_GOLD
                    mat_buf[iy, ix] = SPARK_M

        # Drifting crimson-rose petals
        pf = ease(2.8, 4.4, t_sec)
        if pf > 0.01:
            for px, py, spd, ph in zip(self.pt_x, self.pt_y, self.pt_spd, self.pt_ph):
                x = (float(px) + math.sin(t_sec * 1.1 + float(ph)) * 18.0) % self.width
                y = (float(py) + t_sec * float(spd)) % self.height
                reach = 4
                x0, x1 = max(0, int(x) - reach), min(self.width, int(x) + reach + 1)
                y0, y1 = max(0, int(y) - reach), min(self.height, int(y) + reach + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                dx = np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - x
                dy = np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - y
                dot = (pf * 0.85 * np.exp(-((dx / 2.2) ** 2 + (dy / 1.4) ** 2))).astype(np.float32)
                canvas[y0:y1, x0:x1] += dot[..., None] * ROSE_PALETTES[1][1]
                mat_buf[y0:y1, x0:x1][dot > 0.30] = ROSE_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        canvas = np.zeros((self.height, self.width, 3), np.float32)
        mat_buf = np.zeros((self.height, self.width), np.uint8)

        # Back wrapping paper cone
        wf = ease(0.2, 1.8, t_sec)
        if wf > 0.01:
            a = self.back_wrap_a * np.float32(wf)
            canvas[:] = canvas * (1.0 - a[..., None]) + self.back_wrap_rgb * a[..., None]
            mat_buf[a > 0.25] = WRAP_M

        # Foliage leaves fanning out behind roses
        sway = math.sin(t_sec * 0.7) * 0.03 * ease(2.8, 5.0, t_sec)
        for idx, (dx, y, ang, t0) in enumerate(self.leaf_specs):
            lf = ease(t0, t0 + 1.2, t_sec)
            spr = self.leaf_spr_l if idx % 2 == 0 else self.leaf_spr_r
            self._blit_sprite(canvas, mat_buf, spr, self.cx + dx * self.s, y * self.s, 0.55 + 0.45 * lf, lf, ang + sway)

        # Rose blossoms blooming layer by layer
        bob = math.sin(t_sec * 0.85) * 1.6 * ease(3.0, 5.0, t_sec)
        for spr, rx, ry, t0, ph in self.roses:
            rf = ease(t0, t0 + 1.25, t_sec)
            self._blit_sprite(canvas, mat_buf, spr, rx, ry + bob + math.sin(t_sec * 1.1 + ph) * 1.1, 0.35 + 0.65 * rf, rf)

        # Front wrapping overlap & satin bow
        ff = ease(0.8, 2.2, t_sec)
        if ff > 0.01:
            a = self.front_wrap_a * np.float32(ff)
            canvas[:] = canvas * (1.0 - a[..., None]) + self.front_wrap_rgb * a[..., None]
            mat_buf[a > 0.25] = WRAP_M

        rbf = ease(2.2, 3.6, t_sec)
        if rbf > 0.01:
            a = self.ribbon_a * np.float32(rbf)
            canvas[:] = canvas * (1.0 - a[..., None]) + self.ribbon_rgb * a[..., None]
            mat_buf[a > 0.28] = RIBBON_M

        self._draw_babies_and_sparkles(canvas, mat_buf, t_sec)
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
        self.letters = np.full((SPARK_M + 1, self.rows, self.cols), self.blank, np.intp)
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
            spark = cell_kind.ravel()[edge] == SPARK_M
            char.reshape(-1)[edge] = np.where(spark, char.ravel()[edge], self.edge_codes[np.argmax(match, axis=1)])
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

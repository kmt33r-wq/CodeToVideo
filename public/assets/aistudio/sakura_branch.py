from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 21

USERNAME = "ahm3d.dev"
FONT_NAMES = "jetbrainsmono,dejavusansmono,consolas,couriernew,monospace"

# ASCII mosaic & optical grading parameters
CHAR_SIZE = 5
LINE_HEIGHT = 0.90
BOLD = True
CELL_SAMPLES = (3, 5)
CELL_FILL = 0.62
BRIGHTNESS = 1.36
SHARPNESS = 0.84
GLOW_INTENSITY = 0.92
GLOW_TINT = 0.34
EDGE_CONTRAST, EDGE_SHARE = 0.08, 0.28
EDGE_FILL = 0.30
EDGE_LIGHT = 1.16
DARKEST_LETTER = 0.032

BLOOM_SCALE = 3
BLOOM_THRESHOLD = 0.28
BLOOM_CEILING = 1.60
BLOOM_RADII = (2.0, 5.5, 12.5)
BLOOM_GAINS = (0.46, 0.36, 0.22)
BLOOM_TINT = (1.00, 0.72, 0.84)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs
BG_M = 0
BARK_M = 1
TWIG_M = 2
PETAL_DEEP_M = 3
PETAL_M = 4
PETAL_RIM_M = 5
STAMEN_M = 6
BUD_M = 7
SPARK_M = 8

WORDS = {
    BARK_M: "cherrybark",
    TWIG_M: "darkbranch",
    PETAL_DEEP_M: "roseblush",
    PETAL_M: "sakurapetal",
    PETAL_RIM_M: "softivory",
    STAMEN_M: "goldpollen",
    BUD_M: "springbud",
    SPARK_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette (linear-friendly RGB 0..1)
BARK_DARK = np.array([0.11, 0.068, 0.062], np.float32)
BARK_MID = np.array([0.24, 0.145, 0.125], np.float32)
BARK_RIM = np.array([0.48, 0.34, 0.31], np.float32)

PETAL_HEART = np.array([0.62, 0.16, 0.31], np.float32)
PETAL_ROSE = np.array([0.92, 0.44, 0.59], np.float32)
PETAL_BLUSH = np.array([0.99, 0.76, 0.84], np.float32)
PETAL_IVORY = np.array([1.00, 0.94, 0.96], np.float32)

BUD_CORE = np.array([0.74, 0.21, 0.37], np.float32)
BUD_TIP = np.array([0.97, 0.62, 0.74], np.float32)
CALYX_COLOR = np.array([0.36, 0.19, 0.18], np.float32)

GOLD_STAMEN = np.array([1.00, 0.84, 0.42], np.float32)
AMBER_CENTER = np.array([0.86, 0.44, 0.24], np.float32)
MOON_DUST = np.array([1.00, 0.88, 0.92], np.float32)
GOLD_DUST = np.array([1.00, 0.86, 0.58], np.float32)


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


def sample_cubic(p0, p1, p2, p3, count: int) -> np.ndarray:
    t = np.linspace(0.0, 1.0, count, dtype=np.float32)[:, None]
    u = 1.0 - t
    pts = (
        (u ** 3) * np.array(p0, np.float32)
        + 3.0 * (u ** 2) * t * np.array(p1, np.float32)
        + 3.0 * u * (t ** 2) * np.array(p2, np.float32)
        + (t ** 3) * np.array(p3, np.float32)
    )
    return pts


def build_sakura_blossom(size: int, seed: int, openness: float = 1.0) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a 5-petal notched cherry blossom sprite with stamens and velvety shading."""
    rng = np.random.default_rng(seed)
    n = max(24, int(size))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    cx = (n - 1) * 0.5
    ny = (yy - cx) / max(1.0, cx * 0.90)
    nx = (xx - cx) / max(1.0, cx * 0.90)

    rgb = np.zeros((n, n, 3), np.float32)
    alpha = np.zeros((n, n), np.float32)
    mat = np.zeros((n, n), np.uint8)

    rot0 = float(rng.uniform(0.0, TAU))
    tilt_y = float(rng.uniform(0.76, 1.0))

    # Draw 5 softly overlapping notched petals
    for i in range(5):
        ang = rot0 + i * (TAU / 5.0) + float(rng.uniform(-0.07, 0.07))
        ca, sa = math.cos(ang), math.sin(ang)
        px = (nx * ca + (ny / tilt_y) * sa)
        py = (-nx * sa + (ny / tilt_y) * ca)

        # Petal extends along +px axis from origin
        r = np.hypot(px, py)
        theta = np.arctan2(py, np.maximum(px, -0.25))
        # Characteristic sakura notch at petal tip (theta ~ 0)
        tip_notch = 0.14 * np.exp(-((theta / 0.14) ** 2))
        petal_len = (0.86 + 0.10 * math.sin(i * 2.1 + seed)) * (0.45 + 0.55 * openness)
        width_env = np.clip(np.cos(np.clip(theta / 0.78, -1.57, 1.57)), 0.0, 1.0) ** 0.78
        edge = petal_len * (width_env - tip_notch * smoothstep(0.3, 0.9, r / max(0.2, petal_len)))
        mask = (px > -0.06) & (r < edge)
        p_alpha = smoothstep(edge, edge - 0.08, r) * smoothstep(-0.06, 0.06, px) * (r > 0.02)

        t_rad = np.clip(r / max(0.2, petal_len), 0.0, 1.0)
        # Subtle silk veins along each petal
        vein = 0.5 + 0.5 * np.sin(theta * 18.0 + t_rad * 2.4)
        vein_w = 0.07 * (1.0 - t_rad) * vein

        col = mix(PETAL_HEART, PETAL_ROSE, smoothstep(0.05, 0.36, t_rad))
        col = mix(col, PETAL_BLUSH, smoothstep(0.30, 0.72, t_rad))
        col = mix(col, PETAL_IVORY, smoothstep(0.68, 0.98, t_rad))
        col *= (0.86 + 0.18 * (0.5 - 0.5 * math.sin(ang - 0.8)) + vein_w)[..., None]
        # Rim light on top edges
        rim = smoothstep(0.84, 0.99, t_rad) * max(0.35, 0.65 - 0.35 * math.sin(ang))
        col += (rim * 0.14)[..., None] * PETAL_IVORY

        # Depth bias so adjacent petals cast soft shadow onto neighbors
        shadow = 0.84 + 0.16 * smoothstep(-0.22, 0.25, py)
        col *= shadow[..., None]

        # Composite onto sprite
        keep = p_alpha > 0.01
        if np.any(keep):
            a_new = p_alpha[keep]
            a_old = alpha[keep]
            w_out = a_new + a_old * (1.0 - a_new)
            rgb[keep] = (col[keep] * a_new[..., None] + rgb[keep] * (a_old * (1.0 - a_new))[..., None]) / np.maximum(w_out, 1e-5)[..., None]
            alpha[keep] = w_out
            p_mat = np.where(t_rad < 0.30, PETAL_DEEP_M, np.where(t_rad > 0.78, PETAL_RIM_M, PETAL_M))
            mat[keep] = np.where(a_new > 0.35, p_mat[keep], mat[keep])

    # Warm crimson-amber center disc
    rr = np.hypot(nx, ny / tilt_y)
    disc = smoothstep(0.24, 0.04, rr)
    if np.any(disc > 0.01):
        col = mix(PETAL_HEART, AMBER_CENTER, smoothstep(0.18, 0.02, rr))
        rgb = rgb * (1.0 - disc[..., None] * 0.75) + col * (disc[..., None] * 0.75)
        mat[disc > 0.4] = PETAL_DEEP_M

    # Delicate radiating stamens with golden pollen tips
    stamen_count = int(rng.integers(9, 14))
    for j in range(stamen_count):
        sa = j * (TAU / stamen_count) + float(rng.uniform(-0.18, 0.18))
        slen = float(rng.uniform(0.18, 0.34)) * (0.5 + 0.5 * openness)
        steps = 8
        for k in range(1, steps + 1):
            u = k / steps
            sx = cx + math.cos(sa) * slen * u * cx * 0.90
            sy = cx + math.sin(sa) * slen * u * tilt_y * cx * 0.90
            ix, iy = int(round(sx)), int(round(sy))
            if 0 <= ix < n and 0 <= iy < n:
                if k < steps:
                    rgb[iy, ix] = np.maximum(rgb[iy, ix], PETAL_IVORY * 0.85)
                    alpha[iy, ix] = max(alpha[iy, ix], 0.85)
                else:
                    for oy in range(-1, 2):
                        for ox in range(-1, 2):
                            tx, ty = ix + ox, iy + oy
                            if 0 <= tx < n and 0 <= ty < n:
                                fall = math.exp(-(ox * ox + oy * oy) / 1.3)
                                rgb[ty, tx] = rgb[ty, tx] * (1.0 - fall * 0.9) + GOLD_STAMEN * (fall * 1.15)
                                alpha[ty, tx] = max(alpha[ty, tx], fall)
                                if fall > 0.4:
                                    mat[ty, tx] = STAMEN_M

    return np.clip(rgb, 0.0, 1.4), np.clip(alpha, 0.0, 1.0), mat


def build_single_petal(size: int, seed: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a small drifting sakura petal sprite."""
    n = max(12, int(size))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    c = (n - 1) * 0.5
    nx = (xx - c) / max(1.0, c)
    ny = (yy - c) / max(1.0, c)
    # Teardrop with tip notch
    d = np.hypot(nx * 0.95, (ny - 0.05) * 1.35)
    notch = 0.22 * np.exp(-((nx / 0.25) ** 2)) * smoothstep(0.1, 0.75, ny)
    alpha = smoothstep(0.86 - notch, 0.56 - notch, d)
    t = np.clip((ny + 0.8) / 1.6, 0.0, 1.0)
    rgb = mix(PETAL_ROSE, PETAL_IVORY, smoothstep(0.15, 0.95, t))
    mat = np.where(alpha > 0.25, PETAL_M, BG_M).astype(np.uint8)
    return rgb.astype(np.float32), alpha.astype(np.float32), mat


def build_bud(size: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a closed sakura flower bud with dark calyx base."""
    n = max(12, int(size))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    c = (n - 1) * 0.5
    nx = (xx - c) / max(1.0, c)
    ny = (yy - c) / max(1.0, c)
    width = 0.48 * np.clip(1.0 - ny * 0.35, 0.2, 1.2)
    d = np.hypot(nx / width, (ny + 0.05) / 0.85)
    alpha = smoothstep(1.0, 0.65, d)
    t = np.clip((0.7 - ny) / 1.4, 0.0, 1.0)
    rgb = mix(CALYX_COLOR, BUD_CORE, smoothstep(0.0, 0.38, t))
    rgb = mix(rgb, BUD_TIP, smoothstep(0.45, 0.95, t))
    mat = np.where(alpha > 0.25, BUD_M, BG_M).astype(np.uint8)
    return rgb.astype(np.float32), alpha.astype(np.float32), mat


class Scene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.rng = np.random.default_rng(SEED)
        s = width / 420.0

        # Sculptural sweeping cherry branch + 3 secondary twigs
        self.branches = [
            # Main trunk/bough curving from lower-left to upper-right
            (
                sample_cubic((-18 * s, 455 * s), (105 * s, 365 * s), (190 * s, 260 * s), (365 * s, 118 * s), 130),
                18.0 * s,
                3.2 * s,
                0.0,
                2.5,
                BARK_M,
            ),
            # Upper-left fork
            (
                sample_cubic((132 * s, 318 * s), (112 * s, 248 * s), (78 * s, 185 * s), (42 * s, 132 * s), 70),
                8.5 * s,
                1.9 * s,
                0.9,
                2.8,
                TWIG_M,
            ),
            # Right-lower trailing branch
            (
                sample_cubic((196 * s, 248 * s), (262 * s, 242 * s), (326 * s, 260 * s), (392 * s, 232 * s), 72),
                7.2 * s,
                1.7 * s,
                1.2,
                3.2,
                TWIG_M,
            ),
            # High delicate shoot
            (
                sample_cubic((232 * s, 218 * s), (238 * s, 165 * s), (212 * s, 116 * s), (196 * s, 72 * s), 55),
                5.0 * s,
                1.4 * s,
                1.4,
                3.1,
                TWIG_M,
            ),
        ]

        # Precompute blossom clusters along the branches
        anchor_specs = [
            (72, 392, 46, 2.2), (106, 355, 58, 2.5), (144, 306, 64, 2.8),
            (182, 262, 62, 3.0), (222, 224, 68, 3.3), (262, 186, 56, 3.6),
            (305, 152, 60, 3.9), (346, 126, 48, 4.2), (114, 254, 46, 3.1),
            (84, 200, 56, 3.4), (58, 154, 48, 3.7), (258, 248, 50, 3.5),
            (308, 252, 54, 3.8), (356, 244, 44, 4.1), (226, 168, 48, 3.7),
            (210, 116, 46, 4.0), (196, 84, 40, 4.3), (156, 336, 44, 3.2),
            (192, 286, 48, 3.5), (278, 206, 44, 3.9), (326, 170, 40, 4.2),
        ]
        self.blossoms = []
        for idx, (ax, ay, sz, t0) in enumerate(anchor_specs):
            jx = float(self.rng.uniform(-12, 12)) * s
            jy = float(self.rng.uniform(-12, 12)) * s
            b_size = max(24, int(round(sz * s * float(self.rng.uniform(0.84, 1.12)))))
            sprite = build_sakura_blossom(b_size, seed=100 + idx * 17, openness=1.0)
            self.blossoms.append((ax * s + jx, ay * s + jy, sprite, t0 + float(self.rng.uniform(0.0, 0.7)), idx))

        # Buds nestled around clusters
        bud_sprite_sm = build_bud(max(12, int(round(16 * s))))
        bud_sprite_md = build_bud(max(14, int(round(20 * s))))
        self.buds = []
        for idx in range(18):
            bx = float(self.rng.uniform(42, 378)) * s
            by = float(self.rng.uniform(75, 415)) * s
            if abs((by - (440 - bx * 0.92) * s)) < 110 * s:
                self.buds.append((bx, by, bud_sprite_sm if idx % 2 == 0 else bud_sprite_md, 2.4 + idx * 0.14))

        # Drifting sakura petals
        n_petals = 26
        self.petal_sprites = [build_single_petal(max(10, int(round((11 + (k % 3) * 4) * s))), seed=400 + k) for k in range(3)]
        self.petals_x = self.rng.uniform(10.0, width - 10.0, n_petals).astype(np.float32)
        self.petals_y = self.rng.uniform(-40.0, height + 20.0, n_petals).astype(np.float32)
        self.petals_spd = self.rng.uniform(16.0, 34.0, n_petals).astype(np.float32)
        self.petals_ph = self.rng.uniform(0.0, TAU, n_petals).astype(np.float32)
        self.petals_kind = self.rng.integers(0, 3, n_petals)

        # Ambient dust & moonlit sparkles
        n_dust = 58
        self.dust_x = self.rng.uniform(8.0, width - 8.0, n_dust).astype(np.float32)
        self.dust_y = self.rng.uniform(12.0, height - 16.0, n_dust).astype(np.float32)
        self.dust_ph = self.rng.uniform(0.0, TAU, n_dust).astype(np.float32)
        self.dust_sp = self.rng.uniform(0.55, 1.35, n_dust).astype(np.float32)
        self.dust_rad = (0.75 + 2.1 * self.rng.random(n_dust) ** 2.4).astype(np.float32)
        self.dust_warm = self.rng.random(n_dust) < 0.42

        self.spark_pts = [
            (0.24, 0.28), (0.48, 0.22), (0.76, 0.24), (0.62, 0.42),
            (0.32, 0.56), (0.82, 0.48), (0.18, 0.72), (0.68, 0.68),
            (0.42, 0.44), (0.54, 0.14), (0.88, 0.30), (0.28, 0.36),
        ]
        self.spark_ph = self.rng.uniform(0.0, TAU, len(self.spark_pts)).astype(np.float32)

    def _draw_branch(self, canvas: np.ndarray, mat_buf: np.ndarray, pts, r0, r1, t_start, t_end, mat_id, t_sec: float) -> None:
        prog = ease(t_start, t_end, t_sec)
        if prog <= 0.005:
            return
        count = max(2, int(round(len(pts) * prog)))
        for i in range(count):
            u = i / max(1, len(pts) - 1)
            r = float(r0 + (r1 - r0) * (u ** 0.78))
            px, py = float(pts[i, 0]), float(pts[i, 1])
            reach = max(1, math.ceil(r + 1.5))
            x0, x1 = max(0, int(px) - reach), min(self.width, int(px) + reach + 1)
            y0, y1 = max(0, int(py) - reach), min(self.height, int(py) + reach + 1)
            if x0 >= x1 or y0 >= y1:
                continue
            gx = np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - px
            gy = np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - py
            dist = np.hypot(gx, gy)
            a = smoothstep(r + 0.7, max(0.0, r - 0.8), dist)
            if not np.any(a > 0.01):
                continue
            # Cylindrical bark lighting with upper-right moonlight rim
            nx = gx / max(1.0, r)
            ny = gy / max(1.0, r)
            grain = 0.08 * np.sin(u * 28.0 + ny * 3.5)
            lit = np.clip(0.45 + 0.45 * (nx * 0.45 - ny * 0.78) + grain, 0.0, 1.0)
            col = mix(BARK_DARK, BARK_MID, lit)
            rim = smoothstep(0.62, 0.96, -ny * 0.8 + nx * 0.35)
            col = mix(col, BARK_RIM, rim * 0.55)
            dst = canvas[y0:y1, x0:x1]
            dst[:] = dst * (1.0 - a[..., None]) + col * a[..., None]
            mat_buf[y0:y1, x0:x1][a > 0.35] = mat_id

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
        shown = (s_a > 0.32) & (s_m > 0)
        mat_buf[ly0:ly1, lx0:lx1][shown] = s_m[shown]

    def _draw_atmosphere(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        # Drifting sakura petals
        p_fade = ease(3.2, 5.5, t_sec)
        if p_fade > 0.01:
            for k in range(len(self.petals_x)):
                ph = float(self.petals_ph[k])
                spd = float(self.petals_spd[k])
                px = (float(self.petals_x[k]) + t_sec * 9.5 + math.sin(t_sec * 1.1 + ph) * 18.0) % (self.width + 24) - 12
                py = (float(self.petals_y[k]) + t_sec * spd) % (self.height + 30) - 15
                sc = 0.72 + 0.36 * (0.5 + 0.5 * math.sin(t_sec * 1.8 + ph))
                self._blit_sprite(canvas, mat_buf, self.petal_sprites[int(self.petals_kind[k])], px, py, sc, p_fade * 0.88)

        # Ambient floating dust motes
        d_fade = ease(0.0, 1.6, t_sec)
        if d_fade > 0.01:
            for dx, dy, ph, sp, rad, warm in zip(
                self.dust_x, self.dust_y, self.dust_ph, self.dust_sp, self.dust_rad, self.dust_warm
            ):
                x = float(dx) + math.sin(t_sec * 0.6 * float(sp) + float(ph)) * 12.0
                y = (float(dy) - t_sec * 5.2 * float(sp)) % self.height
                tw = max(0.0, 0.48 + 0.52 * math.sin(t_sec * 1.8 * float(sp) + float(ph) * 2.0)) ** 1.5
                amt = float(d_fade * tw * 0.92)
                if amt < 0.06:
                    continue
                reach = max(1, math.ceil(float(rad) * 2.6))
                x0, x1 = max(0, int(x) - reach), min(self.width, int(x) + reach + 1)
                y0, y1 = max(0, int(y) - reach), min(self.height, int(y) + reach + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                gx = np.exp(-((np.arange(x0, x1, dtype=np.float32) + 0.5 - x) / float(rad)) ** 2)
                gy = np.exp(-((np.arange(y0, y1, dtype=np.float32) + 0.5 - y) / float(rad)) ** 2)
                spot = (amt * gy[:, None] * gx[None, :]).astype(np.float32)
                canvas[y0:y1, x0:x1] += spot[..., None] * (GOLD_DUST if warm else MOON_DUST)
                mat_buf[y0:y1, x0:x1][spot > 0.25] = SPARK_M

        # Twinkling cross-star glints
        sp_fade = ease(4.0, 6.2, t_sec)
        if sp_fade > 0.01:
            for (px, py), ph in zip(self.spark_pts, self.spark_ph):
                pulse = max(0.0, math.sin(t_sec * 2.1 + float(ph))) ** 4
                if pulse < 0.08:
                    continue
                x = float(px * self.width + math.sin(t_sec * 0.55 + float(ph)) * 5.0)
                y = float(py * self.height + math.cos(t_sec * 0.45 + float(ph)) * 5.0)
                arm = float(5.5 + 10.5 * pulse * sp_fade)
                reach = math.ceil(1.4 * arm)
                x0, x1 = max(0, int(x) - reach), min(self.width, int(x) + reach + 1)
                y0, y1 = max(0, int(y) - reach), min(self.height, int(y) + reach + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                dx = np.abs(np.arange(x0, x1, dtype=np.float32) + 0.5 - x)[None, :]
                dy = np.abs(np.arange(y0, y1, dtype=np.float32) + 0.5 - y)[:, None]
                star = np.exp(-(dy / 0.85) ** 2 - (dx / (0.55 * arm)) ** 2)
                star += np.exp(-(dx / 0.85) ** 2 - (dy / (0.55 * arm)) ** 2)
                star += 0.6 * np.exp(-(dx ** 2 + dy ** 2) / 5.5)
                star = (star * sp_fade * pulse * 1.1).astype(np.float32)
                canvas[y0:y1, x0:x1] += star[..., None] * PETAL_IVORY
                mat_buf[y0:y1, x0:x1][star > 0.30] = SPARK_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        canvas = np.zeros((self.height, self.width, 3), np.float32)
        mat_buf = np.zeros((self.height, self.width), np.uint8)

        # Gentle breeze sway after branch enters
        sway = math.sin(t_sec * 0.85) * 4.2 * ease(3.5, 6.5, t_sec)

        # Draw cherry branches
        for pts, r0, r1, t0, t1, mid in self.branches:
            self._draw_branch(canvas, mat_buf, pts, r0, r1, t0, t1, mid, t_sec)

        # Draw buds
        for bx, by, spr, t0 in self.buds:
            fade = ease(t0, t0 + 1.0, t_sec)
            self._blit_sprite(canvas, mat_buf, spr, bx + sway * 0.5, by, 0.6 + 0.4 * fade, fade)

        # Draw layered sakura blossoms blooming along branch
        for bx, by, spr, t0, idx in self.blossoms:
            fade = ease(t0, t0 + 1.4, t_sec)
            if fade <= 0.01:
                continue
            breath = 1.0 + 0.03 * math.sin(t_sec * 1.3 + idx * 0.9) * ease(4.5, 7.0, t_sec)
            sc = (0.35 + 0.65 * fade) * breath
            local_sway = sway * (0.45 + 0.55 * max(0.0, (420.0 - by) / 360.0))
            self._blit_sprite(canvas, mat_buf, spr, bx + local_sway, by + local_sway * 0.25, sc, fade)

        # Drifting petals, dust & sparkles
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
            star = cell_kind.ravel()[edge] == SPARK_M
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

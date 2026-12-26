from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 33

USERNAME = "ahm3d.dev"
FONT_NAMES = "jetbrainsmono,dejavusansmono,consolas,couriernew,monospace"

# ASCII mosaic & optical grading parameters
CHAR_SIZE = 5
LINE_HEIGHT = 0.90
BOLD = True
CELL_SAMPLES = (3, 5)
CELL_FILL = 0.63
BRIGHTNESS = 1.38
SHARPNESS = 0.85
GLOW_INTENSITY = 0.95
GLOW_TINT = 0.34
EDGE_CONTRAST, EDGE_SHARE = 0.08, 0.28
EDGE_FILL = 0.32
EDGE_LIGHT = 1.18
DARKEST_LETTER = 0.032

BLOOM_SCALE = 3
BLOOM_THRESHOLD = 0.26
BLOOM_CEILING = 1.65
BLOOM_RADII = (2.0, 5.5, 13.0)
BLOOM_GAINS = (0.48, 0.36, 0.24)
BLOOM_TINT = (0.94, 0.78, 0.96)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs
BG_M = 0
WATER_M = 1
PAD_M = 2
PETAL_OUTER_M = 3
PETAL_INNER_M = 4
GOLD_POD_M = 5
SPARK_M = 6

WORDS = {
    WATER_M: "stillripple",
    PAD_M: "lilyemerald",
    PETAL_OUTER_M: "lotusbloom",
    PETAL_INNER_M: "pearlpink",
    GOLD_POD_M: "goldenheart",
    SPARK_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette (linear-friendly RGB 0..1)
WATER_DEEP = np.array([0.02, 0.09, 0.14], np.float32)
WATER_GLOW = np.array([0.12, 0.44, 0.54], np.float32)
RIPPLE_ICE = np.array([0.42, 0.86, 0.90], np.float32)

PAD_DARK = np.array([0.04, 0.22, 0.17], np.float32)
PAD_MID = np.array([0.09, 0.44, 0.31], np.float32)
PAD_RIM = np.array([0.34, 0.72, 0.52], np.float32)

PETAL_MAGENTA = np.array([0.74, 0.18, 0.46], np.float32)
PETAL_PINK = np.array([0.96, 0.48, 0.70], np.float32)
PETAL_SOFT = np.array([1.00, 0.80, 0.90], np.float32)
PETAL_WHITE = np.array([1.00, 0.96, 0.99], np.float32)

GOLD_DEEP = np.array([0.82, 0.46, 0.10], np.float32)
GOLD_BRIGHT = np.array([1.00, 0.88, 0.44], np.float32)
DEW_LIGHT = np.array([0.86, 0.98, 1.00], np.float32)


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


def build_lily_pad(width: int, height: int, notch_angle: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a veined emerald lily pad with V-notch and moonlit rim."""
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    cx = (width - 1) * 0.5
    cy = (height - 1) * 0.5
    nx = (xx - cx) / max(1.0, cx * 0.94)
    ny = (yy - cy) / max(1.0, cy * 0.92)
    r = np.hypot(nx, ny)
    ang = np.arctan2(ny, nx)

    # Smooth V-shaped notch on pad perimeter
    da = np.abs(np.arctan2(np.sin(ang - notch_angle), np.cos(ang - notch_angle)))
    notch = smoothstep(0.10, 0.28, da)
    rim_wave = 0.96 + 0.03 * np.sin(ang * 11.0)
    alpha = smoothstep(rim_wave, rim_wave - 0.07, r) * notch

    # Radial emerald veins
    vein = 0.5 + 0.5 * np.cos(ang * 16.0)
    vein_mask = (vein ** 6) * smoothstep(0.08, 0.25, r) * (1.0 - smoothstep(0.84, 0.98, r))
    col = mix(PAD_DARK, PAD_MID, smoothstep(0.05, 0.72, r))
    col = mix(col, PAD_RIM, vein_mask * 0.55 + smoothstep(0.84, 0.98, r) * 0.65)
    # Soft side lighting
    col *= (0.76 + 0.34 * np.clip(-ny * 0.55 + nx * 0.35 + 0.45, 0.0, 1.0))[..., None]

    mat = np.where(alpha > 0.28, PAD_M, BG_M).astype(np.uint8)
    return np.clip(col, 0.0, 1.2).astype(np.float32), alpha.astype(np.float32), mat


def build_lotus_layer(size: int, count: int, length: float, width_f: float, angle_off: float, inner: bool) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds one radial ring of pointed lotus petals with luminous silk shading."""
    n = max(48, int(size))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    c = (n - 1) * 0.5
    nx = (xx - c) / max(1.0, c * 0.94)
    ny = (yy - c) / max(1.0, c * 0.94)

    rgb = np.zeros((n, n, 3), np.float32)
    alpha = np.zeros((n, n), np.float32)
    mat = np.zeros((n, n), np.uint8)

    for i in range(count):
        ang = angle_off + i * (TAU / count)
        ca, sa = math.cos(ang), math.sin(ang)
        px = nx * ca + ny * sa
        py = -nx * sa + ny * ca

        u = np.clip(px / max(0.1, length), 0.0, 1.0)
        # Pointed boat-shaped lotus petal silhouette
        half_w = width_f * (np.clip(np.sin(math.pi * np.clip(u, 0.0, 1.0)), 0.0, 1.0) ** 0.72) * (1.0 - 0.18 * u)
        d_edge = np.abs(py) / np.maximum(half_w, 1e-4)
        p_alpha = (
            smoothstep(1.02, 0.80, d_edge)
            * smoothstep(-0.02, 0.09, px)
            * smoothstep(length + 0.03, length - 0.05, px)
        )
        if not np.any(p_alpha > 0.01):
            continue

        # Concave cup shading + silky lengthwise striations
        rib = 0.06 * np.sin((py / np.maximum(half_w, 0.05)) * 11.0) * (1.0 - u * 0.5)
        cup = 0.72 + 0.28 * np.clip(1.0 - d_edge ** 2, 0.0, 1.0)
        if inner:
            col = mix(PETAL_PINK, PETAL_SOFT, smoothstep(0.12, 0.62, u))
            col = mix(col, PETAL_WHITE, smoothstep(0.58, 0.96, u))
            col = mix(col, GOLD_BRIGHT, smoothstep(0.24, 0.0, u) * 0.45)
        else:
            col = mix(PETAL_MAGENTA, PETAL_PINK, smoothstep(0.08, 0.52, u))
            col = mix(col, PETAL_SOFT, smoothstep(0.56, 0.92, u))
        col *= (cup + rib)[..., None]
        # Crisp bright petal ridge/edge
        rim = smoothstep(0.76, 0.98, d_edge) * (0.4 + 0.6 * u)
        col += (rim * 0.16)[..., None] * PETAL_WHITE

        keep = p_alpha > 0.01
        a_new = p_alpha[keep]
        a_old = alpha[keep]
        w_out = a_new + a_old * (1.0 - a_new)
        rgb[keep] = (col[keep] * a_new[..., None] + rgb[keep] * (a_old * (1.0 - a_new))[..., None]) / np.maximum(w_out, 1e-5)[..., None]
        alpha[keep] = w_out
        mat[keep] = np.where(a_new > 0.30, PETAL_INNER_M if inner else PETAL_OUTER_M, mat[keep])

    return np.clip(rgb, 0.0, 1.4), np.clip(alpha, 0.0, 1.0), mat


def build_golden_pod(size: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds the radiant golden lotus seed pod and glowing stamen crown."""
    n = max(36, int(size))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    c = (n - 1) * 0.5
    nx = (xx - c) / max(1.0, c)
    ny = (yy - c) / max(1.0, c)
    r = np.hypot(nx, ny)
    ang = np.arctan2(ny, nx)

    alpha = smoothstep(0.92, 0.60, r)
    # Seed dimples arranged softly in center
    core = smoothstep(0.42, 0.0, r)
    dimple = 0.78 + 0.22 * np.cos(nx * 14.0) * np.cos(ny * 14.0)
    rays = 0.5 + 0.5 * np.cos(ang * 24.0)
    ring = smoothstep(0.32, 0.50, r) * (1.0 - smoothstep(0.72, 0.90, r))

    col = mix(GOLD_DEEP, GOLD_BRIGHT, np.clip(core * 1.15 + ring * rays * 0.95, 0.0, 1.0))
    col *= np.where(r < 0.38, dimple, 1.0)[..., None]
    col += (ring * rays * 0.35)[..., None] * GOLD_BRIGHT
    mat = np.where(alpha > 0.24, GOLD_POD_M, BG_M).astype(np.uint8)
    return np.clip(col, 0.0, 1.45).astype(np.float32), alpha.astype(np.float32), mat


class Scene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.rng = np.random.default_rng(SEED)
        s = width / 420.0

        self.cx = width * 0.5
        self.cy = height * 0.47

        # Precompute lily pads
        self.pads = [
            (build_lily_pad(int(176 * s), int(124 * s), -0.55), self.cx - 102 * s, self.cy + 58 * s, 0.6),
            (build_lily_pad(int(164 * s), int(112 * s), 2.45), self.cx + 108 * s, self.cy + 54 * s, 0.9),
            (build_lily_pad(int(134 * s), int(88 * s), 1.35), self.cx - 118 * s, self.cy - 68 * s, 1.1),
            (build_lily_pad(int(128 * s), int(84 * s), 0.35), self.cx + 122 * s, self.cy - 62 * s, 1.3),
        ]

        # Precompute 3 concentric lotus petal tiers + glowing center pod
        lotus_sz = max(180, int(round(272 * s)))
        self.tier_outer = build_lotus_layer(lotus_sz, 10, 0.94, 0.25, 0.15, inner=False)
        self.tier_mid = build_lotus_layer(int(lotus_sz * 0.80), 8, 0.90, 0.24, 0.52, inner=False)
        self.tier_inner = build_lotus_layer(int(lotus_sz * 0.58), 7, 0.86, 0.22, 0.25, inner=True)
        self.pod = build_golden_pod(max(44, int(round(78 * s))))

        # Rising golden pollen motes
        n_dust = 56
        self.dust_x = self.rng.uniform(16.0, width - 16.0, n_dust).astype(np.float32)
        self.dust_y = self.rng.uniform(16.0, height - 16.0, n_dust).astype(np.float32)
        self.dust_ph = self.rng.uniform(0.0, TAU, n_dust).astype(np.float32)
        self.dust_sp = self.rng.uniform(0.6, 1.3, n_dust).astype(np.float32)
        self.dust_rad = (0.75 + 2.0 * self.rng.random(n_dust) ** 2.4).astype(np.float32)
        self.dust_gold = self.rng.random(n_dust) < 0.62

        self.spark_pts = [
            (0.50, 0.47), (0.30, 0.36), (0.72, 0.34), (0.24, 0.58),
            (0.76, 0.60), (0.44, 0.26), (0.58, 0.68), (0.20, 0.44),
            (0.82, 0.46), (0.38, 0.72), (0.66, 0.24),
        ]
        self.spark_ph = self.rng.uniform(0.0, TAU, len(self.spark_pts)).astype(np.float32)

        # Precompute midnight pond gradient & ripple distance field
        yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
        nx = (xx - self.cx) / (width * 0.48)
        ny = (yy - (self.cy + 14.0)) / (height * 0.30)
        self.ripple_d = np.hypot(nx, ny).astype(np.float32)
        self.ripple_env = (0.58 * smoothstep(0.18, 0.32, self.ripple_d)).astype(np.float32)
        pool = smoothstep(1.18, 0.15, self.ripple_d).astype(np.float32)
        self.pool_premult = (pool[..., None] * mix(WATER_DEEP, WATER_GLOW, smoothstep(0.9, 0.0, self.ripple_d))).astype(np.float32)

    def _draw_ripples(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        fade = ease(0.2, 2.2, t_sec)
        if fade <= 0.01:
            return
        d = self.ripple_d
        canvas += self.pool_premult * np.float32(fade)
        rings = np.zeros_like(d)
        for k in range(4):
            rad = (0.24 + (t_sec * 0.12 + k * 0.28) % 1.05)
            ring_w = np.exp(-((d - rad) / 0.022) ** 2) * (1.0 - smoothstep(0.65, 1.15, rad))
            rings += ring_w
        rings *= np.float32(fade) * self.ripple_env
        canvas += rings[..., None] * RIPPLE_ICE
        mat_buf[rings > 0.14] = WATER_M

    def _blit_sprite(self, canvas: np.ndarray, mat_buf: np.ndarray, sprite, cx: float, cy: float, sx: float, sy: float, fade: float) -> None:
        if fade <= 0.01 or sx <= 0.05 or sy <= 0.05:
            return
        rgb, alpha, mat = sprite
        sh, sw = rgb.shape[:2]
        dw = max(2, int(round(sw * sx)))
        dh = max(2, int(round(sh * sy)))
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

    def _draw_sparkles(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        d_fade = ease(0.4, 2.0, t_sec)
        if d_fade > 0.01:
            for dx, dy, ph, sp, rad, gold in zip(
                self.dust_x, self.dust_y, self.dust_ph, self.dust_sp, self.dust_rad, self.dust_gold
            ):
                x = float(dx) + math.sin(t_sec * 0.65 * float(sp) + float(ph)) * 11.0
                y = (float(dy) - t_sec * 7.0 * float(sp)) % self.height
                tw = max(0.0, 0.46 + 0.54 * math.sin(t_sec * 2.0 * float(sp) + float(ph) * 2.0)) ** 1.5
                amt = float(d_fade * tw * 1.05)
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
                canvas[y0:y1, x0:x1] += spot[..., None] * (GOLD_BRIGHT if gold else DEW_LIGHT)
                mat_buf[y0:y1, x0:x1][spot > 0.25] = SPARK_M

        sp_fade = ease(4.2, 6.4, t_sec)
        if sp_fade > 0.01:
            for (px, py), ph in zip(self.spark_pts, self.spark_ph):
                pulse = max(0.0, math.sin(t_sec * 2.2 + float(ph))) ** 4
                if pulse < 0.08:
                    continue
                x = float(px * self.width + math.sin(t_sec * 0.6 + float(ph)) * 4.5)
                y = float(py * self.height + math.cos(t_sec * 0.55 + float(ph)) * 4.5)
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
                star += 0.62 * np.exp(-(dx ** 2 + dy ** 2) / 5.5)
                star = (star * sp_fade * pulse * 1.15).astype(np.float32)
                canvas[y0:y1, x0:x1] += star[..., None] * PETAL_WHITE
                mat_buf[y0:y1, x0:x1][star > 0.30] = SPARK_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        canvas = np.zeros((self.height, self.width, 3), np.float32)
        mat_buf = np.zeros((self.height, self.width), np.uint8)

        # Gentle floating bobbing on water
        bob = math.sin(t_sec * 1.05) * 3.8 * ease(3.5, 6.0, t_sec)
        breath = 1.0 + 0.032 * math.sin(t_sec * 1.15) * ease(4.0, 6.8, t_sec)

        self._draw_ripples(canvas, mat_buf, t_sec)

        # Lily pads settle into place
        for idx, (spr, px, py, t0) in enumerate(self.pads):
            pf = ease(t0, t0 + 1.4, t_sec)
            p_bob = math.sin(t_sec * 0.9 + idx * 1.4) * 2.5 * pf
            self._blit_sprite(canvas, mat_buf, spr, px, py + p_bob, 0.72 + 0.28 * pf, 0.72 + 0.28 * pf, pf * 0.95)

        # Lotus petal rings unfold outward -> inward
        f1 = ease(1.2, 3.6, t_sec)
        f2 = ease(2.2, 4.6, t_sec)
        f3 = ease(3.1, 5.4, t_sec)
        f4 = ease(3.8, 5.8, t_sec)

        self._blit_sprite(canvas, mat_buf, self.tier_outer, self.cx, self.cy + bob, (0.35 + 0.65 * f1) * breath, (0.28 + 0.56 * f1) * breath, f1)
        self._blit_sprite(canvas, mat_buf, self.tier_mid, self.cx, self.cy - 4.0 + bob, (0.35 + 0.65 * f2) * breath, (0.30 + 0.56 * f2) * breath, f2)
        self._blit_sprite(canvas, mat_buf, self.tier_inner, self.cx, self.cy - 8.0 + bob, (0.35 + 0.65 * f3) * breath, (0.32 + 0.56 * f3) * breath, f3)
        pulse = 1.0 + 0.08 * math.sin(t_sec * 2.1)
        self._blit_sprite(canvas, mat_buf, self.pod, self.cx, self.cy - 10.0 + bob, f4 * pulse, f4 * 0.86 * pulse, f4)

        self._draw_sparkles(canvas, mat_buf, t_sec)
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

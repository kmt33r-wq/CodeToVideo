from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 89

USERNAME = "ahm3d.dev"
FONT_NAMES = "jetbrainsmono,dejavusansmono,consolas,couriernew,monospace"

# ASCII mosaic & optical grading parameters
CHAR_SIZE = 5
LINE_HEIGHT = 0.90
BOLD = True
CELL_SAMPLES = (3, 5)
CELL_FILL = 0.62
BRIGHTNESS = 1.40
SHARPNESS = 0.90
GLOW_INTENSITY = 0.96
GLOW_TINT = 0.34
EDGE_CONTRAST, EDGE_SHARE = 0.08, 0.28
EDGE_FILL = 0.32
EDGE_LIGHT = 1.18
DARKEST_LETTER = 0.032

BLOOM_SCALE = 3
BLOOM_THRESHOLD = 0.26
BLOOM_CEILING = 1.65
BLOOM_RADII = (2.0, 5.5, 13.0)
BLOOM_GAINS = (0.48, 0.38, 0.24)
BLOOM_TINT = (0.58, 0.88, 1.00)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs
BG_M = 0
CORE_M = 1
ARM_M = 2
PLATE_M = 3
FROST_M = 4
SPARK_M = 5

WORDS = {
    CORE_M: "hexprismcore",
    ARM_M: "crystalbranch",
    PLATE_M: "icefaceted",
    FROST_M: "frostsnow",
    SPARK_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette (linear-friendly RGB 0..1)
ICE_DEEP = np.array([0.08, 0.28, 0.68], np.float32)
ICE_AZURE = np.array([0.22, 0.64, 0.98], np.float32)
ICE_CYAN = np.array([0.52, 0.90, 1.00], np.float32)
ICE_WHITE = np.array([0.94, 0.99, 1.00], np.float32)
PRISM_LILAC = np.array([0.78, 0.82, 1.00], np.float32)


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


def seg_dist(px: np.ndarray, py: np.ndarray, x0: float, y0: float, x1: float, y1: float) -> np.ndarray:
    dx, dy = x1 - x0, y1 - y0
    denom = max(1e-6, dx * dx + dy * dy)
    t = np.clip(((px - x0) * dx + (py - y0) * dy) / denom, 0.0, 1.0)
    return np.hypot(px - (x0 + t * dx), py - (y0 + t * dy))


def build_snowflake_crystal(size: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a symmetric 6-fold hexagonal dendritic snowflake crystal."""
    n = max(120, int(size))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    c = (n - 1) * 0.5
    nx = (xx - c) / max(1.0, c * 0.94)
    ny = (yy - c) / max(1.0, c * 0.94)

    r = np.hypot(nx, ny)
    ang = np.arctan2(ny, nx)
    # Fold entire plane into a single 60-degree wedge around +X axis
    sector = TAU / 6.0
    fa = np.abs(np.arctan2(np.sin(ang), np.cos(ang))) % sector
    fa = np.minimum(fa, sector - fa)
    fx = r * np.cos(fa)
    fy = r * np.sin(fa)

    # Primary spine
    arm_d = seg_dist(fx, fy, 0.0, 0.0, 0.94, 0.0)
    arm_w = 0.022 + 0.012 * (1.0 - np.clip(fx, 0.0, 1.0))
    spine = smoothstep(arm_w + 0.016, arm_w - 0.008, arm_d)

    # Three symmetrical feather-like dendritic branch pairs at 60 degrees
    branches = np.zeros_like(r)
    for base, blen, bw in ((0.28, 0.24, 0.018), (0.48, 0.30, 0.016), (0.68, 0.20, 0.014), (0.83, 0.11, 0.012)):
        ex = base + blen * math.cos(math.pi / 3.0)
        ey = blen * math.sin(math.pi / 3.0)
        d = seg_dist(fx, fy, base, 0.0, ex, ey)
        branches = np.maximum(branches, smoothstep(bw + 0.016, bw - 0.007, d))
        # Tiny tertiary barbs on mid branches
        if blen >= 0.24:
            for frac in (0.45, 0.72):
                mx = base + blen * frac * math.cos(math.pi / 3.0)
                my = blen * frac * math.sin(math.pi / 3.0)
                sd = seg_dist(fx, fy, mx, my, mx + 0.075, my + 0.012)
                branches = np.maximum(branches, smoothstep(0.018, 0.004, sd))

    # Inner hexagonal crystal plate & faceted inner ring
    hex_r = fx * 0.866025 + fy * 0.50
    inner_hex = smoothstep(0.24, 0.20, hex_r)
    hex_ring = np.exp(-((hex_r - 0.23) / 0.020) ** 2)
    outer_ring = np.exp(-((hex_r - 0.44) / 0.016) ** 2) * smoothstep(0.22, 0.0, fy)

    # Diamond tip cap
    tip_d = np.hypot((fx - 0.90) * 1.4, fy * 2.2)
    tip_cap = smoothstep(0.11, 0.02, tip_d)

    # Combine structural ice layers
    alpha = np.clip(np.maximum.reduce([spine, branches, inner_hex * 0.85, hex_ring, outer_ring * 0.72, tip_cap]), 0.0, 1.0)

    # Prismatic refraction gradient from sapphire core to glacial cyan & white tips
    col = mix(ICE_DEEP, ICE_AZURE, smoothstep(0.08, 0.48, r))
    col = mix(col, ICE_CYAN, smoothstep(0.38, 0.82, r))
    col = mix(col, ICE_WHITE, smoothstep(0.74, 0.98, r))
    # Subtle lilac prism shimmer on facets
    facet_shimmer = 0.5 + 0.5 * np.cos(fa * 6.0 + r * 8.0)
    col = mix(col, PRISM_LILAC, (inner_hex * facet_shimmer * 0.35))
    # Crisp bright ridges along spine, hex rings, and branch tips
    ridge = np.clip(spine * 0.42 + hex_ring * 0.55 + tip_cap * 0.65, 0.0, 1.0)
    col += (ridge * 0.38)[..., None] * ICE_WHITE

    mat = np.zeros((n, n), np.uint8)
    mat[branches > 0.28] = FROST_M
    mat[spine > 0.32] = ARM_M
    mat[inner_hex > 0.32] = PLATE_M
    mat[hex_ring > 0.35] = CORE_M
    mat[tip_cap > 0.35] = FROST_M
    return np.clip(col, 0.0, 1.45).astype(np.float32), alpha.astype(np.float32), mat


class Scene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.rng = np.random.default_rng(SEED)
        s = width / 420.0

        self.cx = width * 0.5
        self.cy = height * 0.48

        # Precompute hero crystal + smaller companion flakes
        self.hero = build_snowflake_crystal(max(180, int(round(320 * s))))
        self.small_flake = build_snowflake_crystal(max(64, int(round(88 * s))))
        self.companions = [
            (0.18 * width, 0.22 * height, 0.52, 0.08, 2.2),
            (0.84 * width, 0.26 * height, 0.44, -0.10, 2.8),
            (0.16 * width, 0.74 * height, 0.48, 0.07, 3.2),
            (0.82 * width, 0.72 * height, 0.54, -0.09, 3.5),
        ]

        # Ambient swirling ice dust
        n_dust = 74
        self.dust_x = self.rng.uniform(0.0, width, n_dust).astype(np.float32)
        self.dust_y = self.rng.uniform(0.0, height, n_dust).astype(np.float32)
        self.dust_spd = self.rng.uniform(12.0, 32.0, n_dust).astype(np.float32)
        self.dust_ph = self.rng.uniform(0.0, TAU, n_dust).astype(np.float32)
        self.dust_rad = (0.75 + 2.1 * self.rng.random(n_dust) ** 2.3).astype(np.float32)

        self.spark_pts = [
            (0.50, 0.48), (0.50, 0.20), (0.50, 0.76), (0.26, 0.34),
            (0.74, 0.34), (0.26, 0.62), (0.74, 0.62), (0.36, 0.48),
            (0.64, 0.48), (0.18, 0.50), (0.82, 0.46),
        ]
        self.spark_ph = self.rng.uniform(0.0, TAU, len(self.spark_pts)).astype(np.float32)

    def _blit_rotated(self, canvas: np.ndarray, mat_buf: np.ndarray, sprite, cx: float, cy: float, scale: float, angle: float, fade: float, radius_reveal: float = 1.2) -> None:
        if fade <= 0.01 or scale <= 0.05:
            return
        rgb, alpha, mat = sprite
        sh, sw = rgb.shape[:2]
        sc_half = sh * 0.5
        dw = int(math.ceil(sw * scale * 1.42))
        dh = int(math.ceil(sh * scale * 1.42))
        x0 = max(0, int(round(cx - dw * 0.5)))
        x1 = min(self.width, int(round(cx + dw * 0.5)))
        y0 = max(0, int(round(cy - dh * 0.5)))
        y1 = min(self.height, int(round(cy + dh * 0.5)))
        if x0 >= x1 or y0 >= y1:
            return

        dx = (np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - cx) / max(1e-4, scale)
        dy = (np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - cy) / max(1e-4, scale)
        ca, sa = math.cos(-angle), math.sin(-angle)
        ux = dx * ca - dy * sa + (sw - 1) * 0.5
        uy = dx * sa + dy * ca + (sh - 1) * 0.5

        inside = (ux >= 0.0) & (ux < sw - 1) & (uy >= 0.0) & (uy < sh - 1)
        ix = np.clip(ux.astype(np.intp), 0, sw - 1)
        iy = np.clip(uy.astype(np.intp), 0, sh - 1)

        s_a = alpha[iy, ix] * inside * np.float32(fade)
        if radius_reveal < 1.15:
            nr = np.hypot(dx, dy) / max(1.0, sc_half)
            s_a *= smoothstep(radius_reveal + 0.08, radius_reveal - 0.06, nr)

        s_rgb = rgb[iy, ix]
        s_m = mat[iy, ix]
        dst = canvas[y0:y1, x0:x1]
        dst[:] = dst * (1.0 - s_a[..., None]) + s_rgb * s_a[..., None]
        shown = (s_a > 0.28) & (s_m > 0)
        mat_buf[y0:y1, x0:x1][shown] = s_m[shown]

    def _draw_snow_and_glints(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        df = ease(0.0, 1.8, t_sec)
        if df > 0.01:
            for dx, dy, spd, ph, rad in zip(self.dust_x, self.dust_y, self.dust_spd, self.dust_ph, self.dust_rad):
                x = (float(dx) + math.sin(t_sec * 0.72 + float(ph)) * 16.0) % self.width
                y = (float(dy) + t_sec * float(spd)) % self.height
                tw = max(0.0, 0.50 + 0.50 * math.sin(t_sec * 2.1 + float(ph) * 2.0)) ** 1.4
                amt = float(df * tw * 1.05)
                if amt < 0.06:
                    continue
                reach = max(1, math.ceil(float(rad) * 2.3))
                x0, x1 = max(0, int(x) - reach), min(self.width, int(x) + reach + 1)
                y0, y1 = max(0, int(y) - reach), min(self.height, int(y) + reach + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                gx = np.exp(-((np.arange(x0, x1, dtype=np.float32) + 0.5 - x) / float(rad)) ** 2)
                gy = np.exp(-((np.arange(y0, y1, dtype=np.float32) + 0.5 - y) / float(rad)) ** 2)
                flake = (amt * gy[:, None] * gx[None, :]).astype(np.float32)
                canvas[y0:y1, x0:x1] += flake[..., None] * ICE_WHITE
                mat_buf[y0:y1, x0:x1][flake > 0.28] = SPARK_M

        sp_fade = ease(3.6, 5.8, t_sec)
        if sp_fade > 0.01:
            for (px, py), ph in zip(self.spark_pts, self.spark_ph):
                pulse = max(0.0, math.sin(t_sec * 2.4 + float(ph))) ** 4
                if pulse < 0.08:
                    continue
                x = float(px * self.width + math.sin(t_sec * 0.55 + float(ph)) * 5.0)
                y = float(py * self.height + math.cos(t_sec * 0.50 + float(ph)) * 5.0)
                arm = float(6.0 + 12.0 * pulse * sp_fade)
                reach = math.ceil(1.4 * arm)
                x0, x1 = max(0, int(x) - reach), min(self.width, int(x) + reach + 1)
                y0, y1 = max(0, int(y) - reach), min(self.height, int(y) + reach + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                dx = np.abs(np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - x)
                dy = np.abs(np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - y)
                star = np.exp(-(dy / 0.85) ** 2 - (dx / (0.55 * arm)) ** 2)
                star += np.exp(-(dx / 0.85) ** 2 - (dy / (0.55 * arm)) ** 2)
                star += 0.65 * np.exp(-(dx * dx + dy * dy) / 5.5)
                star = (star * sp_fade * pulse * 1.2).astype(np.float32)
                canvas[y0:y1, x0:x1] += star[..., None] * ICE_WHITE
                mat_buf[y0:y1, x0:x1][star > 0.30] = SPARK_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        canvas = np.zeros((self.height, self.width, 3), np.float32)
        mat_buf = np.zeros((self.height, self.width), np.uint8)

        # Companion snowflakes drift & rotate softly
        for idx, (cx, cy, sc, r_spd, t0) in enumerate(self.companions):
            cf = ease(t0, t0 + 1.6, t_sec)
            dy = math.sin(t_sec * 0.7 + idx * 1.7) * 8.0
            self._blit_rotated(canvas, mat_buf, self.small_flake, cx, cy + dy, sc * (0.7 + 0.3 * cf), t_sec * r_spd + idx, cf * 0.82)

        # Hero hexagonal crystal crystallizes outward from core & rotates slowly
        hero_fade = ease(0.4, 2.2, t_sec)
        reveal = ease(0.4, 4.6, t_sec) * 1.18
        breath = 1.0 + 0.03 * math.sin(t_sec * 1.1) * ease(4.0, 6.5, t_sec)
        self._blit_rotated(canvas, mat_buf, self.hero, self.cx, self.cy, breath, t_sec * 0.075, hero_fade, radius_reveal=reveal)

        self._draw_snow_and_glints(canvas, mat_buf, t_sec)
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

from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 57

USERNAME = "ahm3d.dev"
FONT_NAMES = "jetbrainsmono,dejavusansmono,consolas,couriernew,monospace"

# ASCII mosaic & optical grading parameters
CHAR_SIZE = 5
LINE_HEIGHT = 0.90
BOLD = True
CELL_SAMPLES = (3, 5)
CELL_FILL = 0.62
BRIGHTNESS = 1.40
SHARPNESS = 0.88
GLOW_INTENSITY = 0.92
GLOW_TINT = 0.34
EDGE_CONTRAST, EDGE_SHARE = 0.08, 0.28
EDGE_FILL = 0.30
EDGE_LIGHT = 1.18
DARKEST_LETTER = 0.032

BLOOM_SCALE = 3
BLOOM_THRESHOLD = 0.26
BLOOM_CEILING = 1.62
BLOOM_RADII = (2.0, 5.5, 13.0)
BLOOM_GAINS = (0.48, 0.36, 0.24)
BLOOM_TINT = (1.00, 0.42, 0.50)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs
BG_M = 0
STEM_M = 1
LEAF_M = 2
PETAL_DEEP_M = 3
PETAL_RUBY_M = 4
PETAL_RIM_M = 5
SPARK_M = 6

WORDS = {
    STEM_M: "thornstem",
    LEAF_M: "emeraldleaf",
    PETAL_DEEP_M: "darkburgundy",
    PETAL_RUBY_M: "velvetcrimson",
    PETAL_RIM_M: "scarletglow",
    SPARK_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette (linear-friendly RGB 0..1)
STEM_DARK = np.array([0.05, 0.15, 0.09], np.float32)
STEM_LIGHT = np.array([0.16, 0.42, 0.24], np.float32)
LEAF_DARK = np.array([0.04, 0.18, 0.11], np.float32)
LEAF_MID = np.array([0.11, 0.40, 0.23], np.float32)
LEAF_RIM = np.array([0.36, 0.68, 0.42], np.float32)

ROSE_CORE = np.array([0.22, 0.02, 0.06], np.float32)
ROSE_DEEP = np.array([0.52, 0.05, 0.14], np.float32)
ROSE_RUBY = np.array([0.86, 0.12, 0.26], np.float32)
ROSE_CORAL = np.array([1.00, 0.42, 0.48], np.float32)
ROSE_RIM = np.array([1.00, 0.78, 0.78], np.float32)

GOLD_EMBER = np.array([1.00, 0.80, 0.48], np.float32)
DEW_WHITE = np.array([1.00, 0.92, 0.94], np.float32)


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


def build_rose_leaf(size: int, flip: bool) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a serrated botanical rose leaf with central rib and side veins."""
    n = max(40, int(size))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    c = (n - 1) * 0.5
    nx = (xx - c) / max(1.0, c * 0.92)
    if flip:
        nx = -nx
    ny = (yy - c) / max(1.0, c * 0.92)
    # Leaf axis runs toward upper-right
    ca, sa = math.cos(-0.52), math.sin(-0.52)
    px = nx * ca - ny * sa
    py = nx * sa + ny * ca
    u = np.clip((px + 0.85) / 1.72, 0.0, 1.0)
    serrate = 1.0 + 0.08 * np.sin(u * 26.0)
    width = 0.46 * (np.clip(np.sin(math.pi * u), 0.0, 1.0) ** 0.78) * serrate
    d = np.abs(py) / np.maximum(width, 1e-4)
    alpha = smoothstep(1.02, 0.78, d) * smoothstep(0.0, 0.06, u) * smoothstep(1.0, 0.92, u)

    midrib = np.exp(-((py / 0.04) ** 2))
    side_v = 0.5 + 0.5 * np.sin((u * 14.0 - np.abs(py) * 8.0) * math.pi)
    vein = np.maximum(midrib * 0.75, (side_v ** 5) * 0.45 * (1.0 - d * 0.5))

    col = mix(LEAF_DARK, LEAF_MID, np.clip(0.3 + 0.7 * (1.0 - d * 0.6) * (0.4 + 0.6 * u), 0.0, 1.0))
    col = mix(col, LEAF_RIM, np.clip(vein * 0.55 + smoothstep(0.75, 0.98, d) * 0.55, 0.0, 1.0))
    col *= (0.76 + 0.28 * smoothstep(-0.35, 0.35, -py))[..., None]
    mat = np.where(alpha > 0.26, LEAF_M, BG_M).astype(np.uint8)
    return np.clip(col, 0.0, 1.2).astype(np.float32), alpha.astype(np.float32), mat


def build_rose_petal(size: int, angle: float, radius: float, curl: float, layer_t: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Builds a single sculpted velvet rose petal with curled sunlit lip."""
    n = max(48, int(size))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    c = (n - 1) * 0.5
    nx = (xx - c) / max(1.0, c * 0.94)
    ny = (yy - c) / max(1.0, c * 0.94)

    ca, sa = math.cos(angle), math.sin(angle)
    px = nx * ca + ny * sa
    py = -nx * sa + ny * ca

    # Organic rolled crescent petal wrapping around the center
    r = np.hypot(px, py)
    ang = np.arctan2(py, px)
    arc_span = 0.85 + 0.52 * layer_t
    ang_n = np.abs(ang) / arc_span
    wave = 0.045 * np.sin(ang * 5.0 + layer_t * 3.1) + 0.025 * np.cos(ang * 9.0)
    r_inner = radius * (0.28 + 0.14 * (ang_n ** 2))
    r_outer = radius * (1.02 + curl * (1.0 - ang_n ** 2) + wave)

    alpha = (
        smoothstep(1.04, 0.72, ang_n)
        * smoothstep(r_inner - 0.05, r_inner + 0.07, r)
        * smoothstep(r_outer + 0.03, r_outer - 0.05, r)
    )
    t = np.clip((r - r_inner) / np.maximum(r_outer - r_inner, 1e-4), 0.0, 1.0)
    # Velvet directional shading from deep burgundy base to glowing scarlet rim
    col = mix(ROSE_CORE, ROSE_DEEP, smoothstep(0.0, 0.34, t))
    col = mix(col, ROSE_RUBY, smoothstep(0.28, 0.72, t))
    col = mix(col, ROSE_CORAL, smoothstep(0.66, 0.96, t))
    # Subtle fine silk sheen
    grain = 0.05 * np.sin(ang * 24.0 + t * 5.0)
    col *= (0.72 + 0.34 * layer_t + grain)[..., None]
    # Bright rolled outer lip
    lip = smoothstep(0.82, 0.99, t) * (1.0 - 0.45 * ang_n)
    col += (lip * (0.24 + 0.22 * layer_t))[..., None] * ROSE_RIM

    mat = np.where(t < 0.35, PETAL_DEEP_M, np.where(t > 0.80, PETAL_RIM_M, PETAL_RUBY_M)).astype(np.uint8)
    mat = np.where(alpha > 0.22, mat, BG_M).astype(np.uint8)
    return np.clip(col, 0.0, 1.4).astype(np.float32), alpha.astype(np.float32), mat


class Scene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.rng = np.random.default_rng(SEED)
        s = width / 420.0

        self.head_cx = width * 0.50
        self.head_cy = height * 0.38

        # Build spiral golden-angle phyllotaxis rose petals (22 sculpted layers)
        head_sz = max(180, int(round(270 * s)))
        golden = 2.39996323
        self.petals = []
        n_petals = 22
        for i in range(n_petals - 1, -1, -1):
            layer_t = i / (n_petals - 1)  # 1 = outer, 0 = tight inner heart
            ang = i * golden + 0.35
            rad = 0.16 + 0.66 * (layer_t ** 0.86)
            curl = 0.06 + 0.16 * layer_t
            spr = build_rose_petal(head_sz, ang, rad, curl, layer_t)
            # Outer petals open first? Actually outer petals unfurl gently after bud emerges
            t0 = 1.6 + (1.0 - layer_t) * 2.8
            self.petals.append((spr, t0, layer_t))

        # Two serrated side leaves along the curved stem
        self.leaf_l = build_rose_leaf(int(round(122 * s)), flip=True)
        self.leaf_r = build_rose_leaf(int(round(112 * s)), flip=False)

        # Curved stem points
        t = np.linspace(0.0, 1.0, 95, dtype=np.float32)
        self.stem_x = self.head_cx + np.sin(t * 2.6) * (16.0 * s) - t * (12.0 * s)
        self.stem_y = self.head_cy + (52.0 * s) + t * (260.0 * s)
        self.stem_r = (6.2 - 1.6 * t) * s

        # Floating ruby & warm gold embers
        n_dust = 56
        self.dust_x = self.rng.uniform(14.0, width - 14.0, n_dust).astype(np.float32)
        self.dust_y = self.rng.uniform(14.0, height - 14.0, n_dust).astype(np.float32)
        self.dust_ph = self.rng.uniform(0.0, TAU, n_dust).astype(np.float32)
        self.dust_sp = self.rng.uniform(0.55, 1.35, n_dust).astype(np.float32)
        self.dust_rad = (0.75 + 2.0 * self.rng.random(n_dust) ** 2.4).astype(np.float32)
        self.dust_gold = self.rng.random(n_dust) < 0.48

        self.spark_pts = [
            (0.50, 0.36), (0.34, 0.28), (0.68, 0.30), (0.28, 0.48),
            (0.72, 0.46), (0.42, 0.20), (0.60, 0.52), (0.36, 0.64),
            (0.64, 0.68), (0.52, 0.16),
        ]
        self.spark_ph = self.rng.uniform(0.0, TAU, len(self.spark_pts)).astype(np.float32)

    def _draw_stem(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float, sway: float) -> None:
        prog = ease(0.2, 2.2, t_sec)
        if prog <= 0.01:
            return
        count = max(2, int(round(len(self.stem_x) * prog)))
        for i in range(count):
            u = i / max(1, len(self.stem_x) - 1)
            px = float(self.stem_x[i]) + sway * (1.0 - u) * 0.45
            py = float(self.stem_y[i])
            r = float(self.stem_r[i])
            reach = max(1, math.ceil(r + 1.5))
            x0, x1 = max(0, int(px) - reach), min(self.width, int(px) + reach + 1)
            y0, y1 = max(0, int(py) - reach), min(self.height, int(py) + reach + 1)
            if x0 >= x1 or y0 >= y1:
                continue
            gx = np.arange(x0, x1, dtype=np.float32)[None, :] + 0.5 - px
            gy = np.arange(y0, y1, dtype=np.float32)[:, None] + 0.5 - py
            dist = np.hypot(gx, gy)
            a = smoothstep(r + 0.6, max(0.0, r - 0.8), dist)
            lit = np.clip(0.5 + 0.48 * (-gx / max(1.0, r)), 0.0, 1.0)
            col = mix(STEM_DARK, STEM_LIGHT, lit)
            dst = canvas[y0:y1, x0:x1]
            dst[:] = dst * (1.0 - a[..., None]) + col * a[..., None]
            mat_buf[y0:y1, x0:x1][a > 0.35] = STEM_M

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

    def _draw_atmosphere(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        d_fade = ease(0.0, 1.8, t_sec)
        if d_fade > 0.01:
            for dx, dy, ph, sp, rad, gold in zip(
                self.dust_x, self.dust_y, self.dust_ph, self.dust_sp, self.dust_rad, self.dust_gold
            ):
                x = float(dx) + math.sin(t_sec * 0.58 * float(sp) + float(ph)) * 13.0
                y = (float(dy) - t_sec * 6.8 * float(sp)) % self.height
                tw = max(0.0, 0.45 + 0.55 * math.sin(t_sec * 1.9 * float(sp) + float(ph) * 2.0)) ** 1.5
                amt = float(d_fade * tw * 1.02)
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
                canvas[y0:y1, x0:x1] += spot[..., None] * (GOLD_EMBER if gold else ROSE_RIM)
                mat_buf[y0:y1, x0:x1][spot > 0.25] = SPARK_M

        sp_fade = ease(4.2, 6.4, t_sec)
        if sp_fade > 0.01:
            for (px, py), ph in zip(self.spark_pts, self.spark_ph):
                pulse = max(0.0, math.sin(t_sec * 2.25 + float(ph))) ** 4
                if pulse < 0.08:
                    continue
                x = float(px * self.width + math.sin(t_sec * 0.65 + float(ph)) * 5.0)
                y = float(py * self.height + math.cos(t_sec * 0.55 + float(ph)) * 5.0)
                arm = float(5.5 + 11.0 * pulse * sp_fade)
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
                star = (star * sp_fade * pulse * 1.15).astype(np.float32)
                canvas[y0:y1, x0:x1] += star[..., None] * DEW_WHITE
                mat_buf[y0:y1, x0:x1][star > 0.30] = SPARK_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        canvas = np.zeros((self.height, self.width, 3), np.float32)
        mat_buf = np.zeros((self.height, self.width), np.uint8)

        s = self.width / 420.0
        sway = math.sin(t_sec * 0.92) * 5.2 * ease(3.5, 6.5, t_sec)
        breath = 1.0 + 0.03 * math.sin(t_sec * 1.2) * ease(4.2, 6.8, t_sec)

        # Stem & serrated side leaves
        self._draw_stem(canvas, mat_buf, t_sec, sway)
        lf_l = ease(1.2, 2.7, t_sec)
        lf_r = ease(1.6, 3.1, t_sec)
        self._blit_sprite(canvas, mat_buf, self.leaf_l, self.head_cx - 46 * s + sway * 0.35, self.head_cy + 148 * s, 0.55 + 0.45 * lf_l, lf_l)
        self._blit_sprite(canvas, mat_buf, self.leaf_r, self.head_cx + 42 * s + sway * 0.35, self.head_cy + 178 * s, 0.55 + 0.45 * lf_r, lf_r)

        # Layered velvet rose petals unfurling into full bloom
        for spr, t0, layer_t in self.petals:
            pf = ease(t0, t0 + 1.2, t_sec)
            sc = (0.42 + 0.58 * pf) * (1.0 + (breath - 1.0) * (0.4 + 0.6 * layer_t))
            self._blit_sprite(canvas, mat_buf, spr, self.head_cx + sway * 0.65, self.head_cy, sc, pf)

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

from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 42

USERNAME = "ahm3d.dev"
FONT_NAMES = "jetbrainsmono,dejavusansmono,consolas,couriernew,monospace"

# ASCII mosaic & optical grading parameters
CHAR_SIZE = 5
LINE_HEIGHT = 0.90
BOLD = True
CELL_SAMPLES = (3, 5)
CELL_FILL = 0.64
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
BLOOM_GAINS = (0.48, 0.38, 0.24)
BLOOM_TINT = (0.36, 0.72, 1.00)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs for glyph word mapping
BG_M = 0
BODY_M = 1
MARGIN_M = 2
WING_MID_M = 3
WING_CORE_M = 4
VEIN_M = 5
SPOT_M = 6
SPARK_M = 7

WORDS = {
    BODY_M: "morphothorax",
    MARGIN_M: "velvetnight",
    WING_MID_M: "azurecerulean",
    WING_CORE_M: "iridescentsilk",
    VEIN_M: "ridgevein",
    SPOT_M: "pearldust",
    SPARK_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette (linear-friendly RGB 0..1)
INDIGO_DEEP = np.array([0.04, 0.09, 0.42], np.float32)
SAPPHIRE = np.array([0.05, 0.30, 0.88], np.float32)
MORPH_BLUE = np.array([0.04, 0.62, 0.98], np.float32)
CYAN_SILK = np.array([0.22, 0.91, 1.00], np.float32)
ICE_RIM = np.array([0.82, 0.97, 1.00], np.float32)
VELVET_DARK = np.array([0.035, 0.042, 0.085], np.float32)
PEARL_WHITE = np.array([0.96, 0.97, 1.00], np.float32)
GOLD_DUST = np.array([1.00, 0.84, 0.52], np.float32)
BODY_DARK = np.array([0.06, 0.075, 0.14], np.float32)
BODY_SHEEN = np.array([0.28, 0.46, 0.78], np.float32)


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


def forewing_boundary(angle: np.ndarray) -> np.ndarray:
    """Scalloped Morpho menelaus forewing radial profile in polar coords."""
    # angle spans roughly -0.35 (lower trailing edge) to +1.05 (upper leading apex)
    t = np.clip((angle + 0.36) / 1.44, 0.0, 1.0)
    base_envelope = np.sin(math.pi * (t ** 0.72))
    apex_boost = 0.52 * np.exp(-((t - 0.74) / 0.22) ** 2)
    inner_full = 0.20 * np.exp(-((t - 0.26) / 0.26) ** 2)
    scallop = 0.020 * np.cos(13.0 * math.pi * t) * smoothstep(0.18, 0.45, t) * (1.0 - smoothstep(0.68, 0.90, t))
    return np.clip(0.84 * base_envelope + apex_boost + inner_full + scallop, 0.0, 1.24)


def hindwing_boundary(angle: np.ndarray) -> np.ndarray:
    """Rounded scalloped Morpho hindwing radial profile."""
    # angle spans roughly -1.52 (bottom tail edge) to -0.05 (top costal seam)
    t = np.clip((angle + 1.54) / 1.52, 0.0, 1.0)
    envelope = np.sin(math.pi * (t ** 0.86))
    lobe = 0.16 * np.exp(-((t - 0.42) / 0.28) ** 2)
    scallop = 0.028 * np.cos(10.0 * math.pi * t) * smoothstep(0.12, 0.28, t) * (1.0 - smoothstep(0.76, 0.95, t))
    return np.clip(0.76 * envelope + lobe + scallop, 0.0, 0.96)


def _vein_field(r_norm: np.ndarray, t: np.ndarray, count: int, arc_bias: float) -> np.ndarray:
    """Procedural branching anatomical venation ridge intensity (0..1)."""
    # Discal cell oval loop near inner wing
    cell_u = (r_norm - 0.38) / 0.18
    cell_v = (t - 0.52) / 0.22
    cell_ring = np.exp(-((np.hypot(cell_u, cell_v) - 1.0) / 0.09) ** 2) * smoothstep(0.08, 0.22, r_norm)

    # Primary radiating veins curving gently outward
    curve_t = t + arc_bias * (r_norm - 0.32) ** 2
    primary_phase = np.abs(np.sin(math.pi * count * curve_t))
    primary = np.exp(-(primary_phase / (0.048 + 0.032 * (1.0 - r_norm))) ** 2)
    primary *= smoothstep(0.08, 0.24, r_norm) * (1.0 - 0.12 * r_norm)

    # Secondary micro-ribs splitting toward outer margin
    sub_phase = np.abs(np.sin(math.pi * count * 2.0 * (curve_t + 0.014 * np.sin(6.0 * r_norm))))
    secondary = 0.36 * np.exp(-(sub_phase / 0.07) ** 2) * smoothstep(0.56, 0.78, r_norm)
    return np.clip(np.maximum(primary, np.maximum(0.85 * cell_ring, secondary)), 0.0, 1.0)


def build_wing_sprite(kind: str, w: int, h: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Generates a single right-hand wing sprite (RGB float32, alpha float32, material uint8)
    anchored so the thorax attachment sits at column 0, vertical center (row ~h//2).
    """
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    if kind == "fore":
        x = (xx / max(1.0, w - 1.0)) * 1.18
        y = ((h * 0.64 - yy) / max(1.0, h - 1.0)) * 1.24
        angle = np.arctan2(y, np.maximum(1e-4, x))
        r = np.hypot(x, y)
        edge = forewing_boundary(angle)
        t = np.clip((angle + 0.36) / 1.44, 0.0, 1.0)
        vein_count, arc_bias = 9, -0.34
        margin_start = 0.80
        spot_t = (0.19, 0.29, 0.40, 0.51, 0.62, 0.73, 0.82)
        spot_r = (0.90, 0.90, 0.895, 0.89, 0.89, 0.885, 0.86)
        spot_sz = (0.021, 0.024, 0.026, 0.025, 0.026, 0.024, 0.020)
    else:
        x = (xx / max(1.0, w - 1.0)) * 0.94
        y = ((h * 0.20 - yy) / max(1.0, h - 1.0)) * 1.06
        angle = np.arctan2(y, np.maximum(1e-4, x))
        r = np.hypot(x, y)
        edge = hindwing_boundary(angle)
        t = np.clip((angle + 1.54) / 1.52, 0.0, 1.0)
        vein_count, arc_bias = 8, 0.22
        margin_start = 0.82
        spot_t = (0.20, 0.31, 0.42, 0.53, 0.64, 0.75)
        spot_r = (0.905, 0.905, 0.90, 0.90, 0.905, 0.90)
        spot_sz = (0.022, 0.024, 0.025, 0.025, 0.023, 0.020)

    r_norm = r / np.maximum(1e-4, edge)
    alpha = (1.0 - smoothstep(0.978, 1.008, r_norm)) * smoothstep(0.0, 0.03, r)
    alpha = np.clip(alpha, 0.0, 1.0).astype(np.float32)

    # Structural wing curvature & micro-scale shimmer
    scales = 0.5 + 0.5 * np.sin(x * 78.0 + y * 24.0 + 1.4 * np.sin(y * 16.0))
    pillow_z = np.sqrt(np.clip(1.0 - (r_norm * 0.78) ** 2, 0.05, 1.0))
    veins = _vein_field(r_norm, t, vein_count, arc_bias)

    # Iridescent color ramp: deep indigo root -> sapphire -> electric morpho blue -> cyan crest
    band = np.clip(
        0.18 + 0.76 * smoothstep(0.06, 0.62, r_norm) - 0.18 * (1.0 - pillow_z)
        + 0.14 * np.exp(-((r_norm - 0.50) / 0.24) ** 2)
        + 0.05 * scales * smoothstep(0.2, 0.7, r_norm),
        0.0,
        1.0,
    )
    color = mix(INDIGO_DEEP, SAPPHIRE, smoothstep(0.0, 0.42, band))
    color = mix(color, MORPH_BLUE, smoothstep(0.32, 0.72, band))
    color = mix(color, CYAN_SILK, smoothstep(0.66, 0.98, band))

    # Rich shading across wing dome + luminous raised ridge highlight
    light = 0.54 + 0.58 * pillow_z + 0.22 * np.exp(-((t - 0.60) / 0.34) ** 2)
    color = color * light[..., None]

    # Velvet dark outer border with soft feathered gradient
    border = smoothstep(margin_start, margin_start + 0.095, r_norm)
    if kind == "fore":
        # Classic Morpho dark leading apex patch
        apex_dark = smoothstep(0.76, 0.95, t) * smoothstep(0.50, 0.78, r_norm)
        border = np.maximum(border, 0.94 * apex_dark)
        costal_edge = smoothstep(0.91, 0.985, t) * smoothstep(0.08, 0.40, r_norm)
        border = np.maximum(border, 0.88 * costal_edge)

    color = mix(color, VELVET_DARK, border)

    # Raise crisp glowing cyan veins across blue field and dark-bronze veins inside border
    vein_col = mix(ICE_RIM * 0.92, np.array([0.16, 0.32, 0.62], np.float32), border)
    vein_strength = veins * (0.42 * (1.0 - border) + 0.16 * border)
    color = color * (1.0 - 0.32 * veins * (1.0 - border))[..., None] + vein_col * vein_strength[..., None]

    # Delicate pearl-white submarginal spots inside the dark border
    spots = np.zeros_like(r_norm)
    for st, sr, ssz in zip(spot_t, spot_r, spot_sz):
        dt = (t - st) * 1.15
        dr = r_norm - sr
        d = np.hypot(dt, dr)
        spots = np.maximum(spots, 1.0 - smoothstep(ssz * 0.55, ssz * 1.18, d))
    spots = spots * alpha
    color = mix(color, PEARL_WHITE * 1.15, spots)

    # Subtle iridescent edge kiss along scalloped rim
    rim = np.exp(-((r_norm - 0.985) / 0.018) ** 2) * alpha
    color += np.array([0.22, 0.52, 0.86], np.float32) * (0.48 * rim[..., None])

    # Assign ASCII material IDs for authentic word texture mapping
    mat = np.full((h, w), BG_M, np.uint8)
    visible = alpha > 0.18
    mat[visible] = WING_MID_M
    mat[visible & (band > 0.66) & (border < 0.35)] = WING_CORE_M
    mat[visible & (border > 0.45)] = MARGIN_M
    mat[visible & (veins > 0.42) & (border < 0.60)] = VEIN_M
    mat[visible & (spots > 0.35)] = SPOT_M

    return np.clip(color * alpha[..., None], 0.0, 2.0).astype(np.float32), alpha, mat


def build_body_sprite(w: int, h: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Sculpted velvet thorax, segmented abdomen, head, eyes, and curved antennae."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx = (w - 1) * 0.5
    nx = (xx - cx) / max(1.0, w * 0.5)
    ny = (yy / max(1.0, h - 1.0))

    # Thorax (upper plump oval)
    tx_rx, tx_ry = 0.21, 0.145
    tx_cy = 0.37
    tx_d = np.hypot(nx / tx_rx, (ny - tx_cy) / tx_ry)
    thorax = 1.0 - smoothstep(0.86, 1.02, tx_d)
    tx_z = np.sqrt(np.clip(1.0 - tx_d ** 2, 0.0, 1.0))

    # Abdomen (tapered segmented cylinder below thorax)
    ab_t = np.clip((ny - 0.47) / 0.42, 0.0, 1.0)
    ab_w = 0.155 * (1.0 - 0.62 * ab_t ** 1.35) * smoothstep(0.0, 0.08, ny - 0.46) * (1.0 - smoothstep(0.84, 0.90, ny))
    ab_d = np.abs(nx) / np.maximum(1e-3, ab_w)
    abdomen = (1.0 - smoothstep(0.84, 1.02, ab_d)) * (ab_w > 0.01)
    ab_z = np.sqrt(np.clip(1.0 - ab_d ** 2, 0.0, 1.0))
    rings = 0.72 + 0.28 * np.cos(ab_t * 14.0 * math.pi)

    # Head & subtle glowing compound eyes
    hd_d = np.hypot(nx / 0.145, (ny - 0.245) / 0.048)
    head = 1.0 - smoothstep(0.84, 1.02, hd_d)
    eye_l = 1.0 - smoothstep(0.032, 0.052, np.hypot(nx + 0.115, (ny - 0.238) * 2.2))
    eye_r = 1.0 - smoothstep(0.032, 0.052, np.hypot(nx - 0.115, (ny - 0.238) * 2.2))
    eyes = np.maximum(eye_l, eye_r)

    # Curved delicate antennae sweeping upward with rounded clubs
    ant = np.zeros_like(nx)
    for sign in (-1.0, 1.0):
        s = np.linspace(0.0, 1.0, 96, dtype=np.float32)
        ax = sign * (0.04 + 0.56 * s ** 1.12 + 0.10 * np.sin(math.pi * s))
        ay = 0.22 - 0.19 * s ** 0.88
        for px, py, u in zip(ax, ay, s):
            rad = 0.018 + 0.020 * math.exp(-((u - 0.96) / 0.06) ** 2)
            d = np.hypot(nx - px, (ny - py) * 1.45)
            ant = np.maximum(ant, 1.0 - smoothstep(rad * 0.45, rad * 1.25, d))

    alpha = np.clip(np.maximum.reduce([thorax, abdomen, head, eyes, ant]), 0.0, 1.0).astype(np.float32)
    z = np.maximum.reduce([tx_z * thorax, ab_z * abdomen * rings, head * 0.85, ant * 0.5])
    spec = np.exp(-((nx + 0.04) / 0.06) ** 2) * np.maximum(thorax, abdomen)

    color = mix(BODY_DARK, BODY_SHEEN, np.clip(0.32 + 0.58 * z + 0.45 * spec, 0.0, 1.0))
    color = mix(color, CYAN_SILK * 0.95, np.clip(0.55 * eyes + 0.35 * spec * thorax + 0.25 * ant, 0.0, 1.0))

    mat = np.full((h, w), BG_M, np.uint8)
    mat[alpha > 0.2] = BODY_M
    mat[eyes > 0.35] = SPOT_M
    return np.clip(color * alpha[..., None], 0.0, 1.6).astype(np.float32), alpha, mat


def load_font(size: int, bold: bool = False) -> pygame.font.Font:
    return pygame.font.Font(pygame.font.match_font(FONT_NAMES, bold=bold), size)


class MorphoScene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        rng = np.random.default_rng(SEED)

        # Build high-detail wing & body sprites once
        self.fw_rgb, self.fw_a, self.fw_m = build_wing_sprite("fore", max(40, round(width * 0.49)), max(40, round(height * 0.48)))
        self.hw_rgb, self.hw_a, self.hw_m = build_wing_sprite("hind", max(36, round(width * 0.40)), max(36, round(height * 0.40)))
        self.bd_rgb, self.bd_a, self.bd_m = build_body_sprite(max(24, round(width * 0.28)), max(48, round(height * 0.52)))

        # Ambient floating dust particles (drifting around the butterfly)
        n_dust = 110
        self.dust_x = rng.uniform(0.06, 0.94, n_dust).astype(np.float32) * width
        self.dust_y = rng.uniform(0.04, 0.96, n_dust).astype(np.float32) * height
        self.dust_phase = rng.uniform(0.0, TAU, n_dust).astype(np.float32)
        self.dust_speed = rng.uniform(0.35, 1.2, n_dust).astype(np.float32)
        self.dust_rad = (0.75 + 2.2 * rng.random(n_dust) ** 2.6).astype(np.float32)
        self.dust_warm = (rng.random(n_dust) < 0.28)

        # Wingtip sparkles
        self.spark_pts = np.array([
            (0.16, 0.24), (0.84, 0.24), (0.28, 0.17), (0.72, 0.17),
            (0.11, 0.36), (0.89, 0.36), (0.22, 0.61), (0.78, 0.61),
            (0.34, 0.72), (0.66, 0.72), (0.48, 0.15), (0.52, 0.80),
        ], np.float32)
        self.spark_phase = rng.uniform(0.0, TAU, len(self.spark_pts)).astype(np.float32)

    def _stamp(
        self,
        canvas: np.ndarray,
        mat_buf: np.ndarray,
        rgb: np.ndarray,
        alpha: np.ndarray,
        mat: np.ndarray,
        cx: float,
        cy: float,
        scale_x: float,
        scale_y: float,
        flip_x: bool,
        fade: float,
        sheen_shift: float,
    ) -> None:
        if fade <= 0.01 or abs(scale_x) < 0.04 or abs(scale_y) < 0.04:
            return
        sh, sw = rgb.shape[:2]
        tw = max(2, round(sw * abs(scale_x)))
        th = max(2, round(sh * abs(scale_y)))

        # Anchor: wings pivot on inner edge (x=0), body pivots on center
        if flip_x:
            x0 = round(cx - tw)
        else:
            x0 = round(cx)
        y0 = round(cy)
        x1, y1 = x0 + tw, y0 + th

        lx0, ly0 = max(0, x0), max(0, y0)
        lx1, ly1 = min(self.width, x1), min(self.height, y1)
        if lx0 >= lx1 or ly0 >= ly1:
            return

        ux = np.linspace(0.0, sw - 1.0, tw, dtype=np.float32)
        if flip_x:
            ux = ux[::-1]
        uy = np.linspace(0.0, sh - 1.0, th, dtype=np.float32)

        ix = np.clip(ux[lx0 - x0:lx1 - x0].astype(np.intp), 0, sw - 1)
        iy = np.clip(uy[ly0 - y0:ly1 - y0].astype(np.intp), 0, sh - 1)

        s_rgb = rgb[np.ix_(iy, ix)]
        s_a = alpha[np.ix_(iy, ix)] * np.float32(fade)
        s_m = mat[np.ix_(iy, ix)]

        # Subtle iridescent shimmer wave across wing surface
        row_g = np.linspace(0.0, 1.0, len(iy), dtype=np.float32)[:, None]
        col_g = np.linspace(0.0, 1.0, len(ix), dtype=np.float32)[None, :]
        wave = (1.0 + 0.16 * np.sin(sheen_shift + col_g * 4.5 + row_g * 3.0)).astype(np.float32)

        dst = canvas[ly0:ly1, lx0:lx1]
        dst[:] = dst * (1.0 - s_a[..., None]) + s_rgb * (wave * np.float32(fade))[..., None]
        shown = s_a > 0.34
        mat_buf[ly0:ly1, lx0:lx1][shown] = s_m[shown]

    def _draw_dust_and_sparkles(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float) -> None:
        dust_fade = ease(0.0, 1.4, t_sec)
        if dust_fade > 0.01:
            for dx, dy, ph, sp, rad, warm in zip(
                self.dust_x, self.dust_y, self.dust_phase, self.dust_speed, self.dust_rad, self.dust_warm
            ):
                x = dx + math.sin(t_sec * 0.55 * sp + ph) * 14.0
                y = (dy - t_sec * 6.5 * sp) % self.height
                tw = max(0.0, 0.45 + 0.55 * math.sin(t_sec * 1.9 * sp + ph * 2.0)) ** 1.5
                amt = float(dust_fade * tw * 1.15)
                if amt < 0.05:
                    continue
                reach = max(1, math.ceil(rad * 2.8))
                x0, x1 = max(0, int(x) - reach), min(self.width, int(x) + reach + 1)
                y0, y1 = max(0, int(y) - reach), min(self.height, int(y) + reach + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                gx = np.exp(-((np.arange(x0, x1, dtype=np.float32) + 0.5 - x) / rad) ** 2)
                gy = np.exp(-((np.arange(y0, y1, dtype=np.float32) + 0.5 - y) / rad) ** 2)
                spot = (amt * gy[:, None] * gx[None, :]).astype(np.float32)
                col = GOLD_DUST if warm else CYAN_SILK
                canvas[y0:y1, x0:x1] += spot[..., None] * col
                mat_buf[y0:y1, x0:x1][spot > 0.25] = SPARK_M

        sp_fade = ease(4.2, 6.2, t_sec)
        if sp_fade > 0.01:
            for (px, py), ph in zip(self.spark_pts, self.spark_phase):
                pulse = max(0.0, math.sin(t_sec * 2.3 + ph)) ** 4
                if pulse < 0.08:
                    continue
                x = float(px * self.width + math.sin(t_sec * 0.7 + ph) * 6.0)
                y = float(py * self.height + math.cos(t_sec * 0.6 + ph) * 6.0)
                arm = float(6.0 + 11.0 * pulse * sp_fade)
                reach = math.ceil(1.4 * arm)
                x0, x1 = max(0, int(x) - reach), min(self.width, int(x) + reach + 1)
                y0, y1 = max(0, int(y) - reach), min(self.height, int(y) + reach + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                dx = np.abs(np.arange(x0, x1, dtype=np.float32) + 0.5 - x)[None, :]
                dy = np.abs(np.arange(y0, y1, dtype=np.float32) + 0.5 - y)[:, None]
                star = np.exp(-(dy / 0.85) ** 2 - (dx / (0.55 * arm)) ** 2)
                star += np.exp(-(dx / 0.85) ** 2 - (dy / (0.55 * arm)) ** 2)
                star += 0.65 * np.exp(-(dx ** 2 + dy ** 2) / 5.5)
                star = (star * sp_fade * pulse * 1.15).astype(np.float32)
                canvas[y0:y1, x0:x1] += star[..., None] * ICE_RIM
                mat_buf[y0:y1, x0:x1][star > 0.32] = SPARK_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        canvas = np.zeros((self.height, self.width, 3), np.float32)
        mat_buf = np.zeros((self.height, self.width), np.uint8)

        # Gentle hover + slow organic wingbeat once unfolded
        hover_y = math.sin(t_sec * 0.95) * (self.height * 0.014) * ease(4.0, 6.5, t_sec)
        flap_amp = 0.24 * ease(4.5, 7.2, t_sec)
        flap = math.cos(t_sec * 1.65) * flap_amp

        cx = self.width * 0.5
        cy = self.height * 0.48 + hover_y

        # Progressive assembly stages (0s -> 6s) matching reference cinematic reveal
        fw_open = ease(1.2, 4.3, t_sec)
        hw_open = ease(2.3, 5.4, t_sec)
        bd_open = ease(0.4, 2.4, t_sec)

        fw_sx = (0.12 + 0.88 * fw_open) * (1.0 - 0.30 * max(0.0, flap))
        hw_sx = (0.12 + 0.88 * hw_open) * (1.0 - 0.28 * max(0.0, flap))
        fw_y0 = cy - self.fw_rgb.shape[0] * 0.64
        hw_y0 = cy - self.hw_rgb.shape[0] * 0.16
        sheen = t_sec * 1.15

        # Subtle depth darkening on beat back-stroke
        wing_fade_fw = fw_open * (0.90 + 0.10 * (1.0 - flap))
        wing_fade_hw = hw_open * (0.88 + 0.12 * (1.0 - flap))

        # Hindwings sit beneath forewings
        self._stamp(canvas, mat_buf, self.hw_rgb, self.hw_a, self.hw_m, cx + 2, hw_y0, hw_sx, 1.0, False, wing_fade_hw, sheen + 0.5)
        self._stamp(canvas, mat_buf, self.hw_rgb, self.hw_a, self.hw_m, cx - 2, hw_y0, hw_sx, 1.0, True, wing_fade_hw, sheen + 0.5)

        # Forewings
        self._stamp(canvas, mat_buf, self.fw_rgb, self.fw_a, self.fw_m, cx + 2, fw_y0, fw_sx, 1.0, False, wing_fade_fw, sheen)
        self._stamp(canvas, mat_buf, self.fw_rgb, self.fw_a, self.fw_m, cx - 2, fw_y0, fw_sx, 1.0, True, wing_fade_fw, sheen)

        # Sculpted thorax, abdomen, head, eyes, and antennae
        bd_w = self.bd_rgb.shape[1]
        bd_h = self.bd_rgb.shape[0]
        self._stamp(
            canvas, mat_buf, self.bd_rgb, self.bd_a, self.bd_m,
            cx - bd_w * 0.5, cy - bd_h * 0.37, 1.0, 1.0, False, bd_open, sheen * 0.6,
        )

        # Floating dust & twinkling sparkles
        self._draw_dust_and_sparkles(canvas, mat_buf, t_sec)
        return canvas, mat_buf


class Painter:
    def __init__(self, width: int = WIDTH, height: int = HEIGHT):
        self.size = (width, height)
        self.k = width / 420.0
        self.canvas = pygame.Surface(self.size, 0, 32)
        size = max(5, round(CHAR_SIZE * self.k))
        font = load_font(size, BOLD)
        self.cell_w = font.size("0")[0]
        self.cell_h = max(1, round(size * LINE_HEIGHT))
        self.cols = max(1, width // self.cell_w)
        self.rows = max(1, height // self.cell_h)
        self.grid_size = (self.cols * self.cell_w, self.rows * self.cell_h)
        self.sample = (self.cols * CELL_SAMPLES[0], self.rows * CELL_SAMPLES[1])
        self.scene = MorphoScene(self.sample[0], self.sample[1])
        self._build_atlas(font)
        self._build_letters()
        self._build_bloom()

    def _build_atlas(self, font: pygame.font.Font) -> None:
        self.chars = sorted(set(" " + "".join(WORDS.values()) + EDGE_CHARS))
        self.blank = self.chars.index(" ")
        self.atlas = np.zeros((len(self.chars), self.cell_w, self.cell_h), np.uint32)
        shapes = np.zeros((len(self.chars), CELL_SAMPLES[0] * CELL_SAMPLES[1]), np.float32)
        for i, char in enumerate(self.chars):
            cell = pygame.Surface((self.cell_w, self.cell_h), 0, 32)
            glyph = font.render(char, True, (255, 255, 255))
            cell.blit(glyph, (0, (self.cell_h - glyph.get_height()) // 2))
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

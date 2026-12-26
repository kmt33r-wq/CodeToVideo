from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import pygame


WIDTH, HEIGHT = 420, 560
BACKGROUND = (0, 0, 0)
SEED = 412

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
BLOOM_TINT = (1.00, 0.86, 0.72)

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
TAU = 2.0 * math.pi

# Material IDs
BG_M = 0
STREET_M = 1
COAT_M = 2
DRESS_M = 3
RAIN_M = 4
LAMP_M = 5

WORDS = {
    STREET_M: "wetstones",
    COAT_M: "midnightcoat",
    DRESS_M: "waltzdress",
    RAIN_M: "/|\\:",
    LAMP_M: "*+.:",
}
EDGE_CHARS = ".,'\":;!/\\|()<>[]{}*^~"

# Palette
LAMP_GOLD = np.array([1.00, 0.82, 0.42], np.float32)
LAMP_AMBER = np.array([0.96, 0.58, 0.24], np.float32)
COOL_NIGHT = np.array([0.16, 0.26, 0.48], np.float32)

COAT_DARK = np.array([0.14, 0.16, 0.26], np.float32)
COAT_RIM = np.array([0.96, 0.78, 0.48], np.float32)

DRESS_DEEP = np.array([0.52, 0.08, 0.20], np.float32)
DRESS_MID = np.array([0.88, 0.22, 0.36], np.float32)
DRESS_HI = np.array([1.00, 0.74, 0.60], np.float32)

RAIN_WARM = np.array([0.96, 0.84, 0.66], np.float32)
RAIN_COOL = np.array([0.46, 0.64, 0.88], np.float32)
PAVEMENT_BASE = np.array([0.08, 0.11, 0.18], np.float32)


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


def build_dancing_couple(canvas: np.ndarray, mat_buf: np.ndarray, cx: float, ground_y: float, s: float, t_sec: float, fade: float) -> None:
    """Renders a graceful waltzing couple in warm backlit silhouette with flowing dress."""
    if fade <= 0.01:
        return
    # Local bounding box around the dancers for fast per-frame rendering
    x0 = max(0, int(cx - 115 * s))
    x1 = min(canvas.shape[1], int(cx + 115 * s))
    y0 = max(0, int(ground_y - 210 * s))
    y1 = min(canvas.shape[0], int(ground_y + 10 * s))
    if x0 >= x1 or y0 >= y1:
        return

    xx = np.arange(x0, x1, dtype=np.float32)[None, :]
    yy = np.arange(y0, y1, dtype=np.float32)[:, None]

    # Rhythmic slow waltz sway & flowing skirt lift
    sway = math.sin(t_sec * 1.45) * 8.5 * s
    lift = abs(math.sin(t_sec * 1.45)) * 5.0 * s
    spin_flare = 0.5 + 0.5 * math.sin(t_sec * 2.9 - 0.8)

    # Man (left, leading gracefully in tailored coat)
    mx = cx - 22.0 * s + sway * 0.65
    m_hip_y = ground_y - 84.0 * s - lift * 0.4
    m_sh_y = m_hip_y - 54.0 * s
    m_head_x, m_head_y = mx + 6.0 * s, m_sh_y - 22.0 * s

    m_mask = np.zeros_like(xx + yy)
    m_mask = np.maximum(m_mask, capsule_mask(xx, yy, mx - 8 * s, m_hip_y, mx - 18 * s, ground_y - 2 * s, 9.5 * s, 6.5 * s))
    m_mask = np.maximum(m_mask, capsule_mask(xx, yy, mx + 6 * s, m_hip_y, mx + 12 * s, ground_y - 2 * s, 9.5 * s, 6.5 * s))
    m_mask = np.maximum(m_mask, capsule_mask(xx, yy, mx, m_hip_y + 4 * s, mx + 5 * s, m_sh_y, 14.5 * s, 18.5 * s))
    # Reaching arms holding partner's waist and lifted hand
    hand_x = cx + 6.0 * s + sway * 1.05
    hand_y = m_sh_y - 34.0 * s + math.sin(t_sec * 1.45) * 6.0 * s
    m_mask = np.maximum(m_mask, capsule_mask(xx, yy, mx + 10 * s, m_sh_y + 4 * s, hand_x, hand_y, 5.5 * s, 3.6 * s))
    m_mask = np.maximum(m_mask, capsule_mask(xx, yy, mx - 6 * s, m_sh_y + 4 * s, cx + 22 * s + sway, m_hip_y - 16 * s, 6.0 * s, 4.2 * s))
    m_head = smoothstep(13.5 * s, 11.2 * s, np.sqrt((xx - m_head_x) ** 2 + ((yy - m_head_y) / 1.12) ** 2))
    m_mask = np.maximum(m_mask, m_head)

    # Golden backlight rim along shoulders & head facing the streetlamp above
    m_rim = np.clip(smoothstep(ground_y, m_sh_y - 30 * s, yy) * 0.65 + smoothstep(m_sh_y + 40 * s, m_head_y, yy) * 0.35, 0.0, 1.0)
    coat_edge = smoothstep(0.18, 0.85, m_mask) * smoothstep(0.99, 0.35, m_mask)
    m_col = mix(COAT_DARK, COAT_RIM, np.clip(coat_edge * 1.6 + m_rim * 0.36, 0.0, 1.0))

    # Woman (right, arched back in billowing crimson-rose gown)
    wx = cx + 20.0 * s + sway * 0.85
    w_hip_y = ground_y - 80.0 * s - lift * 0.55
    w_sh_y = w_hip_y - 46.0 * s
    w_head_x = wx + 12.0 * s + math.sin(t_sec * 1.45) * 4.0 * s
    w_head_y = w_sh_y - 19.0 * s

    w_body = np.zeros_like(m_mask)
    w_body = np.maximum(w_body, capsule_mask(xx, yy, wx + 2 * s, w_hip_y, wx - 4 * s, ground_y - 2 * s, 6.5 * s, 4.2 * s))
    w_body = np.maximum(w_body, capsule_mask(xx, yy, wx + 8 * s, w_hip_y, wx + 24 * s, ground_y - 8 * s - lift, 6.2 * s, 4.0 * s))
    w_body = np.maximum(w_body, capsule_mask(xx, yy, wx, w_hip_y, wx + 6 * s, w_sh_y, 9.5 * s, 11.5 * s))
    # Raised dancing arm joining partner's hand + arched neck/hair bun
    w_body = np.maximum(w_body, capsule_mask(xx, yy, wx + 4 * s, w_sh_y + 2 * s, hand_x, hand_y, 4.2 * s, 3.0 * s))
    w_body = np.maximum(w_body, capsule_mask(xx, yy, wx + 4 * s, w_sh_y + 2 * s, mx + 4 * s, m_sh_y + 2 * s, 4.2 * s, 3.2 * s))
    w_head = smoothstep(12.0 * s, 9.8 * s, np.sqrt((xx - w_head_x) ** 2 + ((yy - w_head_y) / 1.1) ** 2))
    w_bun = smoothstep(6.2 * s, 4.5 * s, np.sqrt((xx - (w_head_x + 10 * s)) ** 2 + (yy - (w_head_y - 3 * s)) ** 2))
    w_body = np.maximum(w_body, np.maximum(w_head, w_bun))

    # Sweeping flared skirt swaying dynamically in the waltz spin
    dy_sk = (yy - w_hip_y) / max(1.0, 68.0 * s)
    sk_center = wx + 8.0 * s + (14.0 + 18.0 * spin_flare) * s * dy_sk + sway * 0.4 * dy_sk
    sk_hw = (10.0 + (48.0 + 22.0 * spin_flare) * np.clip(dy_sk, 0.0, 1.0) ** 0.85) * s
    hem_wave = 5.5 * s * np.sin((xx - sk_center) * (0.14 / s) + t_sec * 3.2)
    skirt_m = (
        smoothstep(sk_hw + 3.0, sk_hw - 3.0, np.abs(xx - sk_center))
        * smoothstep(-0.04, 0.06, dy_sk)
        * smoothstep(1.02 * (68.0 * s) + hem_wave, 0.90 * (68.0 * s) + hem_wave, yy - w_hip_y)
    )
    pleat = 0.5 + 0.5 * np.sin((xx - sk_center) * (0.28 / s) + dy_sk * 2.2)
    dr_lit = np.clip(0.28 + 0.44 * pleat + 0.34 * (1.0 - np.abs(xx - sk_center) / np.maximum(sk_hw, 12.0)), 0.0, 1.0)
    dr_col = mix(DRESS_DEEP, DRESS_MID, smoothstep(0.08, 0.65, dr_lit))
    dr_col = mix(dr_col, DRESS_HI, smoothstep(0.72, 0.99, dr_lit))

    dst = canvas[y0:y1, x0:x1]
    ma = (m_mask * np.float32(fade))
    dst[:] = dst * (1.0 - ma[..., None]) + m_col * ma[..., None]
    mat_buf[y0:y1, x0:x1][ma > 0.30] = COAT_M

    w_edge = smoothstep(0.18, 0.85, w_body) * smoothstep(0.99, 0.35, w_body)
    wa = (w_body * np.float32(fade))
    dst[:] = dst * (1.0 - wa[..., None]) + (mix(COAT_DARK * 1.15, DRESS_HI, np.clip(0.45 + 0.35 * w_edge, 0.0, 1.0))) * wa[..., None]
    sa = (skirt_m * np.float32(fade))
    dst[:] = dst * (1.0 - sa[..., None]) + dr_col * sa[..., None]
    mat_buf[y0:y1, x0:x1][sa > 0.30] = DRESS_M


class Scene:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.rng = np.random.default_rng(SEED)
        s = width / 420.0
        self.s = s
        self.ground_y = height * 0.78
        self.lamp_x = width * 0.28
        self.lamp_y = height * 0.21
        self.cx = width * 0.52

        # Precompute vintage streetlamp post, glowing beam cone, distant city bokeh & wet cobblestone base
        self._build_backdrop()

        # Slanted falling rain streaks
        n_rain = 120
        self.rain_x = self.rng.uniform(-40.0, width + 40.0, n_rain).astype(np.float32)
        self.rain_y = self.rng.uniform(0.0, height, n_rain).astype(np.float32)
        self.rain_spd = self.rng.uniform(220.0, 360.0, n_rain).astype(np.float32)
        self.rain_len = self.rng.uniform(14.0, 26.0, n_rain).astype(np.float32) * s

        # Concentric splash ripple rings on wet street
        n_rip = 12
        self.rip_x = self.rng.uniform(30.0, width - 30.0, n_rip).astype(np.float32)
        self.rip_y = self.rng.uniform(self.ground_y + 12.0 * s, height - 18.0 * s, n_rip).astype(np.float32)
        self.rip_ph = self.rng.uniform(0.0, TAU, n_rip).astype(np.float32)

    def _build_backdrop(self) -> None:
        h, w = self.height, self.width
        s = self.s
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

        # Cool twilight mist + warm volumetric streetlamp cone illuminating dancers
        bg = COOL_NIGHT * (0.28 * (1.0 - yy / h))[..., None]
        cone_dx = xx - (self.lamp_x + (yy - self.lamp_y) * 0.34)
        cone_w = np.clip(18.0 * s + (yy - self.lamp_y) * 0.42, 18.0 * s, 210.0 * s)
        cone = (
            np.exp(-((cone_dx / cone_w) ** 2))
            * smoothstep(self.lamp_y - 12 * s, self.lamp_y + 18 * s, yy)
            * smoothstep(h, self.ground_y - 20 * s, yy)
            * np.clip(1.0 - (yy - self.lamp_y) / (h * 0.85), 0.16, 1.0)
        )
        bg += (cone * 0.36)[..., None] * LAMP_AMBER

        # Vintage iron lamppost pole & curved arm
        post = smoothstep(5.0 * s, 2.2 * s, np.abs(xx - (self.lamp_x - 36 * s))) * smoothstep(self.lamp_y + 24 * s, self.lamp_y + 30 * s, yy) * smoothstep(self.ground_y + 18 * s, self.ground_y, yy)
        arm = smoothstep(4.0 * s, 1.6 * s, np.abs(yy - (self.lamp_y + 6 * s + 0.008 * ((xx - self.lamp_x) ** 2)))) * smoothstep(self.lamp_x - 38 * s, self.lamp_x - 34 * s, xx) * smoothstep(self.lamp_x + 4 * s, self.lamp_x, xx)
        iron_m = np.maximum(post, arm)
        bg = bg * (1.0 - iron_m[..., None]) + (COAT_DARK * 0.65) * iron_m[..., None]

        # Glowing lantern bulb orb
        ld = np.sqrt((xx - self.lamp_x) ** 2 + (yy - self.lamp_y) ** 2)
        bg += (np.exp(-(ld / (26.0 * s)) ** 2) * 0.92)[..., None] * LAMP_AMBER
        bg += (np.exp(-(ld / (10.0 * s)) ** 2) * 1.48)[..., None] * LAMP_GOLD

        # Distant warm city bokeh orbs
        bokeh_pts = [(0.74, 0.56, 16), (0.86, 0.60, 12), (0.14, 0.62, 11), (0.64, 0.64, 9), (0.90, 0.48, 14)]
        for bx, by, br in bokeh_pts:
            bd = np.sqrt((xx - bx * w) ** 2 + (yy - by * h) ** 2)
            bg += (smoothstep(br * s, br * s * 0.55, bd) * 0.18)[..., None] * LAMP_GOLD

        # Wet reflective street plane with puddle glow under the dancers
        g_m = smoothstep(self.ground_y - 3.0, self.ground_y + 5.0, yy)
        puddle = np.exp(-(((xx - self.cx) / (98.0 * s)) ** 2 + ((yy - (self.ground_y + 42 * s)) / (44.0 * s)) ** 2))
        street_col = mix(PAVEMENT_BASE, LAMP_AMBER * 0.68, puddle * 0.85)
        street_col += (np.exp(-(((xx - self.lamp_x) / (46.0 * s)) ** 2)) * np.exp(-((yy - self.ground_y) / (74.0 * s)) ** 2) * 0.55)[..., None] * LAMP_GOLD
        bg = bg * (1.0 - g_m[..., None]) + street_col * g_m[..., None]

        # Vertical blurred crimson reflection hint of the dress inside the wet puddle
        ref_dx = (xx - (self.cx + 18 * s)) / (36.0 * s)
        ref_dy = (yy - (self.ground_y + 38 * s)) / (36.0 * s)
        dress_ref = np.exp(-(ref_dx * ref_dx + ref_dy * ref_dy)) * g_m * 0.42
        bg += dress_ref[..., None] * DRESS_MID

        self.backdrop = bg.astype(np.float32)
        self.base_mat = np.zeros((h, w), np.uint8)
        self.base_mat[ld < 12.0 * s] = LAMP_M
        self.base_mat[g_m > 0.35] = STREET_M

    def _draw_rain_and_ripples(self, canvas: np.ndarray, mat_buf: np.ndarray, t_sec: float, fade: float) -> None:
        if fade <= 0.01:
            return
        s = self.s
        # Expanding puddle rings
        for rx, ry, ph in zip(self.rip_x, self.rip_y, self.rip_ph):
            life = ((t_sec * 0.82 + float(ph) / TAU) % 1.0)
            rad = (4.0 + 24.0 * life) * s
            amt = float(fade * (1.0 - life) * 0.58)
            lx0, lx1 = max(0, int(rx - rad - 3)), min(self.width, int(rx + rad + 4))
            ly0, ly1 = max(int(self.ground_y), int(ry - rad * 0.32 - 3)), min(self.height, int(ry + rad * 0.32 + 4))
            if lx0 >= lx1 or ly0 >= ly1:
                continue
            dx = np.arange(lx0, lx1, dtype=np.float32)[None, :] - rx
            dy = (np.arange(ly0, ly1, dtype=np.float32)[:, None] - ry) / 0.30
            ring = (amt * np.exp(-((np.sqrt(dx * dx + dy * dy) - rad) / 1.7) ** 2)).astype(np.float32)
            canvas[ly0:ly1, lx0:lx1] += ring[..., None] * LAMP_GOLD

        # Slanted rain streaks sparkling gold when crossing the streetlamp beam
        slant_x = -0.22
        for rx, ry, spd, rlen in zip(self.rain_x, self.rain_y, self.rain_spd, self.rain_len):
            y_head = (float(ry) + t_sec * float(spd)) % (self.height + 36) - 18
            x_head = (float(rx) + t_sec * float(spd) * slant_x) % (self.width + 36) - 18
            # Warm golden illumination inside lamp cone
            cone_cx = self.lamp_x + (y_head - self.lamp_y) * 0.34
            in_cone = math.exp(-((x_head - cone_cx) / (95.0 * s)) ** 2)
            col = RAIN_COOL * (1.0 - in_cone) + RAIN_WARM * in_cone
            for k in range(6):
                u = k / 5.0
                px = int(x_head - u * float(rlen) * slant_x)
                py = int(y_head - u * float(rlen))
                if 0 <= px < self.width and 0 <= py < self.height:
                    amt = float(fade * (1.0 - u * 0.62) * (0.42 + 0.56 * in_cone))
                    canvas[py, px] += amt * col
                    if amt > 0.36:
                        mat_buf[py, px] = RAIN_M

    def render(self, t_sec: float) -> tuple[np.ndarray, np.ndarray]:
        bf = ease(0.0, 1.5, t_sec)
        canvas = self.backdrop * np.float32(bf)
        mat_buf = np.where(bf > 0.25, self.base_mat, 0).astype(np.uint8)

        build_dancing_couple(canvas, mat_buf, self.cx, self.ground_y, self.s, t_sec, ease(0.5, 2.0, t_sec))
        self._draw_rain_and_ripples(canvas, mat_buf, t_sec, ease(0.1, 1.4, t_sec))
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
        self.letters = np.full((LAMP_M + 1, self.rows, self.cols), self.blank, np.intp)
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
            special = (cell_kind.ravel()[edge] == LAMP_M) | (cell_kind.ravel()[edge] == RAIN_M)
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

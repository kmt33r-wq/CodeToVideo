/* eslint-disable no-restricted-globals */
/**
 * Pyodide Web Worker for running unchanged Python art templates
 * (both `art(t)` scripts and `pygame` Painter/Scene scripts like peony_bouquet.py)
 * using numpy + pillow + DejaVuSansMono.ttf inside the browser.
 *
 * Never calls `main()`.
 */

const PYODIDE_VERSION = '0.27.5';
const PYODIDE_INDEX_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
const FONT_REGULAR_PATH = new URL('fonts/DejaVuSansMono.ttf', self.location.href).href;
const FONT_BOLD_PATH = new URL('fonts/DejaVuSansMono-Bold.ttf', self.location.href).href;
const FONT_UI_REGULAR_PATH = new URL('fonts/JetBrainsMono-Regular.ttf', self.location.href).href;
const FONT_UI_BOLD_PATH = new URL('fonts/JetBrainsMono-Bold.ttf', self.location.href).href;

const PYODIDE_CACHE_NAME = `athar-pyodide-v${PYODIDE_VERSION}`;
const _origFetch = self.fetch.bind(self);

function _isCacheableRuntimeUrl(url) {
  return (
    typeof url === 'string' &&
    (url.startsWith(PYODIDE_INDEX_URL) || url.includes('/fonts/'))
  );
}

async function _cachedFetch(input, init) {
  const method = (init && init.method ? init.method : input instanceof Request ? input.method : 'GET').toUpperCase();
  const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
  if (method !== 'GET' || !_isCacheableRuntimeUrl(url) || typeof caches === 'undefined') {
    return _origFetch(input, init);
  }
  try {
    const cache = await caches.open(PYODIDE_CACHE_NAME);
    const cached = await cache.match(url, { ignoreVary: true });
    if (cached) return cached;
    const res = await _origFetch(input, init);
    if (res && res.ok && res.type !== 'opaque') {
      cache.put(url, res.clone()).catch(() => {});
    }
    return res;
  } catch {
    return _origFetch(input, init);
  }
}

self.fetch = _cachedFetch;

let pyodide = null;
let initPromise = null;
let activeScriptKey = null;

function postProgress(stage, message, percent) {
  self.postMessage({ type: 'progress', stage, message, percent });
}

const PYTHON_BOOTSTRAP = `
import io
import math
import os
import sys
import types
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# ---------------------------------------------------------------------------
# Lightweight pygame compatibility shim backed by NumPy + Pillow
# Allows running unchanged pygame scripts inside Pyodide without SDL/display.
# ---------------------------------------------------------------------------

def _clamp_u8(arr):
    return np.clip(arr, 0, 255).astype(np.uint8)

def _unpack_color(color):
    if isinstance(color, (tuple, list, np.ndarray)):
        r = int(color[0]) if len(color) > 0 else 0
        g = int(color[1]) if len(color) > 1 else 0
        b = int(color[2]) if len(color) > 2 else 0
        return (r, g, b)
    v = int(color)
    return ((v >> 16) & 255, (v >> 8) & 255, v & 255)

class _Surface:
    def __init__(self, size, flags=0, depth=32):
        w, h = max(1, int(size[0])), max(1, int(size[1]))
        self._arr = np.zeros((h, w, 3), dtype=np.uint8)

    def get_width(self):
        return int(self._arr.shape[1])

    def get_height(self):
        return int(self._arr.shape[0])

    def get_size(self):
        return (int(self._arr.shape[1]), int(self._arr.shape[0]))

    def fill(self, color):
        r, g, b = _unpack_color(color)
        self._arr[:, :, 0] = r
        self._arr[:, :, 1] = g
        self._arr[:, :, 2] = b

    def convert(self, other=None):
        s = _Surface(self.get_size())
        s._arr = self._arr.copy()
        return s

    def copy(self):
        return self.convert()

    def blit(self, source, dest=(0, 0), area=None, special_flags=0):
        src = source._arr
        if area is not None:
            ax, ay, aw, ah = [int(v) for v in area]
            src = src[max(0, ay):max(0, ay + ah), max(0, ax):max(0, ax + aw)]
        dx, dy = int(dest[0]), int(dest[1])
        sh, sw = src.shape[:2]
        dh, dw = self._arr.shape[:2]

        sx0 = max(0, -dx)
        sy0 = max(0, -dy)
        dx0 = max(0, dx)
        dy0 = max(0, dy)
        cw = min(sw - sx0, dw - dx0)
        ch = min(sh - sy0, dh - dy0)
        if cw <= 0 or ch <= 0:
            return

        dst_view = self._arr[dy0:dy0 + ch, dx0:dx0 + cw]
        src_view = src[sy0:sy0 + ch, sx0:sx0 + cw]

        if special_flags == BLEND_RGB_MULT:
            buf = _get_scratch_u16(dst_view.shape)
            np.multiply(dst_view, src_view, out=buf, dtype=np.uint16)
            np.floor_divide(buf, 255, out=buf)
            np.copyto(dst_view, buf, casting="unsafe")
        elif special_flags == BLEND_RGB_ADD:
            buf = _get_scratch_u16(dst_view.shape)
            np.add(dst_view, src_view, out=buf, dtype=np.uint16)
            np.minimum(buf, 255, out=buf)
            np.copyto(dst_view, buf, casting="unsafe")
        elif special_flags == BLEND_RGB_MAX:
            np.maximum(dst_view, src_view, out=dst_view)
        else:
            dst_view[:] = src_view

_SCRATCH_U16 = {}

def _get_scratch_u16(shape):
    buf = _SCRATCH_U16.get(shape)
    if buf is None:
        buf = np.empty(shape, dtype=np.uint16)
        _SCRATCH_U16[shape] = buf
    return buf

BLEND_RGB_ADD = 1
BLEND_RGB_MULT = 3
BLEND_RGB_MAX = 8
HIDDEN = 0x80
QUIT = 256
KEYDOWN = 768
K_ESCAPE = 27

def _arr_to_rgb_hwc(arr):
    a = np.asarray(arr)
    if a.ndim == 2:
        # Packed 0xRRGGBB shape (W, H) -> (H, W, 3) via little-endian byte view (zero bit shifts)
        u = np.ascontiguousarray(a, dtype=np.uint32)
        bytes_view = u.view(np.uint8).reshape(u.shape[0], u.shape[1], 4)
        return bytes_view[:, :, 2::-1].transpose(1, 0, 2)
    elif a.ndim == 3:
        # (W, H, 3) -> (H, W, 3)
        if a.dtype == np.uint8:
            return a[:, :, :3].transpose(1, 0, 2)
        return a[:, :, :3].astype(np.uint8).transpose(1, 0, 2)
    raise ValueError(f"Unsupported surfarray shape: {a.shape}")

class _SurfarrayModule:
    @staticmethod
    def array3d(surface):
        return surface._arr.transpose(1, 0, 2).copy()

    @staticmethod
    def make_surface(arr):
        rgb = _arr_to_rgb_hwc(arr)
        s = _Surface((rgb.shape[1], rgb.shape[0]))
        s._arr[:] = rgb
        return s

    @staticmethod
    def blit_array(surface, arr):
        rgb = _arr_to_rgb_hwc(arr)
        if rgb.shape[:2] != surface._arr.shape[:2]:
            img = Image.fromarray(rgb, mode="RGB").resize(surface.get_size(), Image.Resampling.NEAREST)
            rgb = np.asarray(img, dtype=np.uint8)
        surface._arr[:] = rgb

class _TransformModule:
    @staticmethod
    def scale(surface, size):
        w, h = max(1, int(size[0])), max(1, int(size[1]))
        img = Image.fromarray(surface._arr, mode="RGB").resize((w, h), Image.Resampling.NEAREST)
        out = _Surface((w, h))
        out._arr[:] = np.asarray(img, dtype=np.uint8)
        return out

    @staticmethod
    def smoothscale(surface, size):
        w, h = max(1, int(size[0])), max(1, int(size[1]))
        img = Image.fromarray(surface._arr, mode="RGB").resize((w, h), Image.Resampling.BILINEAR)
        out = _Surface((w, h))
        out._arr[:] = np.asarray(img, dtype=np.uint8)
        return out

_FONT_REGULAR = "/fonts/DejaVuSansMono.ttf"
_FONT_BOLD = "/fonts/DejaVuSansMono-Bold.ttf"
_FONT_UI_REGULAR = "/fonts/JetBrainsMono-Regular.ttf"
_FONT_UI_BOLD = "/fonts/JetBrainsMono-Bold.ttf"
_FONT_CACHE = {}

def _get_pil_font(path, size):
    key = (path, max(1, int(size)))
    cached = _FONT_CACHE.get(key)
    if cached is not None:
        return cached
    chosen = path if (path and os.path.exists(path)) else _FONT_REGULAR
    try:
        f = ImageFont.truetype(chosen, key[1])
    except Exception:
        f = ImageFont.load_default()
    _FONT_CACHE[key] = f
    return f

class _Font:
    def __init__(self, path, size):
        self._size = max(1, int(size))
        self._font = _get_pil_font(path, self._size)
        try:
            ascent, descent = self._font.getmetrics()
            self._linesize = max(1, int(ascent + descent))
        except Exception:
            self._linesize = max(1, int(round(self._size * 1.18)))

    def size(self, text):
        if not text:
            return (0, self._linesize)
        try:
            advance = int(math.ceil(self._font.getlength(text)))
        except Exception:
            bbox = self._font.getbbox(text)
            advance = max(1, int(bbox[2] - bbox[0]))
        return (max(1, advance), self._linesize)

    def get_linesize(self):
        return self._linesize

    def get_height(self):
        return self._linesize

    def render(self, text, antialias, color, background=None):
        w, h = self.size(text)
        w = max(1, w)
        h = max(1, h)
        bg = _unpack_color(background) if background is not None else (0, 0, 0)
        fg = _unpack_color(color)
        img = Image.new("RGB", (w, h), bg)
        if text:
            draw = ImageDraw.Draw(img)
            draw.text((0, 0), text, font=self._font, fill=fg)
        s = _Surface((w, h))
        s._arr = np.asarray(img, dtype=np.uint8).copy()
        return s

class _FontModule:
    Font = _Font

    @staticmethod
    def init():
        pass

    @staticmethod
    def match_font(names, bold=False, italic=False):
        if bold and os.path.exists(_FONT_BOLD):
            return _FONT_BOLD
        return _FONT_REGULAR

class _DisplayModule:
    @staticmethod
    def get_desktop_sizes():
        return [(1080, 1920)]

    @staticmethod
    def set_mode(size, flags=0):
        return _Surface(size)

    @staticmethod
    def set_caption(title):
        pass

    @staticmethod
    def flip():
        pass

class _ImageModule:
    @staticmethod
    def save(surface, path):
        Image.fromarray(surface._arr, mode="RGB").save(path)

class _EventObj:
    type = QUIT
    key = K_ESCAPE

class _EventModule:
    @staticmethod
    def wait():
        return _EventObj()

def _install_pygame_shim():
    pg = types.ModuleType("pygame")
    pg.Surface = _Surface
    pg.BLEND_RGB_ADD = BLEND_RGB_ADD
    pg.BLEND_RGB_MULT = BLEND_RGB_MULT
    pg.BLEND_RGB_MAX = BLEND_RGB_MAX
    pg.HIDDEN = HIDDEN
    pg.QUIT = QUIT
    pg.KEYDOWN = KEYDOWN
    pg.K_ESCAPE = K_ESCAPE
    pg.init = lambda: (0, 0)
    pg.quit = lambda: None
    pg.surfarray = _SurfarrayModule()
    pg.transform = _TransformModule()
    pg.font = _FontModule()
    pg.display = _DisplayModule()
    pg.image = _ImageModule()
    pg.event = _EventModule()
    sys.modules["pygame"] = pg

_install_pygame_shim()

# ---------------------------------------------------------------------------
# Template Execution + Dual-Mode Frame Composer (art(t) OR Painter/Scene)
# ---------------------------------------------------------------------------

_STATE = {
    "code": "",
    "lines": [],
    "ns": None,
    "mode": None,      # "art" | "painter" | "static"
    "painter": None,
    "art_size": (540, 720),
    "cached_final_art": None,
    "header_font_cache": {},
    "code_font_cache": {},
    "page_canvas": None,
    "page_canvas_size": None,
    "panel_cache_key": None,
    "panel_cache_img": None,
    "anchor_start": 0,
    "anchor_slice": [],
    "anchor_total_chars": 0,
}

def _smooth(a, b, x):
    if b == a:
        return 1.0 if x >= b else 0.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)

import ast

def _compile_for_wasm32(code, filename):
    """
    On 32-bit Pyodide (wasm32), np.intp is int32, so scripts written on 64-bit Python
    that explicitly cast indices with np.int64 fail inside ndarray.take() /
    np.take_along_axis() with:
      TypeError: Cannot cast array data from dtype('int64') to dtype('int32')
    Rewrite np.int64 -> np.intp in the compiled AST only (leaving the user's source
    file completely unchanged on disk and in the editor).
    """
    if np.dtype(np.intp).itemsize >= 8:
        return compile(code, filename, "exec")

    class _Int64ToIntp(ast.NodeTransformer):
        def visit_Attribute(self, node):
            self.generic_visit(node)
            if (
                node.attr == "int64"
                and isinstance(node.value, ast.Name)
                and node.value.id in ("np", "numpy")
            ):
                return ast.copy_location(
                    ast.Attribute(value=node.value, attr="intp", ctx=node.ctx), node
                )
            return node

        def visit_ImportFrom(self, node):
            if node.module == "numpy":
                new_names = []
                changed = False
                for alias in node.names:
                    if alias.name == "int64":
                        new_names.append(
                            ast.alias(name="intp", asname=alias.asname or "int64")
                        )
                        changed = True
                    else:
                        new_names.append(alias)
                if changed:
                    node.names = new_names
            return node

    tree = ast.parse(code, filename=filename)
    tree = _Int64ToIntp().visit(tree)
    ast.fix_missing_locations(tree)
    return compile(tree, filename, "exec")

def _load_template(code, filename="template.py", art_w=540, art_h=720):
    _install_pygame_shim()
    ns = {"__name__": "__template__", "__file__": filename}
    exec(_compile_for_wasm32(code, filename), ns)

    lines = code.replace("\\r\\n", "\\n").split("\\n")
    _STATE["code"] = code
    _STATE["lines"] = lines
    _STATE["ns"] = ns
    _STATE["art_size"] = (int(art_w), int(art_h))
    _STATE["cached_final_art"] = None
    _STATE["painter"] = None
    _STATE["panel_cache_key"] = None
    _STATE["panel_cache_img"] = None

    # Precompute code-window anchor lines once per script load
    total_lines = len(lines)
    start_line = 0
    for marker in (
        "def build_peony",
        "def build_wing_sprite",
        "def build_sakura_blossom",
        "def build_lotus_layer",
        "def build_rose_petal",
        "def build_pine_bough",
        "def build_snowflake_crystal",
        "def build_bouquet_rose",
        "def build_snow_cottage",
        "def build_wooden_boat",
        "def build_dancing_couple",
        "def build_embrace_umbrella",
    ):
        found = next((i for i, ln in enumerate(lines) if ln.startswith(marker)), None)
        if found is not None:
            start_line = max(0, found - 2)
            break
    lines_to_type = min(68 if total_lines > 120 else total_lines, total_lines - start_line)
    slice_lines = lines[start_line:start_line + lines_to_type]
    _STATE["anchor_start"] = start_line
    _STATE["anchor_slice"] = slice_lines
    _STATE["anchor_total_chars"] = sum(len(l) + 1 for l in slice_lines)

    if "art" in ns and callable(ns["art"]):
        _STATE["mode"] = "art"
        return {"mode": "art", "username": str(ns.get("USERNAME", "ahm3d.dev"))}

    if "Painter" in ns:
        painter = ns["Painter"](int(art_w), int(art_h))
        _STATE["painter"] = painter
        _STATE["mode"] = "painter"
        return {"mode": "painter", "username": str(ns.get("USERNAME", "ahm3d.dev"))}

    if "render_frame" in ns and callable(ns["render_frame"]):
        _STATE["mode"] = "render_frame"
        return {"mode": "render_frame", "username": str(ns.get("USERNAME", "ahm3d.dev"))}

    raise RuntimeError("يجب أن يحتوي ملف بايثون على دالة art(t) أو render_frame(frame) أو كلاس Painter.")

def _compose_painter_art_at(t_sec, show_glow=True):
    """
    Renders the exact unchanged Painter/Scene Python objects at time t_sec (0..15s)
    matching the reference video's progressive assembly while keeping every single
    drawing operation inside the original Python Painter/Scene code.
    """
    painter = _STATE["painter"]
    ns = _STATE["ns"]
    scene = painter.scene

    has_scene_parts = all(
        hasattr(scene, attr)
        for attr in ("back", "front", "skirt", "apron", "stems", "lower_stems",
                     "leaves", "fillers", "sprigs", "peonies", "_dust", "_petals",
                     "_paper", "_ribbon", "_sparkle")
    )

    # Full completed frame cache for steady-state loop or unknown Painter layouts
    if not has_scene_parts:
        if _STATE["cached_final_art"] is None:
            surf = painter.draw()
            _STATE["cached_final_art"] = surf._arr.copy()
        return _STATE["cached_final_art"]

    knot = ns.get("KNOT", (243.0, 965.0))
    sheen_base = float(ns.get("SHEEN", 0.0))
    sheen = sheen_base + 0.35 * math.sin(t_sec * 0.85)
    glow_tint = float(ns.get("GLOW_TINT", 0.28)) if show_glow else 0.0
    bg_color = ns.get("BACKGROUND", (0, 0, 0))
    back_petals = ns.get("BACK_PETALS", ())
    front_petals = ns.get("FRONT_PETALS", ())
    sprigs_spec = ns.get("SPRIGS", ())
    sprig_tilts = ns.get("SPRIG_TILTS", ())
    leaves_spec = ns.get("LEAVES", ())
    leaf_tilts = ns.get("LEAF_TILTS", ())
    fillers_spec = ns.get("FILLERS", ())
    flowers_spec = ns.get("FLOWERS", ())
    bow_tilt = float(ns.get("BOW_TILT", 0.0))
    tails_spec = ns.get("TAILS", ())
    ribbon_wave = float(ns.get("RIBBON_WAVE", 0.0))

    # Build frame buffers identically to Scene.render()
    scene.image = np.zeros((scene.width * scene.height, 3), np.float32)
    scene.kind = np.zeros(scene.width * scene.height, np.uint8)

    # 0.0s -> 1.5s: Dust & soft floating back petals
    dust_fade = _smooth(0.0, 1.4, t_sec)
    if dust_fade > 0.01:
        scene._dust()
        if dust_fade < 0.99:
            scene.image *= np.float32(dust_fade)

    if back_petals and t_sec > 0.2:
        p_fade = _smooth(0.2, 2.2, t_sec)
        drift_y = (t_sec - 0.2) * 4.5
        shifted_back = [
            ((spot[0] + math.sin(t_sec * 0.6 + idx) * 6.0, spot[1] + drift_y * (0.4 + 0.1 * (idx % 3))),
             size, (pose[0] + t_sec * 0.08, pose[1] + t_sec * 0.05, pose[2]), light, fade * p_fade)
            for idx, (spot, size, pose, light, fade) in enumerate(back_petals)
        ]
        scene._petals(shifted_back)

    # 0.3s -> 2.4s: Back wrapping papers
    for i, paper in enumerate(scene.back):
        fade = _smooth(0.35 + i * 0.26, 1.45 + i * 0.26, t_sec)
        if fade > 0.01:
            scene.stamp(paper, knot, sheen=sheen - i, fade=fade)

    # 0.9s -> 2.6s: Skirt, lower stems, apron
    skirt_fade = _smooth(0.9, 2.0, t_sec)
    if skirt_fade > 0.01:
        scene.stamp(scene.skirt, knot, sheen=sheen, fade=skirt_fade)
    lstem_fade = _smooth(1.1, 2.1, t_sec)
    if lstem_fade > 0.01:
        scene.stamp(scene.lower_stems, knot, sheen=sheen, fade=lstem_fade)
    apron_fade = _smooth(1.3, 2.35, t_sec)
    if apron_fade > 0.01:
        scene.stamp(scene.apron, knot, sheen=sheen, fade=apron_fade)

    # 1.2s -> 3.0s: Sprigs, main stems, leaves
    n_sprigs = max(1, len(scene.sprigs))
    for i, (sprig, spec, tilt) in enumerate(zip(scene.sprigs, sprigs_spec, sprig_tilts)):
        st = 1.2 + (i / n_sprigs) * 1.1
        fade = _smooth(st, st + 0.65, t_sec)
        if fade > 0.01:
            scene.stamp(sprig, spec[0], tilt, sheen=sheen, fade=fade)

    stem_fade = _smooth(1.3, 2.25, t_sec)
    if stem_fade > 0.01:
        scene.stamp(scene.stems, knot, sheen=sheen, fade=stem_fade)

    n_leaves = max(1, len(scene.leaves))
    for i, (leaf, spec, tilt) in enumerate(zip(scene.leaves, leaves_spec, leaf_tilts)):
        st = 1.5 + (i / n_leaves) * 0.9
        fade = _smooth(st, st + 0.65, t_sec)
        if fade > 0.01:
            scene.stamp(leaf, spec[0], tilt, sheen=sheen, fade=fade)

    # 2.0s -> 4.2s: Baby's-breath / filler blossoms
    n_fill = max(1, len(scene.fillers))
    for i, (filler, (x, y, _, tilt)) in enumerate(zip(scene.fillers, fillers_spec)):
        st = 1.9 + (i / n_fill) * 1.6
        fade = _smooth(st, st + 0.55, t_sec)
        if fade > 0.01:
            scene.stamp(filler, (x, y), tilt, sheen=sheen, fade=fade)

    # 2.1s -> 5.2s: Peonies bloom one by one
    n_peonies = max(1, len(scene.peonies))
    for i, (peony, (x, y, *_, tilt)) in enumerate(zip(scene.peonies, flowers_spec)):
        st = 2.0 + i * 0.58
        fade = _smooth(st, st + 1.05, t_sec)
        if fade > 0.01:
            scene.stamp(peony, (x, y), tilt + (1.0 - fade) * 0.05, sheen=sheen, fade=fade)

    # 4.2s -> 6.0s: Front wrapping paper sheets
    for i, paper in enumerate(scene.front):
        fade = _smooth(4.15 + i * 0.35, 5.35 + i * 0.35, t_sec)
        if fade > 0.01:
            scene.stamp(paper, knot, sheen=sheen - i, fade=fade)

    # 4.9s -> 6.7s: Satin ribbon tails + bow with gentle breeze wave
    rib_fade = _smooth(4.9, 6.2, t_sec)
    if rib_fade > 0.01:
        for tail, (points, _, (first, second)) in zip(scene.tails, tails_spec):
            reach = 1.03 * points[-1][1]
            phase = t_sec * 0.9
            def wave(y, reach=reach, first=first, second=second, phase=phase):
                share = np.maximum(y, 0) / reach
                swing = np.sin(first + phase - 3.0 * share) + 0.35 * np.sin(second + phase * 1.3 - 6.0 * share)
                return ribbon_wave * share ** 1.4 * swing
            scene.stamp(tail, knot, bend=wave, sheen=sheen, fade=rib_fade)
        bow_fade = _smooth(5.3, 6.5, t_sec)
        if bow_fade > 0.01:
            scene.stamp(scene.bow, knot, bow_tilt, sheen=sheen, fade=bow_fade)

    # 5.6s+: Twinkling sparkles
    spark_fade = _smooth(5.6, 7.2, t_sec)
    if spark_fade > 0.01:
        saved_light = scene.sparkle_light
        twinkle = 0.72 + 0.28 * np.sin(t_sec * 2.4 + np.arange(len(saved_light)) * 1.7)
        try:
            scene.sparkle_light = saved_light * (spark_fade * twinkle)
            scene._sparkle()
        finally:
            scene.sparkle_light = saved_light

    # 6.0s+: Drifting front petals
    if front_petals and t_sec > 5.8:
        fp_fade = _smooth(5.8, 7.8, t_sec)
        drift_y = (t_sec - 5.8) * 6.5
        shifted_front = [
            ((spot[0] + math.sin(t_sec * 0.75 + idx * 1.3) * 8.0, spot[1] + drift_y * (0.3 + 0.08 * (idx % 4))),
             size, (pose[0] + t_sec * 0.1, pose[1] - t_sec * 0.06, pose[2]), light, fade * fp_fade)
            for idx, (spot, size, pose, light, fade) in enumerate(front_petals)
        ]
        scene._petals(shifted_front)

    # Run the EXACT unchanged Painter post-pipeline (_bloom -> _cells -> _characters -> atlas composite)
    image = scene.image.reshape(scene.height, scene.width, 3)
    kind = scene.kind.reshape(scene.height, scene.width)
    glow = painter._bloom(image) if show_glow else np.zeros_like(image)
    char, front, back = painter._characters(*painter._cells(image + glow_tint * glow, kind))

    import pygame
    ink = painter.atlas[char.T].transpose(0, 2, 1, 3).reshape(painter.grid_size)
    mask = pygame.Surface(painter.grid_size, 0, 32)
    pygame.surfarray.blit_array(mask, ink)
    letters = painter._layer(front)
    letters.blit(mask, (0, 0), special_flags=pygame.BLEND_RGB_MULT)
    pygame.surfarray.blit_array(mask, 0xFFFFFF - ink)
    ground = painter._layer(back)
    ground.blit(mask, (0, 0), special_flags=pygame.BLEND_RGB_MULT)
    letters.blit(ground, (0, 0), special_flags=pygame.BLEND_RGB_ADD)

    painter.canvas.fill(bg_color)
    if show_glow:
        light = pygame.surfarray.make_surface(
            (np.clip(glow, 0, 1) * 255 + 0.5).astype(np.uint8).transpose(1, 0, 2)
        )
        painter.canvas.blit(pygame.transform.smoothscale(light, painter.grid_size), (0, 0))
    painter.canvas.blit(letters, (0, 0), special_flags=pygame.BLEND_RGB_MAX)
    return painter.canvas._arr.copy()

def _get_art_rgb(t_sec, show_glow=True):
    mode = _STATE["mode"]
    ns = _STATE["ns"]
    if mode == "art":
        out = ns["art"](float(t_sec))
        if hasattr(out, "_arr"):
            return out._arr
        if isinstance(out, Image.Image):
            return np.asarray(out.convert("RGB"), dtype=np.uint8)
        arr = np.asarray(out)
        if arr.dtype != np.uint8:
            arr = np.clip(arr * (255.0 if arr.max() <= 1.0 else 1.0), 0, 255).astype(np.uint8)
        return arr[:, :, :3]
    if mode == "render_frame":
        fps = int(ns.get("FPS", 30))
        arr = np.asarray(ns["render_frame"](int(round(t_sec * fps))))
        return arr[:, :, :3].astype(np.uint8)
    return _compose_painter_art_at(float(t_sec), show_glow=show_glow)

def _get_ui_font(size, bold=False):
    cache = _STATE["header_font_cache"] if bold else _STATE["code_font_cache"]
    key = max(8, int(size))
    if key not in cache:
        if bold and os.path.exists(_FONT_UI_BOLD):
            path = _FONT_UI_BOLD
        elif os.path.exists(_FONT_UI_REGULAR):
            path = _FONT_UI_REGULAR
        elif bold and os.path.exists(_FONT_BOLD):
            path = _FONT_BOLD
        else:
            path = _FONT_REGULAR
        cache[key] = ImageFont.truetype(path, key)
    return cache[key]

def _compose_page_layout(art_rgb, t_sec, duration, out_w, out_h, username, show_code=True):
    """
    Composes the reference video page layout using cached canvas and code-panel
    layers so text rasterization only runs when a character changes or cursor blinks.
    """
    out_w = int(out_w)
    out_h = int(out_h)
    size_key = (out_w, out_h)
    canvas = _STATE["page_canvas"]
    if canvas is None or _STATE["page_canvas_size"] != size_key:
        canvas = Image.new("RGB", size_key, (0, 0, 0))
        _STATE["page_canvas"] = canvas
        _STATE["page_canvas_size"] = size_key
        _STATE["panel_cache_key"] = None
    else:
        canvas.paste((0, 0, 0), (0, 0, out_w, out_h))

    art_region_h = int(round(out_h * (0.65 if show_code else 1.0)))
    ah, aw = art_rgb.shape[:2]
    scale = min(out_w / max(1, aw), art_region_h / max(1, ah))
    tw = max(1, int(round(aw * scale)))
    th = max(1, int(round(ah * scale)))
    art_img = Image.fromarray(art_rgb, mode="RGB").resize((tw, th), Image.Resampling.BILINEAR)
    ox = (out_w - tw) // 2
    oy = max(0, (art_region_h - th) // 2)
    canvas.paste(art_img, (ox, oy))

    if not show_code:
        label = (username or "").strip()
        if label:
            sig_key = ("sig", out_w, out_h, label)
            if _STATE["panel_cache_key"] != sig_key:
                sig_h = max(24, round(out_h * 0.08))
                sig_img = Image.new("RGB", (out_w, sig_h), (0, 0, 0))
                s_draw = ImageDraw.Draw(sig_img)
                sig_font = _get_ui_font(max(11, round(out_w * 0.022)), bold=False)
                tw_s = int(sig_font.getlength(label))
                s_draw.text(((out_w - tw_s) // 2, max(0, sig_h - round(out_h * 0.055))), label,
                            font=sig_font, fill=(225, 225, 232))
                _STATE["panel_cache_key"] = sig_key
                _STATE["panel_cache_img"] = sig_img
            sig_img = _STATE["panel_cache_img"]
            canvas.paste(sig_img, (0, out_h - sig_img.height))
        return np.asarray(canvas, dtype=np.uint8)

    header_size = max(10, round(out_w * 0.021))
    header_text = (username or _STATE["ns"].get("USERNAME", "ahm3d.dev")).strip()
    header_y = art_region_h - round(header_size * 0.2)
    panel_top_y = max(0, header_y - 8)
    panel_h = max(1, out_h - panel_top_y)

    slice_lines = _STATE["anchor_slice"]
    total_chars = _STATE["anchor_total_chars"]
    progress = max(0.0, min(1.0, t_sec / max(0.1, duration * 0.96)))
    typed_chars = int(round(progress * total_chars)) if total_chars > 0 else 0
    blink_on = (int(t_sec * 2.5) % 2) == 0

    cache_key = ("code", out_w, out_h, header_text, typed_chars, blink_on)
    if _STATE["panel_cache_key"] != cache_key:
        panel_img = Image.new("RGB", (out_w, panel_h), (0, 0, 0))
        draw = ImageDraw.Draw(panel_img)
        pad_x = max(16, round(out_w * 0.036))

        header_font = _get_ui_font(header_size, bold=False)
        hy = header_y - panel_top_y
        draw.text((pad_x, hy), header_text, font=header_font, fill=(214, 216, 222))

        divider_y = hy + round(header_size * 1.7)
        draw.line([(pad_x, divider_y), (out_w - pad_x, divider_y)], fill=(46, 46, 52), width=1)

        if slice_lines:
            start_line = _STATE["anchor_start"]
            code_size = max(9, round(out_w * 0.0175))
            code_font = _get_ui_font(code_size, bold=False)
            line_h = max(12, round(code_size * 1.48))
            code_top = divider_y + max(8, round(code_size * 0.9))
            code_bottom = panel_h - max(18, round(out_h * 0.025))
            max_visible = max(6, (code_bottom - code_top) // line_h)

            rendered_lines = []
            rem = typed_chars
            for idx, text in enumerate(slice_lines):
                if rem <= 0 and idx > 0:
                    break
                line_no = start_line + idx + 1
                if rem >= len(text) + 1:
                    rendered_lines.append((line_no, text, False))
                    rem -= len(text) + 1
                else:
                    rendered_lines.append((line_no, text[:max(0, rem)], True))
                    rem = 0
                    break

            if not rendered_lines:
                rendered_lines = [(start_line + 1, "", True)]

            visible = rendered_lines[-max_visible:]
            num_w = max(26, round(code_size * 2.9))
            code_x = pad_x + num_w + max(8, round(code_size * 0.8))
            max_chars_per_line = max(20, int((out_w - code_x - pad_x) / max(1.0, code_font.getlength("0"))))

            for row_i, (line_no, text, is_cursor_line) in enumerate(visible):
                y = code_top + row_i * line_h
                if y + line_h > panel_h:
                    break
                shown = text[:max_chars_per_line]
                draw.text((pad_x, y), f"{line_no:>3}", font=code_font, fill=(92, 94, 102))
                draw.text((code_x, y), shown, font=code_font, fill=(214, 216, 222))
                if is_cursor_line and blink_on:
                    cx = code_x + int(code_font.getlength(shown)) + 1
                    cw = max(5, round(code_size * 0.56))
                    ch = max(9, round(code_size * 1.08))
                    if cx + cw < out_w - pad_x:
                        draw.rectangle([cx, y + 1, cx + cw, y + ch], fill=(240, 240, 245))

        _STATE["panel_cache_key"] = cache_key
        _STATE["panel_cache_img"] = panel_img

    canvas.paste(_STATE["panel_cache_img"], (0, panel_top_y))
    return np.asarray(canvas, dtype=np.uint8)

def _render_frame_rgba(t_sec, duration, out_w, out_h, username, show_code=True, show_glow=True):
    art_rgb = _get_art_rgb(t_sec, show_glow=show_glow)
    composed = _compose_page_layout(
        art_rgb,
        float(t_sec),
        float(duration),
        int(out_w),
        int(out_h),
        username,
        show_code=bool(show_code),
    )
    shape4 = (composed.shape[0], composed.shape[1], 4)
    rgba = _STATE.get("rgba_buf")
    if rgba is None or rgba.shape != shape4:
        rgba = np.empty(shape4, dtype=np.uint8)
        rgba[:, :, 3] = 255
        _STATE["rgba_buf"] = rgba
    rgba[:, :, :3] = composed
    return rgba.tobytes()
`;

async function ensurePyodide() {
  if (pyodide) return pyodide;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    let isWarmCache = false;
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(PYODIDE_CACHE_NAME);
        const keys = await cache.keys();
        isWarmCache = keys.some((req) => req.url.includes('numpy') || req.url.includes('pyodide.asm.wasm'));
      } catch {
        isWarmCache = false;
      }
    }

    postProgress(
      'loading-runtime',
      isWarmCache
        ? 'جارٍ تشغيل بيئة بايثون من ذاكرة المتصفح…'
        : 'جارٍ تشغيل بيئة بايثون وتحميل المكتبات (للمرة الأولى)…',
      15
    );

    // Start fetching fonts immediately in parallel with Pyodide runtime + wheel startup
    const fontsPromise = Promise.all([
      _cachedFetch(FONT_REGULAR_PATH, { cache: 'force-cache' }).then((r) =>
        r.ok ? r.arrayBuffer().then((b) => new Uint8Array(b)) : null
      ),
      _cachedFetch(FONT_BOLD_PATH, { cache: 'force-cache' }).then((r) =>
        r.ok ? r.arrayBuffer().then((b) => new Uint8Array(b)) : null
      ),
      _cachedFetch(FONT_UI_REGULAR_PATH, { cache: 'force-cache' }).then((r) =>
        r.ok ? r.arrayBuffer().then((b) => new Uint8Array(b)) : null
      ),
      _cachedFetch(FONT_UI_BOLD_PATH, { cache: 'force-cache' }).then((r) =>
        r.ok ? r.arrayBuffer().then((b) => new Uint8Array(b)) : null
      ),
    ]);

    importScripts(`${PYODIDE_INDEX_URL}pyodide.js`);
    postProgress(
      'loading-packages',
      isWarmCache
        ? 'جارٍ تفعيل مكتبتَي numpy و pillow من الذاكرة المحلية…'
        : 'جارٍ تحميل مكتبتَي numpy و pillow (للمرة الأولى فقط)…',
      40
    );
    const [py, fontBuffers] = await Promise.all([
      self.loadPyodide({
        indexURL: PYODIDE_INDEX_URL,
        packages: ['numpy', 'pillow'],
      }),
      fontsPromise,
    ]);

    postProgress('loading-fonts', 'جارٍ تثبيت الخطوط داخل بيئة بايثون…', 68);
    try {
      py.FS.mkdir('/fonts');
    } catch {
      // directory may already exist
    }
    const [regBuf, boldBuf, uiRegBuf, uiBoldBuf] = fontBuffers;
    if (!regBuf) {
      throw new Error('تعذّر تحميل ملف الخط الأساسي');
    }
    py.FS.writeFile('/fonts/DejaVuSansMono.ttf', regBuf);
    if (boldBuf) py.FS.writeFile('/fonts/DejaVuSansMono-Bold.ttf', boldBuf);
    if (uiRegBuf) py.FS.writeFile('/fonts/JetBrainsMono-Regular.ttf', uiRegBuf);
    if (uiBoldBuf) py.FS.writeFile('/fonts/JetBrainsMono-Bold.ttf', uiBoldBuf);

    postProgress('bootstrapping', 'جارٍ تهيئة محرّك الرسوم…', 80);
    await py.runPythonAsync(PYTHON_BOOTSTRAP);
    py._renderFrameFn = py.globals.get('_render_frame_rgba');

    pyodide = py;
    return py;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

async function loadScript(code, filename, artWidth, artHeight) {
  const py = await ensurePyodide();
  const key = `${filename}:${artWidth}x${artHeight}:${code.length}:${code.slice(0, 64)}:${code.slice(-64)}`;
  if (activeScriptKey === key) {
    return { skipped: true };
  }

  postProgress('building-scene', 'جارٍ تجهيز عناصر مشهد بايثون (التشغيل الأول قد يستغرق لحظات)…', 85);
  py.globals.set('_TMP_CODE', code);
  py.globals.set('_TMP_FILE', filename || 'template.py');
  py.globals.set('_TMP_W', artWidth);
  py.globals.set('_TMP_H', artHeight);
  const infoProxy = await py.runPythonAsync('_load_template(_TMP_CODE, _TMP_FILE, _TMP_W, _TMP_H)');
  const info = infoProxy.toJs ? Object.fromEntries(infoProxy.toJs()) : { mode: 'painter', username: 'ahm3d.dev' };
  if (infoProxy && typeof infoProxy.destroy === 'function') {
    infoProxy.destroy();
  }
  activeScriptKey = key;
  postProgress('ready', 'مشهد بايثون جاهز', 100);
  return info;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  const { id, type } = msg;

  try {
    if (type === 'preload') {
      await ensurePyodide();
      self.postMessage({ type: 'preloaded', id });
      return;
    }

    if (type === 'init-script') {
      const info = await loadScript(
        msg.code,
        msg.filename || 'peony_bouquet.py',
        msg.artWidth || 420,
        msg.artHeight || 560
      );
      self.postMessage({ type: 'script-ready', id, info });
      return;
    }

    if (type === 'render-frame') {
      const py = await ensurePyodide();
      if (msg.code) {
        await loadScript(
          msg.code,
          msg.filename || 'peony_bouquet.py',
          msg.artWidth || 420,
          msg.artHeight || 560
        );
      }

      const outW = Math.max(2, Math.round(msg.width || 720));
      const outH = Math.max(2, Math.round(msg.height || 1280));
      const bytesProxy = py._renderFrameFn(
        Number(msg.t || 0),
        Number(msg.duration || 15),
        outW,
        outH,
        String(msg.username || ''),
        msg.showCode !== false,
        msg.showGlow !== false
      );
      const u8 = bytesProxy.toJs({ create_pyproxies: false });
      bytesProxy.destroy();

      // Transfer directly when standalone ArrayBuffer; otherwise copy once into transferable buffer
      const isWasmHeap = Boolean(py._module && py._module.HEAPU8 && u8.buffer === py._module.HEAPU8.buffer);
      let outBuf;
      if (!isWasmHeap && u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength) {
        outBuf = u8.buffer;
      } else {
        const copy = new Uint8Array(u8.byteLength);
        copy.set(u8);
        outBuf = copy.buffer;
      }
      self.postMessage(
        { type: 'frame', id, t: msg.t, width: outW, height: outH, rgba: outBuf },
        [outBuf]
      );
      return;
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};

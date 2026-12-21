#!/usr/bin/env python3
"""
Caught Red-Handed: The Guilty Cat
Pure-Python standard-library 2D supersampled vector renderer + PNG encoder.
Outputs a 1024x1024 PNG to $MAKEFUN_OUTPUT_DIR/entry.png (or /output/entry.png).
"""

import math
import os
import struct
import zlib


# ---------------------------------------------------------------------------
# Geometry & Curve Utilities
# ---------------------------------------------------------------------------

def quad_bezier(p0, p1, p2, steps=24):
    pts = []
    x0, y0 = p0
    x1, y1 = p1
    x2, y2 = p2
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = mt * mt * x0 + 2.0 * mt * t * x1 + t * t * x2
        y = mt * mt * y0 + 2.0 * mt * t * y1 + t * t * y2
        pts.append((x, y))
    return pts


def cubic_bezier(p0, p1, p2, p3, steps=32):
    pts = []
    x0, y0 = p0
    x1, y1 = p1
    x2, y2 = p2
    x3, y3 = p3
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        mt2 = mt * mt
        t2 = t * t
        x = mt2 * mt * x0 + 3.0 * mt2 * t * x1 + 3.0 * mt * t2 * x2 + t2 * t * x3
        y = mt2 * mt * y0 + 3.0 * mt2 * t * y1 + 3.0 * mt * t2 * y2 + t2 * t * y3
        pts.append((x, y))
    return pts


def build_path(start, segments):
    """
    Build a polyline from a start point and a list of segment tuples:
      ('L', (x, y))
      ('Q', (cx, cy), (x, y), steps?)
      ('C', (c1x, c1y), (c2x, c2y), (x, y), steps?)
    """
    pts = [start]
    cur = start
    for seg in segments:
        kind = seg[0]
        if kind == "L":
            nxt = seg[1]
            pts.append(nxt)
            cur = nxt
        elif kind == "Q":
            c1, nxt = seg[1], seg[2]
            steps = seg[3] if len(seg) > 3 else 20
            pts.extend(quad_bezier(cur, c1, nxt, steps)[1:])
            cur = nxt
        elif kind == "C":
            c1, c2, nxt = seg[1], seg[2], seg[3]
            steps = seg[4] if len(seg) > 4 else 28
            pts.extend(cubic_bezier(cur, c1, c2, nxt, steps)[1:])
            cur = nxt
    return pts


def ellipse_poly(cx, cy, rx, ry, angle_deg=0.0, steps=72):
    ang = math.radians(angle_deg)
    ca = math.cos(ang)
    sa = math.sin(ang)
    pts = []
    for i in range(steps):
        t = 2.0 * math.pi * i / steps
        ex = rx * math.cos(t)
        ey = ry * math.sin(t)
        pts.append((cx + ex * ca - ey * sa, cy + ex * sa + ey * ca))
    return pts


def arc_pts(cx, cy, rx, ry, deg0, deg1, steps=24):
    pts = []
    for i in range(steps + 1):
        t = math.radians(deg0 + (deg1 - deg0) * (i / steps))
        pts.append((cx + rx * math.cos(t), cy + ry * math.sin(t)))
    return pts


def rounded_rect_poly(x, y, w, h, r, steps=12):
    r = min(r, w * 0.5, h * 0.5)
    pts = []
    pts.extend(arc_pts(x + w - r, y + r, r, r, -90, 0, steps))
    pts.extend(arc_pts(x + w - r, y + h - r, r, r, 0, 90, steps))
    pts.extend(arc_pts(x + r, y + h - r, r, r, 90, 180, steps))
    pts.extend(arc_pts(x + r, y + r, r, r, 180, 270, steps))
    return pts


def ensure_positive_winding(pts):
    area2 = 0.0
    n = len(pts)
    for i in range(n):
        x0, y0 = pts[i]
        x1, y1 = pts[(i + 1) % n]
        area2 += x0 * y1 - x1 * y0
    if area2 < 0.0:
        return list(reversed(pts))
    return pts


def rot_pt(px, py, cx, cy, deg):
    a = math.radians(deg)
    ca, sa = math.cos(a), math.sin(a)
    dx, dy = px - cx, py - cy
    return (cx + dx * ca - dy * sa, cy + dx * sa + dy * ca)


def rot_poly(pts, cx, cy, deg):
    a = math.radians(deg)
    ca, sa = math.cos(a), math.sin(a)
    out = []
    for px, py in pts:
        dx, dy = px - cx, py - cy
        out.append((cx + dx * ca - dy * sa, cy + dx * sa + dy * ca))
    return out


def intersect_span_lists(spans_a, spans_b):
    out = []
    i = 0
    j = 0
    na = len(spans_a)
    nb = len(spans_b)
    while i < na and j < nb:
        a0, a1 = spans_a[i]
        b0, b1 = spans_b[j]
        lo = a0 if a0 > b0 else b0
        hi = a1 if a1 < b1 else b1
        if lo < hi:
            out.append((lo, hi))
        if a1 < b1:
            i += 1
        else:
            j += 1
    return out


# ---------------------------------------------------------------------------
# Supersampled Scanline Rasterizer
# ---------------------------------------------------------------------------

class Canvas:
    def __init__(self, width=1024, height=1024, ss=3, bg=(42, 83, 96)):
        self.out_w = width
        self.out_h = height
        self.ss = ss
        self.w = width * ss
        self.h = height * ss
        n = self.w * self.h
        self.r = bytearray([bg[0]]) * n
        self.g = bytearray([bg[1]]) * n
        self.b = bytearray([bg[2]]) * n
        self._lut_cache = {}

    def _get_luts(self, color, alpha):
        key = (color[0], color[1], color[2], alpha)
        cached = self._lut_cache.get(key)
        if cached is not None:
            return cached
        cr, cg, cb = color
        inv = 255 - alpha
        lr = bytes((bg * inv + cr * alpha + 127) // 255 for bg in range(256))
        lg = bytes((bg * inv + cg * alpha + 127) // 255 for bg in range(256))
        lb = bytes((bg * inv + cb * alpha + 127) // 255 for bg in range(256))
        self._lut_cache[key] = (lr, lg, lb)
        return lr, lg, lb

    def compute_spans(self, contours, evenodd=False):
        ss = self.ss
        w = self.w
        h = self.h
        buckets = {}
        min_iy = h
        max_iy = 0

        for pts in contours:
            n = len(pts)
            if n < 3:
                continue
            for i in range(n):
                x0 = pts[i][0] * ss
                y0 = pts[i][1] * ss
                x1 = pts[(i + 1) % n][0] * ss
                y1 = pts[(i + 1) % n][1] * ss
                if y0 == y1:
                    continue
                if y0 < y1:
                    yt, yb = y0, y1
                    xt = x0
                    dx_dy = (x1 - x0) / (y1 - y0)
                    wdir = 1
                else:
                    yt, yb = y1, y0
                    xt = x1
                    dx_dy = (x0 - x1) / (y0 - y1)
                    wdir = -1

                sy0 = math.ceil(yt - 0.5)
                sy1 = math.ceil(yb - 0.5)
                if sy0 < 0:
                    sy0 = 0
                if sy1 > h:
                    sy1 = h
                if sy0 >= sy1:
                    continue
                if sy0 < min_iy:
                    min_iy = sy0
                if sy1 > max_iy:
                    max_iy = sy1
                buckets.setdefault(sy0, []).append((sy1, yt, xt, dx_dy, wdir))

        if min_iy >= max_iy:
            return {}

        active = []
        spans_by_y = {}
        for iy in range(min_iy, max_iy):
            new_edges = buckets.get(iy)
            if new_edges:
                active.extend(new_edges)
            if not active:
                continue
            active = [e for e in active if e[0] > iy]
            if not active:
                continue

            sy = iy + 0.5
            if evenodd:
                xs = [e[2] + (sy - e[1]) * e[3] for e in active]
                xs.sort()
                row_spans = []
                for k in range(0, len(xs) - 1, 2):
                    ix0 = int(xs[k] + 0.5)
                    ix1 = int(xs[k + 1] + 0.5)
                    if ix0 < 0:
                        ix0 = 0
                    if ix1 > w:
                        ix1 = w
                    if ix0 < ix1:
                        if row_spans and ix0 <= row_spans[-1][1]:
                            if ix1 > row_spans[-1][1]:
                                row_spans[-1] = (row_spans[-1][0], ix1)
                        else:
                            row_spans.append((ix0, ix1))
                if row_spans:
                    spans_by_y[iy] = row_spans
            else:
                xw = [(e[2] + (sy - e[1]) * e[3], e[4]) for e in active]
                xw.sort(key=lambda t: t[0])
                row_spans = []
                wind = 0
                x_start = 0.0
                for x_val, wdir in xw:
                    prev = wind
                    wind += wdir
                    if prev == 0 and wind != 0:
                        x_start = x_val
                    elif prev != 0 and wind == 0:
                        ix0 = int(x_start + 0.5)
                        ix1 = int(x_val + 0.5)
                        if ix0 < 0:
                            ix0 = 0
                        if ix1 > w:
                            ix1 = w
                        if ix0 < ix1:
                            if row_spans and ix0 <= row_spans[-1][1]:
                                if ix1 > row_spans[-1][1]:
                                    row_spans[-1] = (row_spans[-1][0], ix1)
                            else:
                                row_spans.append((ix0, ix1))
                if row_spans:
                    spans_by_y[iy] = row_spans

        return spans_by_y

    def fill_spans(self, spans_by_y, color, alpha=255, clip=None):
        if alpha <= 0 or not spans_by_y:
            return
        w = self.w
        r_buf = self.r
        g_buf = self.g
        b_buf = self.b

        if alpha >= 255:
            row_r = bytes([color[0]]) * w
            row_g = bytes([color[1]]) * w
            row_b = bytes([color[2]]) * w
            for iy, spans in spans_by_y.items():
                if clip is not None:
                    cspans = clip.get(iy)
                    if not cspans:
                        continue
                    spans = intersect_span_lists(spans, cspans)
                    if not spans:
                        continue
                base = iy * w
                for ix0, ix1 in spans:
                    n = ix1 - ix0
                    s0 = base + ix0
                    s1 = base + ix1
                    r_buf[s0:s1] = row_r[:n]
                    g_buf[s0:s1] = row_g[:n]
                    b_buf[s0:s1] = row_b[:n]
        else:
            lr, lg, lb = self._get_luts(color, alpha)
            for iy, spans in spans_by_y.items():
                if clip is not None:
                    cspans = clip.get(iy)
                    if not cspans:
                        continue
                    spans = intersect_span_lists(spans, cspans)
                    if not spans:
                        continue
                base = iy * w
                for ix0, ix1 in spans:
                    s0 = base + ix0
                    s1 = base + ix1
                    r_buf[s0:s1] = r_buf[s0:s1].translate(lr)
                    g_buf[s0:s1] = g_buf[s0:s1].translate(lg)
                    b_buf[s0:s1] = b_buf[s0:s1].translate(lb)

    def make_mask(self, contours, evenodd=False):
        if contours and isinstance(contours[0][0], (int, float)):
            contours = [contours]
        return self.compute_spans(contours, evenodd=evenodd)

    def fill_poly(self, pts, color, alpha=255, clip=None, evenodd=False):
        spans = self.compute_spans([pts], evenodd=evenodd)
        self.fill_spans(spans, color, alpha=alpha, clip=clip)

    def fill_multi_poly(self, contours, color, alpha=255, clip=None, evenodd=False):
        if not evenodd:
            contours = [ensure_positive_winding(c) for c in contours]
        spans = self.compute_spans(contours, evenodd=evenodd)
        self.fill_spans(spans, color, alpha=alpha, clip=clip)

    def fill_circle(self, cx, cy, r, color, alpha=255, clip=None, steps=48):
        self.fill_poly(ellipse_poly(cx, cy, r, r, 0.0, steps), color, alpha=alpha, clip=clip)

    def fill_ellipse(self, cx, cy, rx, ry, color, angle_deg=0.0, alpha=255, clip=None, steps=64):
        self.fill_poly(ellipse_poly(cx, cy, rx, ry, angle_deg, steps), color, alpha=alpha, clip=clip)

    def fill_rect_vgrad(self, x0, y0, x1, y1, c_top, c_bot, bands=64):
        for i in range(bands):
            t0 = i / bands
            t1 = (i + 1) / bands
            tm = 0.5 * (t0 + t1)
            c = (
                int(c_top[0] + (c_bot[0] - c_top[0]) * tm + 0.5),
                int(c_top[1] + (c_bot[1] - c_top[1]) * tm + 0.5),
                int(c_top[2] + (c_bot[2] - c_top[2]) * tm + 0.5),
            )
            by0 = y0 + (y1 - y0) * t0
            by1 = y0 + (y1 - y0) * t1
            self.fill_poly([(x0, by0), (x1, by0), (x1, by1), (x0, by1)], c)

    def stroke_contours_from_polyline(self, pts, width=5.0, closed=False, radii=None, cap_steps=16):
        n = len(pts)
        if n == 0:
            return []
        if radii is None:
            hw = width * 0.5
            rs = [hw] * n
        else:
            rs = list(radii)

        contours = []
        for i, (px, py) in enumerate(pts):
            ri = rs[i]
            if ri > 0.15:
                contours.append(ellipse_poly(px, py, ri, ri, 0.0, cap_steps))

        seg_count = n if closed else n - 1
        for i in range(seg_count):
            j = (i + 1) % n
            x0, y0 = pts[i]
            x1, y1 = pts[j]
            r0 = rs[i]
            r1 = rs[j]
            dx = x1 - x0
            dy = y1 - y0
            dist = math.hypot(dx, dy)
            if dist < 1e-5:
                continue
            nx = -dy / dist
            ny = dx / dist
            bx, by = x0 - nx * r0, y0 - ny * r0
            cx, cy = x1 - nx * r1, y1 - ny * r1
            dxp, dyp = x1 + nx * r1, y1 + ny * r1
            ax, ay = x0 + nx * r0, y0 + ny * r0
            contours.append([(bx, by), (cx, cy), (dxp, dyp), (ax, ay)])
        return contours

    def stroke_path(self, pts, color, width=5.0, closed=False, radii=None, alpha=255, clip=None):
        contours = self.stroke_contours_from_polyline(pts, width=width, closed=closed, radii=radii)
        if contours:
            spans = self.compute_spans(contours, evenodd=False)
            self.fill_spans(spans, color, alpha=alpha, clip=clip)

    def to_png_bytes(self):
        out_w = self.out_w
        out_h = self.out_h
        ss = self.ss
        w = self.w
        r_buf = self.r
        g_buf = self.g
        b_buf = self.b

        raw = bytearray()
        row_buf = bytearray(1 + out_w * 3)

        if ss == 3:
            div9 = bytes((v + 4) // 9 for v in range(255 * 9 + 1))
            for oy in range(out_h):
                b0 = (oy * 3) * w
                b1 = b0 + w
                b2 = b1 + w
                e0 = b0 + w
                e1 = b1 + w
                e2 = b2 + w

                row_buf[1::3] = bytes(
                    div9[a + b + c + d + e + f + g + h + k]
                    for a, b, c, d, e, f, g, h, k in zip(
                        r_buf[b0:e0:3], r_buf[b0 + 1:e0:3], r_buf[b0 + 2:e0:3],
                        r_buf[b1:e1:3], r_buf[b1 + 1:e1:3], r_buf[b1 + 2:e1:3],
                        r_buf[b2:e2:3], r_buf[b2 + 1:e2:3], r_buf[b2 + 2:e2:3],
                    )
                )
                row_buf[2::3] = bytes(
                    div9[a + b + c + d + e + f + g + h + k]
                    for a, b, c, d, e, f, g, h, k in zip(
                        g_buf[b0:e0:3], g_buf[b0 + 1:e0:3], g_buf[b0 + 2:e0:3],
                        g_buf[b1:e1:3], g_buf[b1 + 1:e1:3], g_buf[b1 + 2:e1:3],
                        g_buf[b2:e2:3], g_buf[b2 + 1:e2:3], g_buf[b2 + 2:e2:3],
                    )
                )
                row_buf[3::3] = bytes(
                    div9[a + b + c + d + e + f + g + h + k]
                    for a, b, c, d, e, f, g, h, k in zip(
                        b_buf[b0:e0:3], b_buf[b0 + 1:e0:3], b_buf[b0 + 2:e0:3],
                        b_buf[b1:e1:3], b_buf[b1 + 1:e1:3], b_buf[b1 + 2:e1:3],
                        b_buf[b2:e2:3], b_buf[b2 + 1:e2:3], b_buf[b2 + 2:e2:3],
                    )
                )
                raw.extend(row_buf)
        elif ss == 2:
            for oy in range(out_h):
                b0 = (oy * 2) * w
                b1 = b0 + w
                e0 = b0 + w
                e1 = b1 + w
                row_buf[1::3] = bytes(
                    (a + b + c + d + 2) >> 2
                    for a, b, c, d in zip(
                        r_buf[b0:e0:2], r_buf[b0 + 1:e0:2],
                        r_buf[b1:e1:2], r_buf[b1 + 1:e1:2],
                    )
                )
                row_buf[2::3] = bytes(
                    (a + b + c + d + 2) >> 2
                    for a, b, c, d in zip(
                        g_buf[b0:e0:2], g_buf[b0 + 1:e0:2],
                        g_buf[b1:e1:2], g_buf[b1 + 1:e1:2],
                    )
                )
                row_buf[3::3] = bytes(
                    (a + b + c + d + 2) >> 2
                    for a, b, c, d in zip(
                        b_buf[b0:e0:2], b_buf[b0 + 1:e0:2],
                        b_buf[b1:e1:2], b_buf[b1 + 1:e1:2],
                    )
                )
                raw.extend(row_buf)

        def png_chunk(tag, data):
            crc = zlib.crc32(tag + data) & 0xFFFFFFFF
            return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

        ihdr = struct.pack(">IIBBBBB", out_w, out_h, 8, 2, 0, 0, 0)
        idat = zlib.compress(bytes(raw), 9)
        return (
            b"\x89PNG\r\n\x1a\n"
            + png_chunk(b"IHDR", ihdr)
            + png_chunk(b"IDAT", idat)
            + png_chunk(b"IEND", b"")
        )


# ---------------------------------------------------------------------------
# Clean Vector Hand-Lettering for Short Comic Caption
# ---------------------------------------------------------------------------

def draw_glyph(cv, ch, x, y, s, color, sw):
    xh = s * 0.66
    top = y - s
    xtop = y - xh

    if ch == " ":
        return s * 0.42
    if ch == ".":
        cv.fill_circle(x + s * 0.12, y - sw * 0.35, sw * 0.68, color)
        return s * 0.28
    if ch == "i":
        cv.stroke_path([(x + s * 0.14, xtop + sw * 0.2), (x + s * 0.14, y)], color, width=sw)
        cv.fill_circle(x + s * 0.14, top + s * 0.10, sw * 0.68, color)
        return s * 0.32
    if ch == "l":
        cv.stroke_path([(x + s * 0.14, top), (x + s * 0.14, y)], color, width=sw)
        return s * 0.32
    if ch == "t":
        cx = x + s * 0.22
        pts = build_path((cx, top + s * 0.12), [
            ("L", (cx, y - s * 0.14)),
            ("Q", (cx, y), (cx + s * 0.16, y), 10),
        ])
        cv.stroke_path(pts, color, width=sw)
        cv.stroke_path([(x + s * 0.05, xtop), (x + s * 0.39, xtop)], color, width=sw * 0.92)
        return s * 0.46
    if ch == "f":
        cx = x + s * 0.24
        pts = build_path((cx + s * 0.18, top + s * 0.07), [
            ("Q", (cx, top - s * 0.02), (cx, top + s * 0.24), 12),
            ("L", (cx, y)),
        ])
        cv.stroke_path(pts, color, width=sw)
        cv.stroke_path([(x + s * 0.07, xtop), (x + s * 0.40, xtop)], color, width=sw * 0.92)
        return s * 0.46
    if ch == "e":
        w = s * 0.52
        ym = y - xh * 0.52
        pts = build_path((x + s * 0.06, ym), [
            ("L", (x + w - s * 0.04, ym)),
            ("C", (x + w, xtop - s * 0.04), (x + s * 0.05, xtop - s * 0.04), (x + s * 0.05, ym), 18),
            ("C", (x + s * 0.05, y + s * 0.03), (x + w * 0.85, y + s * 0.03), (x + w - s * 0.06, y - s * 0.10), 16),
        ])
        cv.stroke_path(pts, color, width=sw)
        return w + s * 0.10
    if ch == "b":
        w = s * 0.52
        cv.stroke_path([(x + s * 0.08, top), (x + s * 0.08, y)], color, width=sw)
        loop = ellipse_poly(x + s * 0.28, y - xh * 0.5, s * 0.21, xh * 0.5, 0.0, 32)
        cv.stroke_path(loop, color, width=sw, closed=True)
        return w + s * 0.10
    if ch == "y":
        w = s * 0.50
        cv.stroke_path([(x + s * 0.06, xtop), (x + w * 0.50, y)], color, width=sw)
        pts = build_path((x + w - s * 0.04, xtop), [
            ("L", (x + w * 0.48, y + s * 0.02)),
            ("Q", (x + s * 0.18, y + s * 0.30), (x + s * 0.06, y + s * 0.24), 12),
        ])
        cv.stroke_path(pts, color, width=sw)
        return w + s * 0.09
    if ch == "s":
        w = s * 0.46
        pts = build_path((x + w - s * 0.06, xtop + xh * 0.18), [
            ("C", (x + w * 0.85, xtop - s * 0.04), (x + s * 0.05, xtop - s * 0.03), (x + s * 0.08, xtop + xh * 0.27), 16),
            ("C", (x + s * 0.10, y - xh * 0.46), (x + w - s * 0.03, y - xh * 0.46), (x + w - s * 0.04, y - xh * 0.23), 16),
            ("C", (x + w - s * 0.05, y + s * 0.04), (x + s * 0.10, y + s * 0.04), (x + s * 0.05, y - xh * 0.18), 16),
        ])
        cv.stroke_path(pts, color, width=sw)
        return w + s * 0.10
    return s * 0.45


def measure_text(text, s):
    adv = {
        " ": 0.42, ".": 0.28, "i": 0.32, "l": 0.32,
        "t": 0.46, "f": 0.46, "e": 0.62, "b": 0.62, "y": 0.59, "s": 0.56,
    }
    return sum(adv.get(c, 0.45) * s for c in text)


def draw_text(cv, text, cx, cy, s, color, sw):
    tw = measure_text(text, s)
    x = cx - tw * 0.5
    y = cy + s * 0.32
    for ch in text:
        x += draw_glyph(cv, ch, x, y, s, color, sw)


# ---------------------------------------------------------------------------
# Scene Drawing Helpers
# ---------------------------------------------------------------------------

INK = (36, 22, 16)


def draw_paw_print(cv, cx, cy, angle_deg, scale, color, alpha=215, clip=None):
    """
    Draw a cute wet coffee cat-paw print flattened in tabletop perspective.
    """
    ang = math.radians(angle_deg)
    ca, sa = math.cos(ang), math.sin(ang)

    def tf(lx, ly):
        rx = (lx * ca - ly * sa) * scale
        ry = (lx * sa + ly * ca) * scale * 0.64
        return (cx + rx, cy + ry)

    pad = build_path(tf(-12.5, 4.5), [
        ("C", tf(-14.5, -5.5), tf(-5.0, -10.5), tf(0.0, -8.5), 12),
        ("C", tf(5.0, -10.5), tf(14.5, -5.5), tf(12.5, 4.5), 12),
        ("C", tf(10.5, 11.5), tf(4.0, 9.0), tf(0.0, 7.2), 10),
        ("C", tf(-4.0, 9.0), tf(-10.5, 11.5), tf(-12.5, 4.5), 10),
    ])
    cv.fill_poly(pad, color, alpha=alpha, clip=clip)

    toes = [(-13.5, -12.5), (-4.6, -18.0), (4.6, -18.0), (13.5, -12.5)]
    for tx, ty in toes:
        px, py = tf(tx, ty)
        cv.fill_ellipse(px, py, 5.2 * scale, 3.8 * scale, color, angle_deg=angle_deg * 0.35, alpha=alpha, clip=clip)


def draw_hanging_plant(cv):
    """
    Soft, low-contrast muted-teal hanging kitchen plant in upper-right corner:
    adds cozy kitchen warmth AND gives the cat's guilty side-eye a hilarious
    random ceiling object to desperately pretend to inspect!
    """
    POT = (32, 66, 78)
    POT_HI = (46, 88, 102)
    LEAF_DARK = (27, 59, 69)
    LEAF_MID = (36, 77, 86)

    # Hanging cords
    cv.stroke_path([(934, 0), (904, 68)], POT, width=2.6, alpha=170)
    cv.stroke_path([(934, 0), (964, 68)], POT, width=2.6, alpha=170)

    # Trailing muted pothos vines & heart-leaves
    leaves = [
        (878, 86, 20, 11, -35, LEAF_DARK),
        (854, 124, 18, 10, -52, LEAF_MID),
        (842, 162, 15, 8.5, -68, LEAF_DARK),
        (986, 94, 19, 10.5, 38, LEAF_MID),
        (1002, 136, 17, 9.5, 58, LEAF_DARK),
        (954, 146, 18, 10, 74, LEAF_MID),
        (912, 142, 17, 9.5, -75, LEAF_DARK),
        (904, 52, 22, 11, -22, LEAF_MID),
        (962, 50, 22, 11, 24, LEAF_DARK),
        (934, 44, 20, 11, 4, LEAF_MID),
    ]
    cv.stroke_path(quad_bezier((898, 76), (860, 112), (840, 166), 16), POT, width=2.6, alpha=165)
    cv.stroke_path(quad_bezier((970, 76), (998, 108), (1004, 148), 16), POT, width=2.6, alpha=165)
    cv.stroke_path(quad_bezier((946, 110), (958, 132), (954, 156), 12), POT, width=2.4, alpha=155)
    for lx, ly, rx, ry, ang, col in leaves:
        cv.fill_ellipse(lx, ly, rx, ry, col, angle_deg=ang, alpha=185)

    # Rounded hanging planter bowl
    pot_pts = build_path((894, 64), [
        ("L", (974, 64)),
        ("C", (976, 104), (958, 124), (934, 124), 18),
        ("C", (910, 124), (892, 104), (894, 64), 18),
    ])
    cv.fill_poly(pot_pts, POT, alpha=215)
    cv.fill_poly(rounded_rect_poly(889, 58, 90, 12, 5, 8), POT_HI, alpha=215)


def draw_scene(cv):
    # -----------------------------------------------------------------------
    # 1. Warm Kitchen Background & Tabletop
    # -----------------------------------------------------------------------
    cv.fill_rect_vgrad(0, 0, 1024, 595, (36, 74, 87), (64, 118, 132), bands=64)

    # Soft morning window sunbeam falling across upper-left wall
    cv.fill_poly([(0, 0), (315, 0), (500, 595), (85, 595)], (255, 238, 196), alpha=25)
    cv.fill_poly([(35, 0), (235, 0), (410, 595), (145, 595)], (255, 245, 215), alpha=18)

    # Subtle hanging kitchen plant silhouette in upper-right corner
    draw_hanging_plant(cv)

    # Subtle kitchen subway-tile backsplash below y=455
    cv.fill_poly([(0, 455), (1024, 455), (1024, 595), (0, 595)], (46, 90, 104), alpha=90)
    cv.stroke_path([(0, 455), (1024, 455)], (30, 60, 72), width=3.5, alpha=135)
    cv.stroke_path([(0, 459), (1024, 459)], (132, 186, 200), width=2.0, alpha=65)
    for gy in (502, 548):
        cv.stroke_path([(0, gy), (1024, gy)], (30, 62, 73), width=2.0, alpha=70)
    for row_idx, gy0 in enumerate((455, 502, 548)):
        gy1 = gy0 + 47
        offset = 48 if (row_idx % 2 == 1) else 0
        for gx in range(offset, 1025, 96):
            cv.stroke_path([(gx, gy0), (gx, min(595, gy1))], (30, 62, 73), width=2.0, alpha=65)

    # Wooden counter trim / backsplash molding
    cv.fill_poly([(0, 586), (1024, 586), (1024, 604), (0, 604)], (196, 148, 98))
    cv.stroke_path([(0, 586), (1024, 586)], INK, width=4.2)
    cv.stroke_path([(0, 604), (1024, 604)], (152, 108, 66), width=3.0)

    # Light honey-oak tabletop (high contrast against dark espresso coffee & paw prints!)
    table_poly = [(0, 604), (1024, 604), (1024, 966), (0, 966)]
    table_mask = cv.make_mask(table_poly)
    cv.fill_rect_vgrad(0, 604, 1024, 966, (244, 217, 178), (226, 189, 140), bands=48)

    # Subtle wood plank seams & soft grain lines on tabletop
    for py in (676, 762, 862):
        cv.stroke_path([(0, py), (1024, py)], (198, 156, 106), width=2.4, alpha=105, clip=table_mask)
        cv.stroke_path([(0, py + 2.5), (1024, py + 2.5)], (250, 229, 198), width=1.8, alpha=95, clip=table_mask)

    grains = [
        [(55, 640), (205, 634), (355, 643)],
        [(600, 646), (770, 639), (930, 648)],
        [(75, 720), (245, 712), (415, 722)],
        [(710, 916), (850, 908), (985, 918)],
        [(35, 918), (140, 926), (225, 918)],
    ]
    for g in grains:
        cv.stroke_path(quad_bezier(g[0], g[1], g[2], 20), (194, 150, 98), width=3.0, alpha=60, clip=table_mask)

    # Front edge bevel & apron of tabletop
    cv.fill_poly([(0, 966), (1024, 966), (1024, 976), (0, 976)], (250, 228, 195))
    cv.fill_rect_vgrad(0, 976, 1024, 1024, (190, 138, 86), (156, 108, 62), bands=16)
    cv.stroke_path([(0, 966), (1024, 966)], INK, width=4.5)

    # -----------------------------------------------------------------------
    # 2. Ground Shadows, Ghost Mug Ring Stain & Trail of 3 Coffee Paw Prints
    # -----------------------------------------------------------------------
    # Soft contact shadow under seated cat
    cv.fill_ellipse(696, 836, 178, 42, (138, 94, 52), alpha=95, clip=table_mask)
    cv.fill_ellipse(704, 842, 135, 28, (110, 70, 36), alpha=85, clip=table_mask)

    # Ghost wet coffee-ring stain right where the mug stood a second ago (directly under cat's dripping paw!)
    ring_outer = ellipse_poly(410, 712, 46, 18.0, 0.0, 56)
    ring_inner = list(reversed(ellipse_poly(410, 712, 37.5, 13.5, 0.0, 56)))
    cv.fill_poly(ring_outer, (150, 96, 54), alpha=28, clip=table_mask)
    cv.fill_multi_poly([ring_outer, ring_inner], (94, 49, 24), alpha=110, evenodd=True, clip=table_mask)
    cv.fill_ellipse(438, 723, 7.5, 3.4, (94, 49, 24), alpha=120, clip=table_mask)

    # Unmistakable trail of 3 dark coffee paw prints leading from the puddle straight to the cat!
    draw_paw_print(cv, 464, 882, angle_deg=72, scale=1.10, color=(50, 23, 12), alpha=225, clip=table_mask)
    draw_paw_print(cv, 522, 850, angle_deg=60, scale=1.06, color=(54, 25, 13), alpha=200, clip=table_mask)
    draw_paw_print(cv, 578, 872, angle_deg=48, scale=1.02, color=(58, 28, 15), alpha=175, clip=table_mask)

    # -----------------------------------------------------------------------
    # 3. Freshly Spilled Coffee Puddle & Drips (Foreground Left)
    # -----------------------------------------------------------------------
    puddle_pts = build_path((262, 740), [
        ("C", (308, 733), (354, 748), (390, 768), 22),
        ("C", (432, 790), (452, 814), (444, 845), 22),
        ("C", (436, 872), (398, 882), (406, 908), 20),
        ("C", (414, 934), (384, 956), (336, 958), 22),
        ("C", (312, 959), (308, 968), (300, 968), 16),
        ("L", (276, 968)),
        ("C", (266, 968), (254, 952), (214, 946), 18),
        ("C", (158, 938), (134, 906), (158, 874), 22),
        ("C", (180, 845), (154, 822), (176, 796), 20),
        ("C", (196, 772), (232, 748), (262, 740), 20),
    ])
    puddle_mask = cv.make_mask(puddle_pts)

    puddle_shadow = [(x + 2, y + 5) for (x, y) in puddle_pts]
    cv.fill_poly(puddle_shadow, (110, 68, 34), alpha=105, clip=table_mask)

    cv.fill_poly(puddle_pts, (35, 16, 9))
    inner_coffee = [(280 + (x - 280) * 0.80, 855 + (y - 855) * 0.80) for (x, y) in puddle_pts]
    cv.fill_poly(inner_coffee, (58, 28, 15), alpha=185, clip=puddle_mask)
    inner_coffee2 = [(285 + (x - 285) * 0.48, 848 + (y - 848) * 0.48) for (x, y) in puddle_pts]
    cv.fill_poly(inner_coffee2, (76, 39, 21), alpha=130, clip=puddle_mask)

    cv.stroke_path(puddle_pts, INK, width=4.2, closed=True)

    # Glossy liquid specular highlights on puddle
    hl1 = cubic_bezier((192, 892), (196, 922), (236, 930), (266, 932), 20)
    cv.stroke_path(hl1, (255, 244, 228), radii=[2.0 + 3.2 * math.sin(math.pi * i / 20) for i in range(21)], alpha=205, clip=puddle_mask)
    hl2 = cubic_bezier((346, 790), (394, 805), (420, 822), (416, 844), 20)
    cv.stroke_path(hl2, (255, 244, 228), radii=[1.8 + 3.0 * math.sin(math.pi * i / 20) for i in range(21)], alpha=190, clip=puddle_mask)
    cv.fill_ellipse(364, 928, 17, 5.8, (255, 244, 228), angle_deg=-10, alpha=185, clip=puddle_mask)
    cv.fill_circle(336, 932, 4.4, (255, 244, 228), alpha=190, clip=puddle_mask)

    # Fresh coffee drip trickling right over the front edge of the table!
    drip_pts = build_path((274, 963), [
        ("C", (278, 982), (275, 1004), (287, 1014), 16),
        ("C", (299, 1014), (297, 982), (303, 963), 16),
    ])
    cv.fill_poly(drip_pts, (35, 16, 9))
    cv.stroke_path(drip_pts, INK, width=3.6)
    cv.fill_ellipse(285, 997, 3.2, 8.5, (255, 244, 228), alpha=200)

    # Dynamic coffee splash droplets around puddle (clear of paw prints!)
    splashes = [
        (124, 842, 13, 6.5, -18),
        (140, 804, 7.5, 4.2, 15),
        (112, 882, 6.0, 3.8, -8),
        (430, 772, 8.5, 4.4, 22),
        (462, 808, 6.5, 3.6, 12),
        (424, 944, 7.5, 4.0, -14),
    ]
    for sx, sy, srx, sry, sang in splashes:
        cv.fill_ellipse(sx, sy, srx, sry, (38, 18, 10), angle_deg=sang)
        cv.stroke_path(ellipse_poly(sx, sy, srx, sry, sang, 28), INK, width=2.8, closed=True)
        cv.fill_ellipse(sx - srx * 0.25, sy - sry * 0.22, max(1.8, srx * 0.26), max(1.3, sry * 0.24), (255, 244, 228), alpha=185)

    # -----------------------------------------------------------------------
    # 4. Knocked-Over Ceramic Mug (Tipped on its Side, Foreground Left)
    # -----------------------------------------------------------------------
    cv.fill_ellipse(198, 748, 118, 34, (112, 70, 34), angle_deg=16, alpha=125, clip=table_mask)

    # Mug C-handle extended deep into mug body so both ends join cleanly!
    handle_outer = build_path((152, 664), [
        ("C", (140, 580), (240, 570), (246, 662), 30),
        ("L", (219, 668)),
        ("C", (218, 602), (168, 606), (178, 668), 26),
    ])
    cv.fill_poly(handle_outer, (248, 243, 235))
    handle_mask = cv.make_mask(handle_outer)
    cv.stroke_path(cubic_bezier((162, 656), (158, 598), (226, 592), (232, 656), 22), (212, 204, 194), width=7.0, alpha=160, clip=handle_mask)
    cv.stroke_path(cubic_bezier((162, 628), (171, 590), (220, 586), (234, 620), 20), (255, 255, 255), width=4.5, alpha=215, clip=handle_mask)
    cv.stroke_path(handle_outer, INK, width=5.0, closed=True)

    # Mug cylindrical body tilted at 16.5 deg
    ang = math.radians(16.5)
    ux, uy = math.cos(ang), math.sin(ang)
    nx, ny = -math.sin(ang), math.cos(ang)

    bx, by = 122.0, 686.0
    mx, my = 276.0, 731.5
    r_mug = 63.0

    top_left = (bx - nx * r_mug, by - ny * r_mug)
    bot_left = (bx + nx * r_mug, by + ny * r_mug)
    top_right = (mx - nx * r_mug, my - ny * r_mug)
    bot_right = (mx + nx * r_mug, my + ny * r_mug)

    mug_body = build_path(top_left, [
        ("L", top_right),
        ("C", (top_right[0] + ux * 36, top_right[1] + uy * 36),
              (bot_right[0] + ux * 36, bot_right[1] + uy * 36),
              bot_right, 24),
        ("L", bot_left),
        ("C", (bot_left[0] - ux * 34, bot_left[1] - uy * 34),
              (top_left[0] - ux * 34, top_left[1] - uy * 34),
              top_left, 24),
    ])
    mug_mask = cv.make_mask(mug_body)
    cv.fill_poly(mug_body, (250, 246, 239))

    # Bold retro crimson-red wraparound stripes
    for s_t0, s_t1 in ((0.28, 0.46), (0.54, 0.64)):
        p_a0 = (bx + (mx - bx) * s_t0 - nx * 70, by + (my - by) * s_t0 - ny * 70)
        p_b0 = (bx + (mx - bx) * s_t0 + nx * 70, by + (my - by) * s_t0 + ny * 70)
        p_b1 = (bx + (mx - bx) * s_t1 + nx * 70, by + (my - by) * s_t1 + ny * 70)
        p_a1 = (bx + (mx - bx) * s_t1 - nx * 70, by + (my - by) * s_t1 - ny * 70)
        stripe = build_path(p_a0, [
            ("L", p_a1),
            ("C", (p_a1[0] - ux * 28, p_a1[1] - uy * 28),
                  (p_b1[0] - ux * 28, p_b1[1] - uy * 28),
                  p_b1, 20),
            ("L", p_b0),
            ("C", (p_b0[0] - ux * 28, p_b0[1] - uy * 28),
                  (p_a0[0] - ux * 28, p_a0[1] - uy * 28),
                  p_a0, 20),
        ])
        cv.fill_poly(stripe, (218, 56, 48), clip=mug_mask)

    # Cylindrical underside shading & top glossy ceramic highlight
    shade_poly = [
        (bx + nx * 18 - ux * 40, by + ny * 18 - uy * 40),
        (mx + nx * 18 + ux * 40, my + ny * 18 + uy * 40),
        (mx + nx * 75 + ux * 40, my + ny * 75 + uy * 40),
        (bx + nx * 75 - ux * 40, by + ny * 75 - uy * 40),
    ]
    cv.fill_poly(shade_poly, (165, 155, 148), alpha=85, clip=mug_mask)

    shade_deep = [
        (bx + nx * 40 - ux * 40, by + ny * 40 - uy * 40),
        (mx + nx * 40 + ux * 40, my + ny * 40 + uy * 40),
        (mx + nx * 75 + ux * 40, my + ny * 75 + uy * 40),
        (bx + nx * 75 - ux * 40, by + ny * 75 - uy * 40),
    ]
    cv.fill_poly(shade_deep, (120, 108, 104), alpha=75, clip=mug_mask)

    hi_line = [
        (bx - nx * 38 + ux * 8, by - ny * 38 + uy * 8),
        (mx - nx * 38 - ux * 22, my - ny * 38 - uy * 22),
    ]
    cv.stroke_path(hi_line, (255, 255, 255), width=13.0, alpha=190, clip=mug_mask)
    cv.stroke_path(mug_body, INK, width=5.2, closed=True)

    # Mug open elliptical mouth
    mouth_outer = ellipse_poly(mx, my, 32, r_mug, 16.5, 64)
    cv.fill_poly(mouth_outer, (245, 240, 232))
    cv.stroke_path(mouth_outer, INK, width=5.0, closed=True)

    mouth_inner = ellipse_poly(mx - ux * 2.5, my - uy * 2.5, 23.5, r_mug - 9.5, 16.5, 64)
    mouth_inner_mask = cv.make_mask(mouth_inner)
    cv.fill_poly(mouth_inner, (196, 184, 174))
    cv.fill_ellipse(mx - ux * 12, my - uy * 6, 24, 48, (112, 88, 76), angle_deg=16.5, alpha=190, clip=mouth_inner_mask)
    cv.fill_ellipse(mx - ux * 6 + nx * 18, my - uy * 2 + ny * 18, 25, 34, (48, 23, 13), angle_deg=16.5, clip=mouth_inner_mask)
    cv.stroke_path(mouth_inner, INK, width=3.8, closed=True)

    # Lush seamless stream of coffee spilling over the lower lip of the mug into puddle
    pour_pts = build_path((mx - 18, my + 12), [
        ("C", (mx + 8, my + 8), (mx + 30, my + 24), (mx + 50, my + 38), 16),
        ("C", (mx + 32, my + 62), (mx - 4, my + 66), (mx - 25, my + 52), 16),
        ("C", (mx - 30, my + 38), (mx - 27, my + 22), (mx - 18, my + 12), 14),
    ])
    cv.fill_poly(pour_pts, (35, 16, 9))
    cv.stroke_path([(mx - 19, my + 16), (mx - 27, my + 38), (mx - 23, my + 54)], INK, width=3.8)
    cv.stroke_path([(mx + 14, my + 17), (mx + 34, my + 27), (mx + 48, my + 38)], INK, width=3.4)
    cv.stroke_path(quad_bezier((mx - 6, my + 22), (mx + 16, my + 33), (mx + 30, my + 52), 14), (255, 244, 228), width=3.8, alpha=195)

    # Faint warm steam curls rising above the fresh hot spill
    steam_wisps = [
        cubic_bezier((290, 704), (266, 656), (316, 616), (288, 560), 28),
        cubic_bezier((342, 742), (320, 692), (366, 652), (342, 598), 28),
        cubic_bezier((230, 770), (208, 725), (248, 690), (226, 642), 24),
    ]
    for wisp in steam_wisps:
        nw = len(wisp)
        radii = [0.8 + 4.8 * math.sin(math.pi * i / (nw - 1)) for i in range(nw)]
        cv.stroke_path(wisp, (255, 250, 242), radii=radii, alpha=108)

    # -----------------------------------------------------------------------
    # 5. THE GUILTY CAT (Big Ginger Tabby Leaning Dramatically Away!)
    # -----------------------------------------------------------------------
    CAT_ORANGE = (245, 140, 42)
    CAT_SHADE = (210, 98, 20)
    CAT_HIGHLIGHT = (255, 180, 88)
    CAT_STRIPE = (172, 64, 14)
    CAT_CREAM = (255, 245, 228)
    CAT_CREAM_SHADE = (232, 214, 186)
    CAT_PINK = (244, 126, 138)

    # --- 5A. Hand-Crafted Puffed Bottlebrush Tail (Below Right Whiskers & Inside Margin!) ---
    tail_pts = build_path((780, 772), [
        # Outer (right) bristling curved fur tufts sweeping out & up
        ("Q", (822, 786), (854, 778), 10),
        ("Q", (844, 766), (836, 758), 8),
        ("Q", (886, 762), (918, 744), 10),
        ("Q", (906, 732), (894, 722), 8),
        ("Q", (946, 718), (970, 692), 10),
        ("Q", (956, 680), (942, 672), 8),
        ("Q", (980, 660), (992, 630), 10),
        ("Q", (974, 620), (958, 614), 8),
        ("Q", (988, 598), (988, 568), 10),
        ("Q", (970, 562), (954, 558), 8),
        # Plump rounded fluffy crown tufts at top of tail (y >= 506, clear of whiskers!)
        ("Q", (974, 538), (960, 518), 10),
        ("Q", (948, 524), (936, 532), 8),
        ("Q", (936, 510), (916, 504), 10),
        ("Q", (908, 514), (900, 526), 8),
        ("Q", (888, 512), (870, 520), 10),
        ("Q", (870, 532), (874, 544), 8),
        # Inner (left) bristling curved fur tufts sweeping back down
        ("Q", (846, 542), (836, 562), 10),
        ("Q", (844, 572), (852, 582), 8),
        ("Q", (824, 588), (818, 612), 10),
        ("Q", (828, 622), (836, 632), 8),
        ("Q", (810, 644), (804, 668), 10),
        ("Q", (814, 676), (822, 686), 8),
        ("Q", (796, 698), (790, 724), 10),
        ("L", (772, 738)),
    ])
    tail_mask = cv.make_mask(tail_pts)
    cv.fill_poly(tail_pts, CAT_ORANGE)

    # Organic scalloped cream tail-tip patch
    tip_patch = build_path((834, 562), [
        ("Q", (864, 574), (886, 558), 10),
        ("Q", (908, 576), (932, 560), 10),
        ("Q", (956, 578), (992, 566), 10),
        ("L", (996, 495)),
        ("L", (830, 495)),
    ])
    cv.fill_poly(tip_patch, CAT_CREAM, clip=tail_mask)

    # Bold curved tabby rings across puffed tail
    for ty, tang in ((596, -15), (646, -20), (696, -26), (742, -32)):
        cv.fill_ellipse(904, ty, 90, 14.5, CAT_STRIPE, angle_deg=tang, clip=tail_mask)
    cv.fill_ellipse(934, 686, 76, 132, CAT_SHADE, angle_deg=18, alpha=88, clip=tail_mask)
    cv.stroke_path(tail_pts, INK, width=5.0, closed=True)

    # --- 5B. Seated Torso Leaning Conspicuously Away to the Right ---
    # Smooth left neck/shoulder curve flowing directly into raised arm (zero stair-step notch!)
    body_pts = build_path((614, 466), [
        ("C", (602, 482), (596, 494), (592, 506), 12),
        ("C", (564, 562), (538, 662), (552, 748), 24),
        ("C", (562, 802), (598, 824), (664, 826), 24),
        ("C", (752, 828), (816, 814), (830, 760), 24),
        ("C", (846, 695), (832, 578), (796, 468), 26),
    ])
    body_mask = cv.make_mask(body_pts)
    cv.fill_poly(body_pts, CAT_ORANGE)

    # Tabby stripes on cat's leaning back (right flank) & upper-left ribcage
    for sy, srot in ((548, 15), (596, 18), (644, 20), (692, 22)):
        cv.fill_ellipse(808, sy, 62, 13, CAT_STRIPE, angle_deg=srot, clip=body_mask)
    for sy in (624, 666):
        cv.fill_ellipse(560, sy, 36, 11, CAT_STRIPE, angle_deg=-10, clip=body_mask)

    # Warm orange body shading BEFORE drawing cream belly so belly stays bright & clean!
    cv.fill_ellipse(575, 712, 72, 150, CAT_SHADE, alpha=85, clip=body_mask)
    cv.fill_ellipse(695, 818, 145, 34, CAT_SHADE, alpha=95, clip=body_mask)

    # Clean bright cream belly patch positioned on front-left of leaning torso
    belly_pts = ellipse_poly(648, 684, 72, 136, 9.0, 60)
    belly_mask = cv.make_mask(belly_pts)
    cv.fill_poly(belly_pts, CAT_CREAM, clip=body_mask)
    cv.fill_ellipse(598, 742, 46, 98, CAT_CREAM_SHADE, angle_deg=8, alpha=125, clip=belly_mask)

    cv.stroke_path(body_pts, INK, width=5.6, closed=True)

    # Seated left hind knee/thigh crease & tucked left hind paw (recessed at y=820)
    l_thigh_arc = cubic_bezier((598, 714), (566, 748), (564, 788), (584, 812), 20)
    cv.stroke_path(l_thigh_arc, INK, width=4.6)
    left_hind = ellipse_poly(592, 820, 34, 17, -4.0, 40)
    cv.fill_poly(left_hind, CAT_CREAM)
    cv.fill_ellipse(592, 826, 30, 10, CAT_CREAM_SHADE, alpha=130, clip=cv.make_mask(left_hind))
    cv.stroke_path(left_hind, INK, width=4.8, closed=True)
    cv.stroke_path([(578, 812), (576, 831)], INK, width=3.0)
    cv.stroke_path([(596, 812), (596, 832)], INK, width=3.0)

    # Seated right hind haunch crease & small tucked back foot (recessed at y=814)
    r_haunch_arc = cubic_bezier((782, 696), (764, 742), (772, 786), (798, 810), 20)
    cv.stroke_path(r_haunch_arc, INK, width=4.6)
    right_hind = ellipse_poly(802, 814, 27, 15, 6.0, 36)
    cv.fill_poly(right_hind, CAT_CREAM)
    cv.fill_ellipse(802, 820, 24, 9, CAT_CREAM_SHADE, alpha=140, clip=cv.make_mask(right_hind))
    cv.stroke_path(right_hind, INK, width=4.6, closed=True)
    cv.stroke_path([(806, 806), (808, 825)], INK, width=2.8)

    # --- 5C. Bracing Front-Left Leg (Viewer's Right-Front, Planted Forward at y=844!) ---
    r_leg_pts = build_path((766, 540), [
        ("C", (776, 632), (774, 746), (766, 832), 22),
        ("C", (764, 858), (694, 858), (694, 832), 18),
        ("C", (698, 748), (702, 646), (706, 548), 22),
    ])
    r_leg_mask = cv.make_mask(r_leg_pts)
    cv.fill_poly(r_leg_pts, CAT_ORANGE)
    cv.fill_ellipse(738, 638, 46, 10.5, CAT_STRIPE, angle_deg=6, clip=r_leg_mask)
    cv.fill_ellipse(736, 680, 46, 10.5, CAT_STRIPE, angle_deg=6, clip=r_leg_mask)
    cv.fill_ellipse(710, 696, 16, 135, CAT_SHADE, alpha=80, clip=r_leg_mask)
    cv.fill_ellipse(730, 832, 48, 34, CAT_CREAM, clip=r_leg_mask)
    cv.stroke_path(r_leg_pts, INK, width=5.2)
    cv.stroke_path([(716, 832), (715, 851)], INK, width=3.2)
    cv.stroke_path([(736, 832), (737, 852)], INK, width=3.2)

    # Fluffy scalloped cream chest bib drawn OVER the top of belly & bracing leg collarbone!
    bib_pts = build_path((626, 472), [
        ("Q", (610, 514), (636, 538), 14),
        ("Q", (628, 568), (662, 576), 14),
        ("Q", (688, 604), (714, 574), 14),
        ("Q", (748, 568), (738, 534), 14),
        ("Q", (764, 510), (748, 470), 14),
    ])
    cv.fill_poly(bib_pts, CAT_CREAM)
    cv.stroke_path(bib_pts, INK, width=4.6)

    # --- 5D. THE SMOKING GUN: Raised Right-Front Paw Frozen Mid-Air, Toes Dipped in Coffee! ---
    # Top start (594, 504) merges smoothly with left shoulder tangent!
    culprit_arm_fill = build_path((604, 498), [
        ("C", (564, 516), (534, 558), (508, 554), 18),
        ("C", (488, 550), (478, 520), (454, 514), 16),
        ("C", (428, 508), (400, 514), (384, 532), 16),
        ("C", (372, 545), (378, 564), (394, 568), 14),   # Outer toe 1
        ("C", (392, 584), (410, 594), (424, 584), 14),   # Lowest middle toe 2
        ("C", (434, 592), (454, 588), (460, 572), 14),   # Inner toe 3
        ("C", (468, 566), (476, 568), (484, 580), 12),
        ("C", (512, 616), (554, 612), (582, 584), 20),
        ("L", (608, 572)),
    ])
    culprit_arm_stroke = build_path((593, 504), [
        ("C", (558, 520), (532, 558), (508, 554), 18),
        ("C", (488, 550), (478, 520), (454, 514), 16),
        ("C", (428, 508), (400, 514), (384, 532), 16),
        ("C", (372, 545), (378, 564), (394, 568), 14),
        ("C", (392, 584), (410, 594), (424, 584), 14),
        ("C", (434, 592), (454, 588), (460, 572), 14),
        ("C", (468, 566), (476, 568), (484, 580), 12),
        ("C", (512, 616), (552, 612), (578, 586), 20),
    ])

    arm_mask = cv.make_mask(culprit_arm_fill)
    cv.fill_poly(culprit_arm_fill, CAT_ORANGE)
    cv.fill_ellipse(544, 566, 11, 36, CAT_STRIPE, angle_deg=22, clip=arm_mask)
    cv.fill_ellipse(570, 558, 11, 36, CAT_STRIPE, angle_deg=16, clip=arm_mask)
    cv.fill_ellipse(536, 596, 62, 18, CAT_SHADE, angle_deg=-8, alpha=85, clip=arm_mask)

    # Fluffy white mitten covering the paw & toes
    white_paw_zone = ellipse_poly(422, 552, 48, 44, -10.0, 48)
    cv.fill_poly(white_paw_zone, CAT_CREAM, clip=arm_mask)

    # Organic wavy dark-espresso coffee coating the lower tips of all 3 plump toes!
    coffee_dip = build_path((370, 540), [
        ("Q", (388, 534), (400, 544), 12),
        ("Q", (414, 554), (430, 546), 12),
        ("Q", (446, 540), (466, 556), 12),
        ("L", (468, 602)),
        ("L", (370, 602)),
    ])
    cv.fill_poly(coffee_dip, (38, 18, 10), clip=arm_mask)

    # Subtle toe-divider curves across white & coffee-dipped toes + glossy wet highlights
    cv.stroke_path(quad_bezier((410, 530), (398, 548), (394, 568), 12), INK, width=3.2, clip=arm_mask)
    cv.stroke_path(quad_bezier((434, 536), (426, 556), (424, 584), 12), INK, width=3.2, clip=arm_mask)
    cv.fill_ellipse(388, 554, 5.5, 2.6, (255, 242, 224), angle_deg=25, alpha=185, clip=arm_mask)
    cv.fill_ellipse(410, 572, 6.5, 3.0, (255, 242, 224), angle_deg=15, alpha=195, clip=arm_mask)
    cv.fill_ellipse(441, 572, 5.5, 2.6, (255, 242, 224), angle_deg=-10, alpha=175, clip=arm_mask)

    # Crisp arm & scalloped-paw outline
    cv.stroke_path(culprit_arm_stroke, INK, width=5.2, closed=False)

    # LIVE COFFEE DROP HANGING & DRIPPING DIRECTLY ABOVE THE MUG'S GHOST RING (x=410)!
    drop1 = build_path((410, 588), [
        ("C", (399, 607), (397, 624), (410, 628), 14),
        ("C", (423, 624), (421, 607), (410, 588), 14),
    ])
    cv.fill_poly(drop1, (36, 17, 10))
    cv.stroke_path(drop1, INK, width=3.0, closed=True)
    cv.fill_circle(406, 617, 2.6, (255, 244, 228), alpha=215)

    # Second falling coffee droplet aligned vertically with ghost ring center (x=410)
    cv.fill_ellipse(410, 656, 4.3, 6.4, (36, 17, 10))
    cv.stroke_path(ellipse_poly(410, 656, 4.3, 6.4, 0, 20), INK, width=2.4, closed=True)

    # Subtle comic "frozen-in-the-act twitch" lines near raised paw
    cv.stroke_path(quad_bezier((366, 508), (356, 524), (360, 542), 12), INK, width=3.2)
    cv.stroke_path(quad_bezier((354, 516), (346, 528), (350, 540), 10), INK, width=2.5)

    # -----------------------------------------------------------------------
    # 5E-5J. TILTED HEAD ASSEMBLY (+8.0 deg lean away from the mug!)
    # -----------------------------------------------------------------------
    HCX, HCY = 692.0, 342.0
    HTILT = 8.0

    def hpt(x, y):
        return rot_pt(x, y, HCX, HCY, HTILT)

    def hpoly(pts):
        return rot_poly(pts, HCX, HCY, HTILT)

    # --- 5E. Flattened Airplane Ears (Folded Horizontally Sideways & Low!) ---
    l_ear_pts = hpoly(build_path((570, 240), [
        ("C", (504, 220), (434, 242), (392, 282), 22),
        ("C", (434, 318), (496, 330), (540, 314), 22),
    ]))
    l_ear_mask = cv.make_mask(l_ear_pts)
    cv.fill_poly(l_ear_pts, CAT_ORANGE)
    ec_l = hpt(404, 282)
    cv.fill_circle(ec_l[0], ec_l[1], 35, CAT_STRIPE, alpha=185, clip=l_ear_mask)
    l_inner_ear = hpoly(build_path((542, 263), [
        ("C", (496, 256), (448, 266), (416, 283), 18),
        ("C", (450, 307), (496, 315), (536, 303), 18),
    ]))
    cv.fill_poly(l_inner_ear, CAT_PINK, clip=l_ear_mask)
    cv.stroke_path(l_ear_pts, INK, width=5.4, closed=True)

    r_ear_pts = hpoly(build_path((814, 240), [
        ("C", (880, 220), (948, 242), (988, 282), 22),
        ("C", (946, 318), (888, 330), (844, 314), 22),
    ]))
    r_ear_mask = cv.make_mask(r_ear_pts)
    cv.fill_poly(r_ear_pts, CAT_ORANGE)
    ec_r = hpt(976, 282)
    cv.fill_circle(ec_r[0], ec_r[1], 35, CAT_STRIPE, alpha=185, clip=r_ear_mask)
    r_inner_ear = hpoly(build_path((842, 263), [
        ("C", (888, 256), (934, 266), (966, 283), 18),
        ("C", (932, 307), (888, 315), (848, 303), 18),
    ]))
    cv.fill_poly(r_inner_ear, CAT_PINK, clip=r_ear_mask)
    cv.stroke_path(r_ear_pts, INK, width=5.4, closed=True)

    # --- 5F. Big Expressive Cat Head ---
    head_pts = hpoly(build_path((692, 198), [
        ("C", (770, 196), (832, 230), (852, 294), 24),
        ("C", (876, 320), (896, 342), (906, 358), 14),
        ("Q", (890, 368), (880, 372), 10),
        ("Q", (902, 386), (900, 402), 10),
        ("C", (876, 444), (796, 484), (692, 484), 24),
        ("C", (588, 484), (508, 444), (484, 402), 24),
        ("Q", (482, 386), (504, 372), 10),
        ("Q", (494, 368), (478, 358), 10),
        ("C", (488, 342), (508, 320), (532, 294), 14),
        ("C", (552, 230), (614, 196), (692, 198), 24),
    ]))
    head_mask = cv.make_mask(head_pts)
    cv.fill_poly(head_pts, CAT_ORANGE)

    # Warm forehead highlight & soft lower-left face shading
    hl_c = hpt(714, 234)
    cv.fill_ellipse(hl_c[0], hl_c[1], 118, 44, CAT_HIGHLIGHT, angle_deg=HTILT, alpha=110, clip=head_mask)
    sh_c1 = hpt(564, 420)
    cv.fill_ellipse(sh_c1[0], sh_c1[1], 108, 86, CAT_SHADE, angle_deg=HTILT, alpha=78, clip=head_mask)
    sh_c2 = hpt(692, 476)
    cv.fill_ellipse(sh_c2[0], sh_c2[1], 158, 32, CAT_SHADE, angle_deg=HTILT, alpha=88, clip=head_mask)

    # Classic ginger tabby forehead 'M' crown stripes
    cv.stroke_path(hpoly([(654, 250), (667, 212), (692, 238), (717, 212), (730, 250)]), CAT_STRIPE, width=10.5, clip=head_mask)
    cv.stroke_path(hpoly([(692, 196), (692, 230)]), CAT_STRIPE, width=9.0, clip=head_mask)
    cv.stroke_path(hpoly([(638, 202), (648, 234)]), CAT_STRIPE, width=8.0, clip=head_mask)
    cv.stroke_path(hpoly([(746, 202), (736, 234)]), CAT_STRIPE, width=8.0, clip=head_mask)

    # Cheek tabby stripes
    for cy_off in (0, 24):
        cv.stroke_path(hpoly(quad_bezier((504, 366 + cy_off), (532, 362 + cy_off), (552, 372 + cy_off), 12)), CAT_STRIPE, width=7.5, clip=head_mask)
        cv.stroke_path(hpoly(quad_bezier((880, 366 + cy_off), (852, 362 + cy_off), (832, 372 + cy_off), 12)), CAT_STRIPE, width=7.5, clip=head_mask)

    # Soft cream muzzle & chin area
    muz_c = hpt(692, 426)
    cv.fill_ellipse(muz_c[0], muz_c[1], 96, 56, CAT_CREAM, angle_deg=HTILT, clip=head_mask)

    # Guilty rosy cheek blush ovals
    bl_l = hpt(553, 404)
    bl_r = hpt(831, 404)
    cv.fill_ellipse(bl_l[0], bl_l[1], 35, 19, (255, 96, 104), angle_deg=HTILT, alpha=105, clip=head_mask)
    cv.fill_ellipse(bl_r[0], bl_r[1], 35, 19, (255, 96, 104), angle_deg=HTILT, alpha=105, clip=head_mask)

    # Fluffy inner-ear fur tufts overlapping ear base
    cv.stroke_path(hpoly(quad_bezier((542, 276), (514, 278), (498, 290), 10)), CAT_CREAM, radii=[6.5 - 0.5 * i for i in range(11)])
    cv.stroke_path(hpoly(quad_bezier((842, 276), (870, 278), (886, 290), 10)), CAT_CREAM, radii=[6.5 - 0.5 * i for i in range(11)])

    cv.stroke_path(head_pts, INK, width=5.8, closed=True)

    # --- 5G. HUGE GUILTY SIDE-EYE (Nervous Cringe Lower Lid + Hard Up-Right Gaze!) ---
    for ecx in (612, 772):
        ecy = 338
        eye_pts = hpoly(build_path((ecx - 56, ecy + 12), [
            ("C", (ecx - 62, ecy - 56), (ecx + 62, ecy - 56), (ecx + 56, ecy + 12), 30),
            ("C", (ecx + 36, ecy + 26), (ecx - 36, ecy + 23), (ecx - 56, ecy + 12), 22),
        ]))
        eye_mask = cv.make_mask(eye_pts)
        cv.fill_poly(eye_pts, (255, 253, 246))

        top_sh = hpt(ecx, ecy - 38)
        cv.fill_ellipse(top_sh[0], top_sh[1], 58, 18, (222, 225, 216), angle_deg=HTILT, alpha=155, clip=eye_mask)

        # Iris & pupil pushed HARD to upper-right (staring awkwardly at the hanging plant!)
        ec_scr = hpt(ecx, ecy)
        ix, iy = ec_scr[0] + 27.5, ec_scr[1] - 11.5
        cv.fill_circle(ix, iy, 31.5, (74, 162, 56), clip=eye_mask)
        cv.fill_circle(ix + 2, iy - 2, 25.5, (112, 198, 74), clip=eye_mask)
        cv.fill_circle(ix + 3, iy - 1, 19.8, (20, 18, 18), clip=eye_mask)

        # Sparkling catchlights
        cv.fill_circle(ix - 6, iy - 10, 7.6, (255, 255, 255), clip=eye_mask)
        cv.fill_circle(ix + 10, iy + 6, 3.6, (255, 255, 255), clip=eye_mask)

        cv.stroke_path(eye_pts, INK, width=5.4, closed=True)
        crease = hpoly(quad_bezier((ecx - 36, ecy + 30), (ecx, ecy + 23), (ecx + 36, ecy + 33), 16))
        cv.stroke_path(crease, CAT_STRIPE, width=3.2)

    # --- 5H. Raised Guilty Puppy-Dog Inner Eyebrows (Floating Cleanly Inside Face!) ---
    l_brow = hpoly(cubic_bezier((652, 239), (628, 263), (590, 279), (554, 282), 20))
    r_brow = hpoly(cubic_bezier((732, 239), (756, 263), (794, 279), (830, 282), 20))
    b_radii = [5.8 - 2.8 * (i / 20) for i in range(21)]
    cv.stroke_path(l_brow, INK, radii=b_radii)
    cv.stroke_path(r_brow, INK, radii=b_radii)

    # Guilty forehead worry furrow lines between brows
    cv.stroke_path(hpoly(quad_bezier((681, 246), (679, 258), (675, 268), 10)), CAT_STRIPE, width=3.2)
    cv.stroke_path(hpoly(quad_bezier((703, 246), (705, 258), (709, 268), 10)), CAT_STRIPE, width=3.2)

    # --- 5I. Cute Pink Nose & Tight Nervous Wavy Mouth ---
    nose_pts = hpoly(build_path((692, 404), [
        ("C", (683, 400), (673, 388), (677, 381), 12),
        ("C", (681, 376), (703, 376), (707, 381), 12),
        ("C", (711, 388), (701, 400), (692, 404), 12),
    ]))
    cv.fill_poly(nose_pts, (242, 108, 124))
    nhl = hpt(688, 383)
    cv.fill_ellipse(nhl[0], nhl[1], 5.5, 2.8, (255, 210, 218), angle_deg=HTILT)
    cv.stroke_path(nose_pts, INK, width=3.8, closed=True)

    cv.stroke_path(hpoly([(692, 404), (692, 417)]), INK, width=3.8)
    wavy_mouth = hpoly(build_path((642, 425), [
        ("C", (653, 413), (666, 435), (678, 421), 16),
        ("C", (687, 412), (697, 412), (706, 421), 14),
        ("C", (718, 435), (731, 413), (742, 425), 16),
    ]))
    cv.stroke_path(wavy_mouth, INK, width=4.5)
    cv.stroke_path(hpoly(quad_bezier((639, 416), (633, 425), (640, 434), 10)), INK, width=3.2)
    cv.stroke_path(hpoly(quad_bezier((745, 416), (751, 425), (744, 434), 10)), INK, width=3.2)

    # --- 5J. Drooped Guilty Whiskers (Cleanly Above Puffed Tail!) ---
    left_whiskers = [
        hpoly(quad_bezier((552, 396), (474, 400), (404, 428), 18)),
        hpoly(quad_bezier((554, 410), (476, 420), (410, 454), 18)),
        hpoly(quad_bezier((560, 424), (488, 438), (430, 478), 18)),
    ]
    right_whiskers = [
        hpoly(quad_bezier((832, 394), (904, 394), (968, 414), 18)),
        hpoly(quad_bezier((830, 408), (902, 412), (962, 438), 18)),
        hpoly(quad_bezier((824, 422), (892, 430), (948, 462), 18)),
    ]
    w_radii = [2.5 - 1.5 * (i / 18) for i in range(19)]
    for wpts in left_whiskers + right_whiskers:
        cv.stroke_path(wpts, INK, radii=w_radii)

    # --- 5K. Big Glossy Nervous Sweat Drop on Left Temple ---
    sw_x, sw_y = hpt(536, 224)
    sweat_pts = build_path((sw_x, sw_y - 26), [
        ("C", (sw_x - 15, sw_y), (sw_x - 21, sw_y + 21), (sw_x - 11, sw_y + 32), 16),
        ("C", (sw_x - 4, sw_y + 38), (sw_x + 4, sw_y + 38), (sw_x + 11, sw_y + 32), 12),
        ("C", (sw_x + 21, sw_y + 21), (sw_x + 15, sw_y), (sw_x, sw_y - 26), 16),
    ])
    cv.fill_poly(sweat_pts, (124, 216, 255))
    cv.fill_ellipse(sw_x - 4, sw_y + 16, 5.5, 9.8, (226, 248, 255), angle_deg=10)
    cv.fill_circle(sw_x - 5, sw_y + 7, 3.2, (255, 255, 255))
    cv.stroke_path(sweat_pts, INK, width=3.8, closed=True)

    # -----------------------------------------------------------------------
    # 6. 100% Seamless Comic Speech Bubble (Positive Winding + Clean Ear Margin!)
    # -----------------------------------------------------------------------
    bx, by, bw, bh = 58, 84, 384, 96
    bubble_rect = ensure_positive_winding(rounded_rect_poly(bx, by, bw, bh, 42, 14))
    tail_tri = ensure_positive_winding(build_path((404, 154), [
        ("Q", (444, 180), (474, 192), 14),
        ("Q", (440, 158), (426, 134), 14),
    ]))

    # Soft drop shadow under union of bubble + pointer
    sh_rect = [(x + 5, y + 7) for (x, y) in bubble_rect]
    sh_tail = [(x + 5, y + 7) for (x, y) in tail_tri]
    cv.fill_multi_poly([sh_rect, sh_tail], (24, 48, 58), alpha=95)

    # Seamless outer border + unified cream fill (zero winding-cancellation holes!)
    cv.fill_multi_poly([bubble_rect, tail_tri], INK)
    cv.stroke_path(bubble_rect, INK, width=9.6, closed=True)
    cv.stroke_path(tail_tri, INK, width=9.6, closed=True)
    cv.fill_multi_poly([bubble_rect, tail_tri], (255, 251, 242))

    # Crisp vector caption: "...it fell by itself."
    draw_text(cv, "...it fell by itself.", bx + bw * 0.5, by + bh * 0.52, s=31.0, color=INK, sw=4.2)


def main():
    out_dir = os.environ.get("MAKEFUN_OUTPUT_DIR") or "/output"
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "entry.png")

    cv = Canvas(1024, 1024, ss=3, bg=(42, 83, 96))
    draw_scene(cv)
    png_data = cv.to_png_bytes()

    with open(out_path, "wb") as f:
        f.write(png_data)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
World's Worst Alarm Clock: Wake the Cat (Round 3 - Final Polish)
Pure Python 3 standard library vector/raster engine + PNG encoder.
3x3 supersampled (3072x3072 -> 1024x1024) anti-aliased cartoon illustration.
Strictly caption-free: zero text, letters, numbers, or logos anywhere.
"""

import math
import os
import struct
import zlib

OUT_W = 1024
OUT_H = 1024
SS = 3
W = OUT_W * SS
H = OUT_H * SS

INK = (32, 22, 28)


class Canvas:
    def __init__(self, width=W, height=H, ss=SS):
        self.w = width
        self.h = height
        self.ss = ss
        n = width * height
        self.r = bytearray(n)
        self.g = bytearray(n)
        self.b = bytearray(n)
        self.const_rows = [bytes([v]) * width for v in range(256)]
        self._lut_cache = {}

    def _get_lut(self, val, alpha):
        key = (val, alpha)
        lut = self._lut_cache.get(key)
        if lut is None:
            inv = 255 - alpha
            lut = bytes((inv * v + alpha * val + 127) // 255 for v in range(256))
            self._lut_cache[key] = lut
        return lut

    def fill_vertical_gradient(self, x0, y0, x1, y1, c_top, c_bot, alpha=255):
        s = self.ss
        ix0 = max(0, int(round(x0 * s)))
        ix1 = min(self.w, int(round(x1 * s)))
        iy0 = max(0, int(round(y0 * s)))
        iy1 = min(self.h, int(round(y1 * s)))
        if ix0 >= ix1 or iy0 >= iy1:
            return
        span = ix1 - ix0
        denom = max(1.0, (y1 - y0) * s - 1.0)
        y_base = y0 * s
        cr = self.const_rows
        rb, gb, bb = self.r, self.g, self.b
        w = self.w
        for y in range(iy0, iy1):
            t = (y - y_base) / denom
            if t < 0.0:
                t = 0.0
            elif t > 1.0:
                t = 1.0
            rc = int(c_top[0] + (c_bot[0] - c_top[0]) * t + 0.5)
            gc = int(c_top[1] + (c_bot[1] - c_top[1]) * t + 0.5)
            bc = int(c_top[2] + (c_bot[2] - c_top[2]) * t + 0.5)
            idx0 = y * w + ix0
            idx1 = idx0 + span
            if alpha >= 255:
                rb[idx0:idx1] = cr[rc][:span]
                gb[idx0:idx1] = cr[gc][:span]
                bb[idx0:idx1] = cr[bc][:span]
            else:
                rb[idx0:idx1] = rb[idx0:idx1].translate(self._get_lut(rc, alpha))
                gb[idx0:idx1] = gb[idx0:idx1].translate(self._get_lut(gc, alpha))
                bb[idx0:idx1] = bb[idx0:idx1].translate(self._get_lut(bc, alpha))

    def _poly_spans(self, pts):
        if len(pts) < 3:
            return {}
        s = self.ss
        spts = [(p[0] * s, p[1] * s) for p in pts]
        edges = []
        min_y = self.h
        max_y = 0
        n = len(spts)
        for i in range(n):
            x0, y0 = spts[i]
            x1, y1 = spts[(i + 1) % n]
            if y0 == y1:
                continue
            if y0 > y1:
                x0, y0, x1, y1 = x1, y1, x0, y0
            if y0 < min_y:
                min_y = y0
            if y1 > max_y:
                max_y = y1
            edges.append((y0, y1, x0, (x1 - x0) / (y1 - y0)))
        if not edges:
            return {}
        iy0 = max(0, int(min_y))
        iy1 = min(self.h - 1, int(max_y))
        w = self.w
        row_map = {}
        for y in range(iy0, iy1 + 1):
            yc = y + 0.5
            xs = []
            for y0, y1, x0, slope in edges:
                if y0 <= yc < y1:
                    xs.append(x0 + (yc - y0) * slope)
            m = len(xs)
            if m < 2:
                continue
            if m == 2:
                xa, xb = xs[0], xs[1]
                if xa > xb:
                    xa, xb = xb, xa
                ix0 = max(0, int(xa + 0.5))
                ix1 = min(w, int(xb + 0.5))
                if ix0 < ix1:
                    row_map[y] = [(ix0, ix1)]
            else:
                xs.sort()
                segs = []
                for j in range(0, m - 1, 2):
                    ix0 = max(0, int(xs[j] + 0.5))
                    ix1 = min(w, int(xs[j + 1] + 0.5))
                    if ix0 < ix1:
                        segs.append((ix0, ix1))
                if segs:
                    row_map[y] = segs
        return row_map

    def _fill_spans_ss(self, spans, color, alpha=255, clip_map=None):
        if alpha <= 0:
            return
        if clip_map is not None:
            clipped = []
            for y, ix0, ix1 in spans:
                csegs = clip_map.get(y)
                if not csegs:
                    continue
                for cx0, cx1 in csegs:
                    ax0 = ix0 if ix0 > cx0 else cx0
                    ax1 = ix1 if ix1 < cx1 else cx1
                    if ax0 < ax1:
                        clipped.append((y, ax0, ax1))
            spans = clipped
            if not spans:
                return
        rc, gc, bc = color
        rb, gb, bb = self.r, self.g, self.b
        w = self.w
        if alpha >= 255:
            rr = self.const_rows[rc]
            gr = self.const_rows[gc]
            br = self.const_rows[bc]
            for y, ix0, ix1 in spans:
                n = ix1 - ix0
                idx0 = y * w + ix0
                idx1 = idx0 + n
                rb[idx0:idx1] = rr[:n]
                gb[idx0:idx1] = gr[:n]
                bb[idx0:idx1] = br[:n]
        else:
            lr = self._get_lut(rc, alpha)
            lg = self._get_lut(gc, alpha)
            lb = self._get_lut(bc, alpha)
            for y, ix0, ix1 in spans:
                idx0 = y * w + ix0
                idx1 = y * w + ix1
                rb[idx0:idx1] = rb[idx0:idx1].translate(lr)
                gb[idx0:idx1] = gb[idx0:idx1].translate(lg)
                bb[idx0:idx1] = bb[idx0:idx1].translate(lb)

    def fill_circle(self, cx, cy, radius, color, alpha=255, clip_map=None):
        if radius <= 0 or alpha <= 0:
            return
        s = self.ss
        scx = cx * s
        scy = cy * s
        sr = radius * s
        sr2 = sr * sr
        iy0 = max(0, int(scy - sr))
        iy1 = min(self.h - 1, int(scy + sr))
        w = self.w
        spans = []
        for y in range(iy0, iy1 + 1):
            dy = (y + 0.5) - scy
            rem = sr2 - dy * dy
            if rem <= 0.0:
                continue
            dx = math.sqrt(rem)
            ix0 = max(0, int(scx - dx + 0.5))
            ix1 = min(w, int(scx + dx + 0.5))
            if ix0 < ix1:
                spans.append((y, ix0, ix1))
        self._fill_spans_ss(spans, color, alpha, clip_map=clip_map)

    def fill_poly(self, pts, color, alpha=255, clip_map=None):
        if len(pts) < 3 or alpha <= 0:
            return
        row_map = self._poly_spans(pts)
        spans = []
        for y, segs in row_map.items():
            for ix0, ix1 in segs:
                spans.append((y, ix0, ix1))
        self._fill_spans_ss(spans, color, alpha, clip_map=clip_map)

    def fill_ellipse(self, cx, cy, rx, ry, color, angle_deg=0.0, alpha=255, steps=64, clip_map=None):
        pts = ellipse_pts(cx, cy, rx, ry, angle_deg, steps)
        self.fill_poly(pts, color, alpha, clip_map=clip_map)

    def stroke_segment(self, x0, y0, x1, y1, width, color=INK, alpha=255, clip_map=None):
        r = width * 0.5
        dx = x1 - x0
        dy = y1 - y0
        length = math.hypot(dx, dy)
        if length > 1e-5:
            nx = -dy / length * r
            ny = dx / length * r
            quad = [
                (x0 + nx, y0 + ny),
                (x1 + nx, y1 + ny),
                (x1 - nx, y1 - ny),
                (x0 - nx, y0 - ny),
            ]
            self.fill_poly(quad, color, alpha, clip_map=clip_map)
        self.fill_circle(x0, y0, r, color, alpha, clip_map=clip_map)
        self.fill_circle(x1, y1, r, color, alpha, clip_map=clip_map)

    def stroke_polyline(self, pts, width, color=INK, closed=False, alpha=255, clip_map=None):
        if not pts:
            return
        if len(pts) == 1:
            self.fill_circle(pts[0][0], pts[0][1], width * 0.5, color, alpha, clip_map=clip_map)
            return
        r = width * 0.5
        n = len(pts)
        limit = n if closed else n - 1
        for i in range(limit):
            x0, y0 = pts[i]
            x1, y1 = pts[(i + 1) % n]
            dx = x1 - x0
            dy = y1 - y0
            length = math.hypot(dx, dy)
            if length > 1e-5:
                nx = -dy / length * r
                ny = dx / length * r
                self.fill_poly(
                    [
                        (x0 + nx, y0 + ny),
                        (x1 + nx, y1 + ny),
                        (x1 - nx, y1 - ny),
                        (x0 - nx, y0 - ny),
                    ],
                    color,
                    alpha,
                    clip_map=clip_map,
                )
        for x, y in pts:
            self.fill_circle(x, y, r, color, alpha, clip_map=clip_map)

    def stroke_tapered(self, pts, w_start, w_end, color=INK, alpha=255, clip_map=None):
        n = len(pts)
        if n < 2:
            return
        radii = [
            0.5 * (w_start + (w_end - w_start) * (i / (n - 1)))
            for i in range(n)
        ]
        for i in range(n - 1):
            x0, y0 = pts[i]
            x1, y1 = pts[i + 1]
            r0, r1 = radii[i], radii[i + 1]
            dx = x1 - x0
            dy = y1 - y0
            length = math.hypot(dx, dy)
            if length > 1e-5:
                ux = -dy / length
                uy = dx / length
                self.fill_poly(
                    [
                        (x0 + ux * r0, y0 + uy * r0),
                        (x1 + ux * r1, y1 + uy * r1),
                        (x1 - ux * r1, y1 - uy * r1),
                        (x0 - ux * r0, y0 - uy * r0),
                    ],
                    color,
                    alpha,
                    clip_map=clip_map,
                )
            self.fill_circle(x0, y0, r0, color, alpha, clip_map=clip_map)
        self.fill_circle(pts[-1][0], pts[-1][1], radii[-1], color, alpha, clip_map=clip_map)

    def draw_shape(self, pts, fill_color, outline_color=INK, outline_width=5.0, alpha=255):
        self.fill_poly(pts, fill_color, alpha)
        if outline_width > 0:
            self.stroke_polyline(pts, outline_width, outline_color, closed=True, alpha=alpha)

    def draw_ellipse(self, cx, cy, rx, ry, fill_color, outline_color=INK, outline_width=5.0, angle_deg=0.0, steps=64):
        pts = ellipse_pts(cx, cy, rx, ry, angle_deg, steps)
        self.draw_shape(pts, fill_color, outline_color, outline_width)

    def draw_soft_shadow(self, cx, cy, rx, ry, angle_deg=0.0, max_alpha=75, layers=7, color=(36, 22, 32)):
        for i in range(layers):
            t = i / max(1, layers - 1)
            scale = 1.24 - 0.34 * t
            a = int(max_alpha / layers * (1.05 + 0.45 * t))
            self.fill_ellipse(cx, cy, rx * scale, ry * scale, color, angle_deg=angle_deg, alpha=a, steps=44)

    def save_png(self, path):
        out_w = self.w // self.ss
        out_h = self.h // self.ss
        w = self.w
        rb, gb, bb = self.r, self.g, self.b
        raw_rows = []
        row_len = 1 + out_w * 3

        for y in range(out_h):
            y0 = (y * 3) * w
            y1 = y0 + w
            y2 = y1 + w
            y3 = y2 + w

            def avg3(buf):
                s0 = buf[y0:y1]
                s1 = buf[y1:y2]
                s2 = buf[y2:y3]
                return bytes(
                    (a0 + a1 + a2 + b0 + b1 + b2 + c0 + c1 + c2 + 4) // 9
                    for a0, a1, a2, b0, b1, b2, c0, c1, c2 in zip(
                        s0[0::3], s0[1::3], s0[2::3],
                        s1[0::3], s1[1::3], s1[2::3],
                        s2[0::3], s2[1::3], s2[2::3],
                    )
                )

            row = bytearray(row_len)
            row[0] = 0
            row[1::3] = avg3(rb)
            row[2::3] = avg3(gb)
            row[3::3] = avg3(bb)
            raw_rows.append(bytes(row))

        raw_data = b"".join(raw_rows)
        compressed = zlib.compress(raw_data, 9)

        def chunk(tag, data):
            crc = zlib.crc32(tag + data) & 0xFFFFFFFF
            return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

        ihdr = struct.pack(">IIBBBBB", out_w, out_h, 8, 2, 0, 0, 0)
        png_bytes = (
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", compressed)
            + chunk(b"IEND", b"")
        )
        with open(path, "wb") as f:
            f.write(png_bytes)


def ellipse_pts(cx, cy, rx, ry, angle_deg=0.0, steps=64):
    ang = math.radians(angle_deg)
    ca = math.cos(ang)
    sa = math.sin(ang)
    pts = []
    for i in range(steps):
        t = 2.0 * math.pi * i / steps
        px = rx * math.cos(t)
        py = ry * math.sin(t)
        pts.append((cx + px * ca - py * sa, cy + px * sa + py * ca))
    return pts


def arc_pts(cx, cy, rx, ry, start_deg, end_deg, angle_deg=0.0, steps=28):
    ang = math.radians(angle_deg)
    ca = math.cos(ang)
    sa = math.sin(ang)
    pts = []
    for i in range(steps + 1):
        t = math.radians(start_deg + (end_deg - start_deg) * (i / steps))
        px = rx * math.cos(t)
        py = ry * math.sin(t)
        pts.append((cx + px * ca - py * sa, cy + px * sa + py * ca))
    return pts


def rounded_rect_pts(x0, y0, x1, y1, r, steps_corner=8):
    r = min(r, abs(x1 - x0) * 0.5, abs(y1 - y0) * 0.5)
    pts = []
    corners = [
        (x1 - r, y0 + r, -90, 0),
        (x1 - r, y1 - r, 0, 90),
        (x0 + r, y1 - r, 90, 180),
        (x0 + r, y0 + r, 180, 270),
    ]
    for cx, cy, a0, a1 in corners:
        for i in range(steps_corner + 1):
            t = math.radians(a0 + (a1 - a0) * (i / steps_corner))
            pts.append((cx + r * math.cos(t), cy + r * math.sin(t)))
    return pts


class Path:
    def __init__(self, x, y):
        self.pts = [(x, y)]

    def line_to(self, x, y):
        self.pts.append((x, y))
        return self

    def quad_to(self, cx, cy, x, y, steps=18):
        x0, y0 = self.pts[-1]
        for i in range(1, steps + 1):
            t = i / steps
            mt = 1.0 - t
            px = mt * mt * x0 + 2 * mt * t * cx + t * t * x
            py = mt * mt * y0 + 2 * mt * t * cy + t * t * y
            self.pts.append((px, py))
        return self

    def cubic_to(self, c1x, c1y, c2x, c2y, x, y, steps=24):
        x0, y0 = self.pts[-1]
        for i in range(1, steps + 1):
            t = i / steps
            mt = 1.0 - t
            px = (
                mt * mt * mt * x0
                + 3 * mt * mt * t * c1x
                + 3 * mt * t * t * c2x
                + t * t * t * x
            )
            py = (
                mt * mt * mt * y0
                + 3 * mt * mt * t * c1y
                + 3 * mt * t * t * c2y
                + t * t * t * y
            )
            self.pts.append((px, py))
        return self


def rot_pt(px, py, cx, cy, deg):
    a = math.radians(deg)
    ca, sa = math.cos(a), math.sin(a)
    dx, dy = px - cx, py - cy
    return (cx + dx * ca - dy * sa, cy + dx * sa + dy * ca)


def rot_pts(pts, cx, cy, deg):
    return [rot_pt(px, py, cx, cy, deg) for px, py in pts]


def draw_background(c: Canvas):
    # Warm sunlit morning cream-apricot bedroom wall
    c.fill_vertical_gradient(0, 0, 1024, 775, (253, 238, 208), (236, 198, 154))

    # Subtle cozy vertical wallpaper bands
    for x in range(28, 1024, 92):
        c.fill_poly([(x, 0), (x + 30, 0), (x + 30, 756), (x, 756)], (255, 247, 226), alpha=26)

    # Morning window positioned cleanly on upper-right wall (generous gap above cat's ears & pillow!)
    wx0, wy0, wx1, wy1 = 676, 42, 938, 274
    c.draw_soft_shadow(807, 166, 152, 138, max_alpha=34, layers=5)
    c.draw_shape(rounded_rect_pts(wx0 - 14, wy0 - 14, wx1 + 14, wy1 + 14, 13), (214, 168, 122), INK, 4.8)
    # Crisp morning sunrise sky inside glass
    c.fill_vertical_gradient(wx0, wy0, wx1, wy1, (132, 204, 248), (255, 226, 146))
    # Glowing golden morning sun
    c.fill_circle(776, 190, 66, (255, 246, 186), alpha=95)
    c.fill_circle(776, 190, 40, (255, 251, 220), alpha=245)
    # Soft drifting morning cloud
    c.fill_ellipse(866, 108, 42, 15, (255, 252, 244), alpha=195)
    c.fill_ellipse(842, 114, 26, 12, (255, 252, 244), alpha=195)
    # Window muntin crossbars
    c.fill_poly([(803, wy0), (811, wy0), (811, wy1), (803, wy1)], (228, 186, 142))
    c.fill_poly([(wx0, 154), (wx1, 154), (wx1, 162), (wx0, 162)], (228, 186, 142))
    c.stroke_polyline(rounded_rect_pts(wx0, wy0, wx1, wy1, 6), 4.0, INK, closed=True)
    # Window sill (bottom at y=296, leaving clean breathing space above cat's ear!)
    c.draw_shape(rounded_rect_pts(wx0 - 24, wy1 + 4, wx1 + 24, wy1 + 22, 8), (230, 188, 142), INK, 4.8)

    # Diagonal golden morning sunbeams bathing the sleeping orange cat
    beam1 = [(wx0 + 8, wy1 + 22), (wx1 - 10, wy1 + 22), (830, 756), (430, 756)]
    beam2 = [(wx0 + 6, wy0 + 44), (wx0 + 145, wy0 + 16), (665, 615), (385, 565)]
    c.fill_poly(beam1, (255, 244, 188), alpha=36)
    c.fill_poly(beam2, (255, 246, 202), alpha=24)

    # Baseboard trim
    c.fill_vertical_gradient(0, 754, 1024, 790, (222, 178, 134), (192, 146, 102))
    c.stroke_segment(0, 754, 1024, 754, 4.5, INK)
    c.stroke_segment(0, 790, 1024, 790, 5.0, INK)

    # Warm honey-oak wooden floorboards
    c.fill_vertical_gradient(0, 790, 1024, 1024, (194, 138, 86), (148, 94, 52))
    for fy in (836, 890, 954):
        c.stroke_segment(0, fy, 1024, fy, 2.5, (118, 70, 36), alpha=155)
        c.stroke_segment(0, fy + 2.5, 1024, fy + 2.5, 1.5, (212, 156, 104), alpha=80)
    for jx, jy0, jy1 in [
        (170, 790, 836), (600, 790, 836),
        (370, 836, 890), (830, 836, 890),
        (230, 890, 954), (700, 890, 954),
        (485, 954, 1024), (905, 954, 1024),
    ]:
        c.stroke_segment(jx, jy0, jx - 16, jy1, 2.5, (118, 70, 36), alpha=130)


def draw_bed_and_pillow(c: Canvas):
    # Soft floor shadow grounding the heavy bed
    c.draw_soft_shadow(725, 848, 315, 36, max_alpha=100, layers=7)

    # Cozy wooden bedpost on far right
    c.draw_shape(rounded_rect_pts(972, 386, 1024, 834, 16), (138, 80, 42), INK, 5.5)
    c.fill_circle(998, 380, 22, (164, 100, 56))
    c.fill_circle(992, 374, 6, (202, 138, 90))
    c.stroke_polyline(ellipse_pts(998, 380, 22, 22, steps=36), 5.2, INK, closed=True)

    # Wooden bed rail & sturdy front-left leg
    c.draw_shape(rounded_rect_pts(422, 736, 1024, 834, 12), (148, 88, 48), INK, 5.5)
    c.fill_poly([(430, 790), (1024, 790), (1024, 828), (430, 828)], (118, 68, 36))
    c.stroke_polyline(rounded_rect_pts(422, 736, 1024, 834, 12), 5.5, INK, closed=True)
    c.draw_shape(rounded_rect_pts(436, 820, 482, 864, 9), (126, 72, 38), INK, 5.2)

    # Thick plush periwinkle-blue quilted duvet (cool hue makes orange tabby cat pop!)
    duvet = (
        Path(412, 655)
        .cubic_to(412, 576, 495, 550, 610, 554)
        .cubic_to(755, 558, 905, 548, 1024, 575)
        .line_to(1024, 758)
        .cubic_to(900, 782, 725, 782, 580, 774)
        .cubic_to(475, 768, 412, 744, 412, 686)
        .pts
    )
    duvet_clip = c._poly_spans(duvet)
    c.fill_poly(duvet, (106, 148, 208))
    for qx in range(470, 1040, 95):
        c.stroke_segment(qx, 550, qx - 55, 780, 2.5, (84, 122, 180), alpha=120, clip_map=duvet_clip)
    duvet_shade = (
        Path(412, 694)
        .cubic_to(540, 730, 800, 735, 1024, 700)
        .line_to(1024, 765)
        .line_to(412, 765)
        .pts
    )
    c.fill_poly(duvet_shade, (76, 112, 170), clip_map=duvet_clip)
    c.fill_ellipse(740, 602, 240, 34, (146, 186, 236), alpha=140, clip_map=duvet_clip)
    c.stroke_polyline(duvet, 5.5, INK, closed=True)

    # Huge ultra-soft cream pillow deeply indented under the heavy sleeping cat
    pillow = (
        Path(458, 468)
        .cubic_to(440, 428, 458, 390, 500, 398)
        .cubic_to(564, 412, 636, 442, 726, 438)
        .cubic_to(822, 434, 892, 392, 952, 380)
        .cubic_to(992, 372, 1008, 412, 988, 454)
        .cubic_to(1002, 514, 998, 580, 976, 618)
        .cubic_to(952, 650, 875, 656, 725, 656)
        .cubic_to(565, 656, 478, 646, 456, 606)
        .cubic_to(440, 566, 444, 508, 458, 468)
        .pts
    )
    pillow_clip = c._poly_spans(pillow)
    c.fill_poly(pillow, (253, 246, 232))
    c.fill_ellipse(715, 562, 236, 76, (226, 210, 190), clip_map=pillow_clip)
    c.fill_ellipse(710, 548, 196, 56, (206, 188, 166), alpha=185, clip_map=pillow_clip)
    # Soft pillow compression creases
    c.stroke_tapered([(480, 448), (514, 470), (542, 484)], 4.2, 1.5, (192, 174, 152))
    c.stroke_tapered([(960, 436), (922, 468), (888, 486)], 4.2, 1.5, (192, 174, 152))
    c.stroke_polyline(pillow, 5.5, INK, closed=True)


def draw_paw_pads(c: Canvas, cx, cy, scale=1.0, angle_deg=0.0):
    pink = (252, 152, 172)
    dark_pink = (206, 96, 120)
    c.fill_ellipse(cx, cy, 13 * scale, 9.8 * scale, dark_pink, angle_deg=angle_deg)
    c.fill_ellipse(cx, cy - 0.8 * scale, 11.5 * scale, 8.6 * scale, pink, angle_deg=angle_deg)
    offsets = [(-12.2 * scale, -12.5 * scale), (0.0, -15.8 * scale), (12.2 * scale, -12.5 * scale)]
    for ox, oy in offsets:
        bx, by = rot_pt(cx + ox, cy + oy, cx, cy, angle_deg)
        c.fill_ellipse(bx, by, 5.2 * scale, 6.6 * scale, dark_pink, angle_deg=angle_deg)
        c.fill_ellipse(bx, by - 0.5 * scale, 4.4 * scale, 5.6 * scale, pink, angle_deg=angle_deg)


def draw_sleeping_cat(c: Canvas):
    orange_main = (248, 140, 36)
    orange_light = (255, 178, 82)
    orange_rim = (255, 212, 124)
    orange_shade = (210, 96, 18)
    stripe_col = (168, 60, 10)
    cream = (255, 241, 210)
    cream_shade = (238, 214, 176)

    # 1. Thick striped tail draped lazily over front-right of duvet (stripes clipped cleanly!)
    tail = (
        Path(866, 576)
        .cubic_to(936, 592, 982, 660, 974, 748)
        .cubic_to(970, 792, 926, 796, 916, 756)
        .cubic_to(906, 706, 894, 646, 842, 618)
        .pts
    )
    tail_clip = c._poly_spans(tail)
    c.fill_poly(tail, orange_main)
    c.fill_poly([(842, 608), (915, 650), (945, 785), (900, 785)], orange_shade, alpha=130, clip_map=tail_clip)
    c.fill_circle(946, 764, 28, cream, clip_map=tail_clip)
    for tx, ty in [(910, 632), (934, 668), (946, 706)]:
        c.fill_ellipse(tx, ty, 34, 10, stripe_col, angle_deg=18, clip_map=tail_clip)
    c.stroke_polyline(tail, 5.8, INK, closed=True)

    # 2. Far-right hind drumstick leg splayed out blissfully
    r_thigh = ellipse_pts(890, 526, 58, 38, angle_deg=-22)
    c.draw_shape(r_thigh, orange_shade, INK, 5.5)
    r_foot = ellipse_pts(936, 498, 36, 28, angle_deg=28)
    c.draw_shape(r_foot, orange_main, INK, 5.2)
    draw_paw_pads(c, 940, 499, scale=1.08, angle_deg=38)

    # 3. Massive sprawled belly-up orange tabby torso
    torso = (
        Path(556, 542)
        .cubic_to(556, 412, 654, 344, 764, 356)
        .cubic_to(876, 368, 932, 454, 912, 554)
        .cubic_to(894, 634, 795, 658, 698, 650)
        .cubic_to(605, 642, 556, 608, 556, 542)
        .pts
    )
    torso_clip = c._poly_spans(torso)
    c.fill_poly(torso, orange_main)

    # Golden morning sunlight rim along upper torso contour
    c.fill_ellipse(760, 376, 128, 32, orange_rim, angle_deg=6, alpha=170, clip_map=torso_clip)

    # Warm underside shading along lower torso curve
    torso_shade = (
        Path(556, 558)
        .cubic_to(632, 610, 804, 614, 912, 546)
        .line_to(912, 665)
        .line_to(556, 665)
        .pts
    )
    c.fill_poly(torso_shade, orange_shade, clip_map=torso_clip)

    # Huge rising fluffy cream belly dome
    belly_cream = (
        Path(616, 452)
        .cubic_to(654, 364, 784, 364, 840, 444)
        .cubic_to(858, 506, 798, 548, 724, 546)
        .cubic_to(650, 544, 602, 504, 616, 452)
        .pts
    )
    c.fill_poly(belly_cream, cream, clip_map=torso_clip)
    c.fill_poly(
        [(610, 502), (842, 502), (842, 555), (610, 555)],
        cream_shade,
        alpha=110,
        clip_map=c._poly_spans(belly_cream),
    )
    c.fill_ellipse(732, 396, 94, 24, (255, 253, 242), alpha=205, clip_map=torso_clip)

    # Fluffy fur tufts on rising belly crest
    c.stroke_tapered([(736, 353), (748, 340), (756, 354)], 4.5, 2.0, INK)
    c.stroke_tapered([(758, 354), (772, 343), (778, 356)], 4.2, 2.0, INK)

    # Bold dark marmalade tabby stripes clipped cleanly inside torso!
    for sx, sy, ang, len_y in [
        (648, 594, -14, 48),
        (704, 606, -5, 52),
        (762, 604, 6, 52),
        (818, 590, 16, 48),
        (866, 558, 28, 44),
    ]:
        stripe = [
            rot_pt(sx - 14, sy + len_y, sx, sy, ang),
            rot_pt(sx + 14, sy + len_y, sx, sy, ang),
            rot_pt(sx + 3, sy - len_y, sx, sy, ang),
            rot_pt(sx - 3, sy - len_y, sx, sy, ang),
        ]
        c.fill_poly(stripe, stripe_col, clip_map=torso_clip)

    c.stroke_polyline(torso, 6.2, INK, closed=True)

    # 4. Upper/Back Forearm flopped relaxed onto pillow/shoulder (clear of right earmuff, pink pads up!)
    c.draw_soft_shadow(696, 422, 42, 18, angle_deg=18, max_alpha=45, layers=4)
    up_arm = (
        Path(646, 444)
        .cubic_to(664, 412, 694, 392, 724, 400)
        .cubic_to(748, 408, 746, 440, 718, 452)
        .cubic_to(694, 462, 660, 458, 646, 444)
        .pts
    )
    c.draw_shape(up_arm, orange_light, INK, 5.2)
    draw_paw_pads(c, 714, 424, scale=0.92, angle_deg=55)

    # 5. Left hind drumstick leg & chubby foot (positioned so ALL pink toe-beans read clearly!)
    l_thigh = (
        Path(622, 560)
        .cubic_to(594, 534, 548, 536, 528, 564)
        .cubic_to(512, 588, 538, 622, 580, 622)
        .cubic_to(618, 622, 642, 588, 622, 560)
        .pts
    )
    l_thigh_clip = c._poly_spans(l_thigh)
    c.fill_poly(l_thigh, orange_main)
    c.fill_ellipse(570, 602, 26, 8, stripe_col, angle_deg=-15, clip_map=l_thigh_clip)
    c.fill_ellipse(586, 582, 22, 7, stripe_col, angle_deg=-15, clip_map=l_thigh_clip)
    c.stroke_polyline(l_thigh, 5.6, INK, closed=True)

    # Chubby upturned left hind foot at (510, 562) showing all 4 pink pads clearly!
    l_foot = ellipse_pts(510, 562, 42, 31, angle_deg=-18)
    c.draw_shape(l_foot, orange_light, INK, 5.8)
    draw_paw_pads(c, 504, 562, scale=1.2, angle_deg=-66)

    # 6. Cat's Big Squishy Tabby Head tilted back cozily (-14 deg) into the pillow!
    hx, hy = 568, 456
    htilt = -14.0

    # Triangular orange ears
    l_ear = rot_pts([(hx - 82, hy - 42), (hx - 102, hy - 118), (hx - 32, hy - 86)], hx, hy, htilt)
    r_ear = rot_pts([(hx + 24, hy - 88), (hx + 84, hy - 124), (hx + 82, hy - 44)], hx, hy, htilt)
    c.draw_shape(l_ear, orange_main, INK, 5.6)
    c.fill_poly(rot_pts([(hx - 76, hy - 52), (hx - 91, hy - 102), (hx - 44, hy - 80)], hx, hy, htilt), (246, 152, 168))
    c.draw_shape(r_ear, orange_main, INK, 5.6)
    c.fill_poly(rot_pts([(hx + 36, hy - 82), (hx + 73, hy - 108), (hx + 71, hy - 54)], hx, hy, htilt), (246, 152, 168))

    # Wide chubby-cheeked head shape
    raw_head = (
        Path(hx - 98, hy + 4)
        .cubic_to(hx - 104, hy - 62, hx - 56, hy - 96, hx, hy - 94)
        .cubic_to(hx + 58, hy - 92, hx + 102, hy - 54, hx + 98, hy + 6)
        .cubic_to(hx + 96, hy + 62, hx + 50, hy + 88, hx - 2, hy + 86)
        .cubic_to(hx - 58, hy + 84, hx - 102, hy + 54, hx - 98, hy + 4)
        .pts
    )
    head = rot_pts(raw_head, hx, hy, htilt)
    head_clip = c._poly_spans(head)
    c.fill_poly(head, orange_main)
    # Morning sun rim highlight on crown of head
    c.fill_ellipse(hx + 8, hy - 78, 54, 16, orange_rim, angle_deg=htilt, alpha=160, clip_map=head_clip)
    # Soft shadow under chin
    c.fill_ellipse(hx + 10, hy + 66, 76, 26, orange_shade, angle_deg=htilt, clip_map=head_clip)
    # Cream muzzle & chin patch
    mx, my = rot_pt(hx, hy + 24, hx, hy, htilt)
    c.fill_ellipse(mx, my, 56, 36, cream, angle_deg=htilt, clip_map=head_clip)

    # Forehead tabby stripes & cheek stripes clipped neatly inside head
    for ox, ang in [(-18, -10), (0, 0), (18, 10)]:
        p0 = rot_pt(hx + ox, hy - 90, hx, hy, htilt)
        p1 = rot_pt(hx + ox + ang * 0.35, hy - 52, hx, hy, htilt)
        c.stroke_tapered([p0, p1], 9.0, 3.2, stripe_col, clip_map=head_clip)
    for side in (-1, 1):
        for cy_off in (0, 18):
            p0 = rot_pt(hx + side * 94, hy + cy_off, hx, hy, htilt)
            p1 = rot_pt(hx + side * 62, hy + cy_off + 4, hx, hy, htilt)
            c.stroke_tapered([p0, p1], 7.0, 2.5, stripe_col, clip_map=head_clip)

    c.stroke_polyline(head, 6.0, INK, closed=True)

    # Thick noise-canceling PLUSH EARMUFFS clamped snug over both ears!
    band = [rot_pt(px, py, hx, hy, htilt) for px, py in arc_pts(hx, hy - 34, 98, 86, 194, 346, steps=30)]
    c.stroke_polyline(band, 16.5, INK)
    c.stroke_polyline(band, 8.5, (64, 190, 214))
    for side in (-1, 1):
        ecx, ecy = rot_pt(hx + side * 92, hy - 42, hx, hy, htilt)
        eang = htilt + side * 14
        c.draw_ellipse(ecx, ecy, 22, 35, (250, 252, 255), INK, 4.8, angle_deg=eang)
        cup_x, cup_y = rot_pt(hx + side * 98, hy - 42, hx, hy, htilt)
        c.draw_ellipse(cup_x, cup_y, 16, 28, (48, 178, 206), INK, 4.8, angle_deg=eang)
        hx_hi, hy_hi = rot_pt(hx + side * 96, hy - 50, hx, hy, htilt)
        c.fill_ellipse(hx_hi, hy_hi, 5, 9, (182, 244, 255), angle_deg=eang)

    # Blissfully asleep facial expression (100% unobstructed!)
    for side in (-1, 1):
        bx, by = rot_pt(hx + side * 52, hy + 16, hx, hy, htilt)
        c.fill_ellipse(bx, by, 19, 12, (255, 114, 116), angle_deg=htilt, alpha=135)
        ex, ey = rot_pt(hx + side * 40, hy - 14, hx, hy, htilt)
        eye_arc = arc_pts(ex, ey, 20, 13, 15, 165, angle_deg=htilt, steps=18)
        c.stroke_polyline(eye_arc, 5.4, INK)
        lx0, ly0 = rot_pt(hx + side * 59, hy - 10, hx, hy, htilt)
        lx1, ly1 = rot_pt(hx + side * 69, hy - 4, hx, hy, htilt)
        c.stroke_tapered([(lx0, ly0), (lx1, ly1)], 4.6, 1.8, INK)

    # Cute pink triangle nose
    nose = rot_pts([(hx - 9, hy + 7), (hx + 9, hy + 7), (hx, hy + 18)], hx, hy, htilt)
    c.draw_shape(nose, (248, 126, 148), INK, 3.8)

    # Tiny slack snoring mouth + 'w' cat upper lip + glistening drool drop on left corner
    mx_m, my_m = rot_pt(hx, hy + 33, hx, hy, htilt)
    c.draw_ellipse(mx_m, my_m, 10, 13, (162, 52, 70), INK, 3.8, angle_deg=htilt)
    tx_m, ty_m = rot_pt(hx, hy + 38, hx, hy, htilt)
    c.fill_ellipse(tx_m, ty_m, 7.5, 6.2, (246, 136, 154), angle_deg=htilt)
    for side in (-1, 1):
        lx, ly = rot_pt(hx + side * 11, hy + 20, hx, hy, htilt)
        c.stroke_polyline(arc_pts(lx, ly, 11, 8, 12, 168, angle_deg=htilt, steps=12), 3.8, INK)
    dx_d, dy_d = rot_pt(hx - 11, hy + 44, hx, hy, htilt)
    c.draw_ellipse(dx_d, dy_d, 4.5, 7.5, (198, 240, 255), INK, 2.6, angle_deg=htilt - 12)

    # Whiskers
    for side in (-1, 1):
        for wy_off, dy_off in [(12, -8), (25, 5)]:
            w0 = rot_pt(hx + side * 78, hy + wy_off, hx, hy, htilt)
            w1 = rot_pt(hx + side * 126, hy + wy_off + dy_off, hx, hy, htilt)
            c.stroke_tapered([w0, w1], 3.5, 1.2, INK)

    # 7. Cute Small Fish Plush hugged against belly + Front Hugging Forearm!
    fish_tail = [(796, 496), (834, 472), (828, 524)]
    c.draw_shape(fish_tail, (244, 114, 96), INK, 4.4)
    fish_fin = [(748, 476), (766, 460), (776, 478)]
    c.draw_shape(fish_fin, (244, 114, 96), INK, 3.8)
    c.draw_ellipse(750, 498, 48, 26, (76, 206, 192), INK, 4.8, angle_deg=-6)
    # Gill curve + two cute curved fish-scale crescents + button eye (100% zero text/symbols!)
    c.stroke_polyline(arc_pts(732, 498, 16, 21, -55, 55, steps=12), 3.2, (38, 134, 124))
    c.stroke_polyline(arc_pts(758, 492, 7, 9, -65, 65, steps=10), 2.8, (38, 134, 124))
    c.stroke_polyline(arc_pts(772, 497, 7, 9, -65, 65, steps=10), 2.8, (38, 134, 124))
    c.fill_circle(720, 491, 5.0, INK)
    c.fill_circle(719, 489, 1.8, (255, 255, 255))

    # Front/Lower Forearm curled affectionately over & hugging the fish plush!
    hug_arm = (
        Path(660, 540)
        .cubic_to(666, 502, 706, 492, 746, 504)
        .cubic_to(770, 512, 768, 542, 740, 550)
        .cubic_to(708, 558, 668, 556, 660, 540)
        .pts
    )
    c.draw_shape(hug_arm, orange_light, INK, 5.4)
    c.stroke_segment(750, 512, 738, 520, 3.4, INK)
    c.stroke_segment(756, 526, 742, 532, 3.4, INK)

    # 8. Round, glossy anime-style SLEEP BUBBLE sitting right at the nose/mouth with a short neck,
    # completely clear of both closed eyes and the earmuff headband!
    nx, ny = rot_pt(hx + 8, hy + 13, hx, hy, htilt)  # Right nostril edge (~575.4, 470.5)
    bcx, bcy, br = 612.0, 485.0, 29.5
    dx_b, dy_b = nx - bcx, ny - bcy
    dist_b = math.hypot(dx_b, dy_b)
    base_deg = math.degrees(math.atan2(dy_b, dx_b))
    spread = 19.0  # 322 degrees of pure round glossy sphere + short smooth ~7px neck!
    circle_part = arc_pts(bcx, bcy, br, br, base_deg + spread, base_deg + 360.0 - spread, steps=52)
    p_first = circle_part[0]
    p_last = circle_part[-1]
    ux_b, uy_b = dx_b / dist_b, dy_b / dist_b
    px_b, py_b = -uy_b, ux_b
    # Smooth tangent short neck right into nostril
    neck_in = (
        Path(p_last[0], p_last[1])
        .cubic_to(
            nx - ux_b * 6.5 - px_b * 5.2, ny - uy_b * 6.5 - py_b * 5.2,
            nx - ux_b * 2.0 - px_b * 2.0, ny - uy_b * 2.0 - py_b * 2.0,
            nx, ny,
            steps=8,
        )
        .cubic_to(
            nx - ux_b * 2.0 + px_b * 2.0, ny - uy_b * 2.0 + py_b * 2.0,
            nx - ux_b * 6.5 + px_b * 5.2, ny - uy_b * 6.5 + py_b * 5.2,
            p_first[0], p_first[1],
            steps=8,
        )
        .pts
    )
    sleep_bubble = circle_part + neck_in[1:-1]
    bubble_clip = c._poly_spans(sleep_bubble)

    # Translucent icy-sky glossy fill + soft spherical inner glow + subtle pink iridescent bounce
    c.fill_poly(sleep_bubble, (198, 241, 255), alpha=188)
    c.fill_circle(bcx - 5, bcy - 6, br * 0.78, (240, 253, 255), alpha=120, clip_map=bubble_clip)
    c.fill_circle(bcx + 8, bcy + 9, br * 0.56, (255, 222, 246), alpha=75, clip_map=bubble_clip)
    rim_hi = arc_pts(bcx, bcy, br * 0.80, br * 0.80, 18, 78, steps=14)
    c.stroke_tapered(rim_hi, 3.2, 1.8, (255, 255, 255), alpha=170)
    c.stroke_polyline(sleep_bubble, 4.0, (38, 78, 114), closed=True)
    # Classic anime curved specular highlight crescent + pearl dot
    hi_arc = arc_pts(bcx, bcy, br * 0.69, br * 0.69, 204, 258, steps=14)
    c.stroke_polyline(hi_arc, 5.6, (255, 255, 255))
    c.fill_circle(bcx - br * 0.61, bcy - br * 0.12, 3.4, (255, 255, 255))


def draw_stool_and_alarm_clock(c: Canvas):
    # 1. Sturdy wooden step-stool + wobbling plain book stack on the left
    c.draw_soft_shadow(196, 858, 114, 22, max_alpha=90, layers=6)
    c.draw_shape([(140, 696), (160, 696), (144, 844), (124, 844)], (138, 84, 44), INK, 4.6)
    c.draw_shape([(234, 696), (254, 696), (270, 844), (250, 844)], (138, 84, 44), INK, 4.6)
    c.draw_shape([(122, 778), (270, 778), (270, 796), (122, 796)], (158, 98, 52), INK, 4.6)
    c.draw_shape([(116, 696), (142, 696), (120, 860), (94, 860)], (178, 116, 64), INK, 5.0)
    c.draw_shape([(250, 696), (276, 696), (298, 860), (272, 860)], (178, 116, 64), INK, 5.0)
    c.draw_shape(rounded_rect_pts(96, 668, 298, 700, 10), (206, 140, 78), INK, 5.4)
    c.fill_poly([(106, 674), (288, 674), (288, 682), (106, 682)], (232, 172, 112))

    # Stack of 2 plain thick hardcover books (ZERO text/letters!)
    c.draw_shape(rounded_rect_pts(112, 636, 280, 668, 8), (46, 134, 94), INK, 5.0)
    c.draw_shape(rounded_rect_pts(126, 642, 276, 662, 4), (248, 240, 220), INK, 3.4)
    c.stroke_segment(134, 649, 268, 649, 2.0, (204, 192, 166))
    c.stroke_segment(134, 655, 268, 655, 2.0, (204, 192, 166))

    # Top book (plum purple, tipping +6.5 deg forward under the frantic clock's weight!)
    b_cx, b_cy, b_ang = 198, 620, 6.5
    top_book = rot_pts(rounded_rect_pts(122, 604, 274, 634, 7), b_cx, b_cy, b_ang)
    top_pages = rot_pts(rounded_rect_pts(128, 610, 262, 628, 4), b_cx, b_cy, b_ang)
    c.draw_shape(top_book, (124, 72, 168), INK, 5.0)
    c.draw_shape(top_pages, (248, 240, 220), INK, 3.4)
    p_l = rot_pt(136, 619, b_cx, b_cy, b_ang)
    p_r = rot_pt(254, 619, b_cx, b_cy, b_ang)
    c.stroke_segment(p_l[0], p_l[1], p_r[0], p_r[1], 2.0, (204, 192, 166))

    # 2. The Hopeless, Exhausted Alarm Clock in Total Meltdown!
    cx, cy = 204, 480
    tilt = 18.0

    # Whole-body violent shaking / vibration arcs
    for side, a0, a1 in [(-1, 146, 218), (1, -14, 34)]:
        c.stroke_tapered(arc_pts(cx + side * 6, cy, 102, 106, a0, a1, steps=16), 4.4, 2.0, INK)
        c.stroke_tapered(arc_pts(cx + side * 14, cy, 116, 120, a0 + 7, a1 - 7, steps=14), 3.4, 1.5, INK)

    # Standing left leg planted FIRMLY onto the tilted purple book near its tipping right-center!
    foot_pos = rot_pt(214, 601, b_cx, b_cy, b_ang)
    c.stroke_polyline([(188, 556), (186, 584), (foot_pos[0] - 4, foot_pos[1] - 3)], 8.0, INK)
    c.draw_ellipse(foot_pos[0], foot_pos[1], 18, 8.5, (238, 186, 56), INK, 4.4, angle_deg=b_ang)

    # Kicking right leg flailing desperately in mid-air + kick motion arcs!
    c.stroke_polyline([(228, 552), (264, 576), (302, 558)], 8.0, INK)
    c.draw_ellipse(310, 552, 17, 8.5, (238, 186, 56), INK, 4.4, angle_deg=-38)
    c.stroke_tapered(arc_pts(294, 568, 28, 28, 20, 125, steps=10), 3.8, 1.5, INK)
    c.stroke_tapered(arc_pts(302, 576, 38, 38, 30, 115, steps=10), 3.0, 1.2, INK)

    # Twin Brass Bells & Frantic Striker Hammer
    gold_main = (248, 198, 54)
    gold_hi = (255, 236, 140)
    gold_dark = (186, 128, 20)

    # Left bell: ringing violently with ghost motion double + triple sound arcs!
    lb_cx, lb_cy = rot_pt(cx - 56, cy - 88, cx, cy, tilt)
    post_l0 = rot_pt(cx - 38, cy - 64, cx, cy, tilt)
    c.stroke_segment(post_l0[0], post_l0[1], lb_cx, lb_cy, 7.5, INK)
    ghost_bell = arc_pts(lb_cx - 7, lb_cy - 4, 40, 33, 180, 360, angle_deg=tilt - 38, steps=22)
    c.fill_poly(ghost_bell, gold_hi, alpha=110)
    l_bell = arc_pts(lb_cx, lb_cy, 40, 33, 180, 360, angle_deg=tilt - 32, steps=26)
    c.fill_poly(l_bell, gold_main)
    hi_lx, hi_ly = rot_pt(lb_cx - 12, lb_cy - 12, lb_cx, lb_cy, tilt - 32)
    c.fill_ellipse(hi_lx, hi_ly, 14, 6.5, gold_hi, angle_deg=tilt - 32)
    c.stroke_polyline(l_bell, 5.2, INK, closed=True)
    for r_ring, w_ring in [(48, 4.4), (62, 3.6), (76, 2.8)]:
        c.stroke_tapered(arc_pts(lb_cx - 6, lb_cy - 8, r_ring, r_ring * 0.88, 175, 290, steps=14), w_ring, 1.5, INK)

    # Center striker hammer blurring back-and-forth at blurred speed!
    h_base = rot_pt(cx, cy - 78, cx, cy, tilt)
    h_ghost1 = rot_pt(cx - 20, cy - 118, cx, cy, tilt)
    h_ghost2 = rot_pt(cx + 16, cy - 116, cx, cy, tilt)
    h_main = rot_pt(cx - 2, cy - 122, cx, cy, tilt)
    c.stroke_segment(h_base[0], h_base[1], h_ghost1[0], h_ghost1[1], 3.8, (130, 126, 136), alpha=130)
    c.fill_circle(h_ghost1[0], h_ghost1[1], 8.5, gold_dark, alpha=130)
    c.stroke_segment(h_base[0], h_base[1], h_ghost2[0], h_ghost2[1], 3.8, (130, 126, 136), alpha=130)
    c.fill_circle(h_ghost2[0], h_ghost2[1], 8.5, gold_dark, alpha=130)
    c.stroke_segment(h_base[0], h_base[1], h_main[0], h_main[1], 5.5, INK)
    c.draw_ellipse(h_main[0], h_main[1], 9.5, 9.5, gold_main, INK, 4.2)
    c.stroke_tapered(arc_pts(h_main[0], h_main[1], 26, 12, 185, 355, angle_deg=tilt, steps=12), 3.6, 1.5, INK)

    # Right bell: DENTED dome popped UP-RIGHT on a bent boing-spring (100% clear above megaphone!)
    post_r0 = rot_pt(cx + 38, cy - 66, cx, cy, tilt)
    spring = [
        post_r0,
        (post_r0[0] + 6, post_r0[1] - 14),
        (post_r0[0] - 2, post_r0[1] - 24),
        (post_r0[0] + 12, post_r0[1] - 36),
        (post_r0[0] + 4, post_r0[1] - 46),
        (post_r0[0] + 20, post_r0[1] - 54),
    ]
    c.stroke_polyline(spring, 4.2, INK)
    rb_cx, rb_cy = post_r0[0] + 32, post_r0[1] - 58
    rb_ang = 32.0
    dented_dome = []
    for i in range(25):
        deg = 180.0 + 180.0 * (i / 24.0)
        rad_scale = 1.0
        if 246 <= deg <= 306:
            dent_t = 1.0 - abs(deg - 276.0) / 30.0
            rad_scale = 1.0 - 0.50 * dent_t
        rad = math.radians(deg)
        px = 37.0 * rad_scale * math.cos(rad)
        py = 31.0 * rad_scale * math.sin(rad)
        dented_dome.append(rot_pt(rb_cx + px, rb_cy + py, rb_cx, rb_cy, rb_ang))
    c.draw_ellipse(rb_cx, rb_cy, 37, 7, gold_dark, INK, 4.4, angle_deg=rb_ang)
    c.fill_poly(dented_dome, gold_main)
    c.stroke_polyline(dented_dome, 5.2, INK, closed=True)
    cr0 = rot_pt(rb_cx + 3, rb_cy - 14, rb_cx, rb_cy, rb_ang)
    cr1 = rot_pt(rb_cx + 9, rb_cy - 3, rb_cx, rb_cy, rb_ang)
    c.stroke_segment(cr0[0], cr0[1], cr1[0], cr1[1], 3.0, INK)

    # Outer shoulder sockets seated cleanly on the outer rim of the clock body
    sh_top = rot_pt(cx + 71, cy - 26, cx, cy, tilt)
    sh_low = rot_pt(cx + 74, cy + 16, cx, cy, tilt)
    c.draw_ellipse(sh_top[0], sh_top[1], 10, 10, gold_dark, INK, 4.2)
    c.draw_ellipse(sh_low[0], sh_low[1], 10, 10, gold_dark, INK, 4.2)

    # Clock outer crimson metal body (squash-stretched & tilted 18 deg)
    red_main = (226, 44, 56)
    red_shade = (168, 22, 34)
    red_hi = (255, 118, 124)
    body_pts = ellipse_pts(cx, cy, 76, 81, angle_deg=tilt, steps=68)
    body_clip = c._poly_spans(body_pts)
    c.fill_poly(body_pts, red_main)
    c.fill_ellipse(cx - 18, cy + 16, 74, 78, red_shade, angle_deg=tilt, clip_map=body_clip)
    c.fill_ellipse(cx + 10, cy - 8, 68, 72, red_main, angle_deg=tilt, clip_map=body_clip)
    hi_bx, hi_by = rot_pt(cx - 32, cy - 50, cx, cy, tilt)
    c.fill_ellipse(hi_bx, hi_by, 19, 9, red_hi, angle_deg=tilt - 38, clip_map=body_clip)
    c.stroke_polyline(body_pts, 6.2, INK, closed=True)

    # Off-white clock face dial
    fx, fy = rot_pt(cx + 5, cy + 1, cx, cy, tilt)
    dial_pts = ellipse_pts(fx, fy, 60, 64, angle_deg=tilt, steps=64)
    c.fill_poly(dial_pts, (253, 249, 238))
    c.stroke_polyline(dial_pts, 4.6, INK, closed=True)

    # STRICTLY RADIAL TICK MARKS ONLY — ZERO NUMERALS/LETTERS!
    for i in range(12):
        rad = math.radians(i * 30.0)
        r_out_x, r_out_y = 54.0, 58.0
        r_in_x = 43.0 if i % 3 == 0 else 48.0
        r_in_y = 46.5 if i % 3 == 0 else 51.5
        p0 = rot_pt(fx + r_in_x * math.cos(rad), fy + r_in_y * math.sin(rad), fx, fy, tilt)
        p1 = rot_pt(fx + r_out_x * math.cos(rad), fy + r_out_y * math.sin(rad), fx, fy, tilt)
        c.stroke_segment(p0[0], p0[1], p1[0], p1[1], 4.2 if i % 3 == 0 else 2.6, INK)

    # Subtle bent clock hands behind facial expression
    ch0 = rot_pt(fx, fy - 2, fx, fy, tilt)
    ch1 = rot_pt(fx - 26, fy - 28, fx, fy, tilt)
    ch2 = rot_pt(fx + 30, fy - 24, fx, fy, tilt)
    c.stroke_segment(ch0[0], ch0[1], ch1[0], ch1[1], 4.0, (134, 130, 142))
    c.stroke_segment(ch0[0], ch0[1], ch2[0], ch2[1], 3.2, (134, 130, 142))

    # TOTAL MELTDOWN FACIAL EXPRESSION (crisp, clean eye-bags tucked right under eyes!)
    el_x, el_y = rot_pt(fx - 19, fy - 16, fx, fy, tilt)
    er_x, er_y = rot_pt(fx + 20, fy - 17, fx, fy, tilt)

    # Clean crescent purple under-eye bags (no spilling between eyes!)
    for ex, ey, erx, ery in [(el_x, el_y, 15, 18), (er_x, er_y, 18, 21)]:
        bag_crescent = (
            arc_pts(ex, ey + 5, erx + 1, ery - 2, 22, 158, angle_deg=tilt, steps=14)
            + list(reversed(arc_pts(ex, ey + 1, erx, ery - 2, 22, 158, angle_deg=tilt, steps=14)))
        )
        c.fill_poly(bag_crescent, (158, 122, 166))
        c.stroke_polyline(arc_pts(ex, ey + 6, erx, ery - 3, 25, 155, angle_deg=tilt, steps=14), 3.4, (108, 72, 116))

    # Huge mismatched bloodshot panic eyes!
    c.draw_ellipse(el_x, el_y, 15, 18, (255, 255, 255), INK, 4.4, angle_deg=tilt - 6)
    c.draw_ellipse(er_x, er_y, 18, 21, (255, 255, 255), INK, 4.4, angle_deg=tilt + 6)
    # Bloodshot red capillaries
    c.stroke_segment(el_x - 11, el_y - 3, el_x - 6, el_y - 1, 1.8, (226, 48, 56))
    c.stroke_segment(el_x - 10, el_y + 4, el_x - 5, el_y + 2, 1.6, (226, 48, 56))
    c.stroke_segment(er_x + 14, er_y - 4, er_x + 8, er_y - 2, 1.8, (226, 48, 56))
    c.stroke_segment(er_x + 13, er_y + 5, er_x + 8, er_y + 3, 1.6, (226, 48, 56))

    # Pinpoint manic pupils locked onto the sleeping cat
    pl_x, pl_y = rot_pt(fx - 13, fy - 15, fx, fy, tilt)
    pr_x, pr_y = rot_pt(fx + 26, fy - 16, fx, fy, tilt)
    c.fill_circle(pl_x, pl_y, 4.6, INK)
    c.fill_circle(pr_x, pr_y, 5.4, INK)
    c.fill_circle(pl_x - 1.5, pl_y - 1.5, 1.6, (255, 255, 255))
    c.fill_circle(pr_x - 1.6, pr_y - 1.8, 1.8, (255, 255, 255))

    # Desperate furrowed eyebrows
    b_l0, b_l1 = rot_pt(fx - 36, fy - 24, fx, fy, tilt), rot_pt(fx - 6, fy - 37, fx, fy, tilt)
    b_r0, b_r1 = rot_pt(fx + 38, fy - 26, fx, fy, tilt), rot_pt(fx + 6, fy - 39, fx, fy, tilt)
    c.stroke_tapered([b_l0, b_l1], 5.8, 3.8, INK)
    c.stroke_tapered([b_r0, b_r1], 5.8, 3.8, INK)

    # Wide-open shouting cartoon mouth with crisp teeth & quivering tongue!
    raw_mouth = (
        Path(fx - 19, fy + 15)
        .cubic_to(fx - 8, fy + 3, fx + 24, fy + 3, fx + 33, fy + 16)
        .cubic_to(fx + 39, fy + 36, fx + 18, fy + 48, fx + 2, fy + 46)
        .cubic_to(fx - 18, fy + 44, fx - 26, fy + 28, fx - 19, fy + 15)
        .pts
    )
    mouth = rot_pts(raw_mouth, fx, fy, tilt)
    mouth_clip = c._poly_spans(mouth)
    c.fill_poly(mouth, (88, 14, 26))
    top_teeth = rot_pts([(fx - 20, fy + 2), (fx + 32, fy + 2), (fx + 29, fy + 17), (fx - 17, fy + 17)], fx, fy, tilt)
    c.fill_poly(top_teeth, (255, 252, 246), clip_map=mouth_clip)
    c.stroke_segment(
        *rot_pt(fx - 18, fy + 17, fx, fy, tilt),
        *rot_pt(fx + 30, fy + 17, fx, fy, tilt),
        2.6, INK, clip_map=mouth_clip
    )
    for tx_off in (-5, 7, 19):
        t0 = rot_pt(fx + tx_off, fy + 4, fx, fy, tilt)
        t1 = rot_pt(fx + tx_off, fy + 17, fx, fy, tilt)
        c.stroke_segment(t0[0], t0[1], t1[0], t1[1], 2.0, INK, clip_map=mouth_clip)
    tng_x, tng_y = rot_pt(fx + 6, fy + 38, fx, fy, tilt)
    c.fill_ellipse(tng_x, tng_y, 18, 10, (242, 108, 128), angle_deg=tilt, clip_map=mouth_clip)
    c.stroke_polyline(mouth, 4.6, INK, closed=True)

    # Flying blue sweat drops flinging into clean open background space!
    sweat_drops = [
        (100, 422, -42, 1.15),
        (78, 474, -66, 0.95),
        (120, 380, -24, 0.9),
        (234, 326, 22, 1.0),
        (312, 324, 54, 0.88),
    ]
    for sx, sy, sang, sc in sweat_drops:
        drop = (
            Path(0, -17 * sc)
            .cubic_to(9 * sc, -4 * sc, 10 * sc, 10 * sc, 0, 12 * sc)
            .cubic_to(-10 * sc, 10 * sc, -9 * sc, -4 * sc, 0, -17 * sc)
            .pts
        )
        drop = [rot_pt(sx + px, sy + py, sx, sy, sang) for px, py in drop]
        c.draw_shape(drop, (112, 214, 255), INK, 3.4)
        c.fill_circle(sx - 1.5, sy + 2.5, 2.8 * sc, (232, 250, 255))

    # 3. Upper Arm (from outer rim socket) thrusting the MEGAPHONE toward the cat!
    arm_up = Path(sh_top[0], sh_top[1]).quad_to(296, 444, 314, 448, steps=12).pts
    c.stroke_polyline(arm_up, 7.5, INK)
    c.draw_shape([(324, 452), (338, 454), (332, 484), (318, 482)], (104, 110, 124), INK, 4.4)
    # Megaphone cone (cleanly separated below the dented right bell!)
    mega = [(306, 440), (396, 396), (402, 478), (308, 456)]
    mega_clip = c._poly_spans(mega)
    c.fill_poly(mega, gold_main)
    c.fill_poly([(306, 448), (402, 452), (402, 480), (306, 460)], gold_dark, alpha=130, clip_map=mega_clip)
    c.fill_poly([(350, 412), (380, 398), (386, 476), (354, 470)], red_main, clip_map=mega_clip)
    c.stroke_polyline(mega, 5.4, INK, closed=True)
    c.draw_ellipse(399, 437, 10, 41, gold_hi, INK, 5.0, angle_deg=-4)
    c.fill_ellipse(397, 437, 5, 27, (148, 32, 40), angle_deg=-4)
    c.draw_ellipse(316, 451, 13, 11, (254, 250, 242), INK, 4.2)

    # Loud comic SOUND-WAVE ARCS blasting out of megaphone & bouncing off cat's plush earmuff!
    for rad, w_arc, col in [
        (24, 5.8, (255, 92, 52)),
        (42, 5.0, (255, 138, 46)),
        (58, 4.2, (255, 182, 56)),
    ]:
        pts = arc_pts(402, 436, rad * 0.56, rad * 0.96, -54, 52, steps=18)
        c.stroke_tapered(pts, w_arc, w_arc * 0.55, col)
    c.stroke_tapered([(454, 404), (440, 388)], 3.8, 1.4, (255, 152, 52))
    c.stroke_tapered([(456, 450), (442, 466)], 3.8, 1.4, (255, 152, 52))

    # 4. Lower Arm (curved rubber-hose elbow from outer rim socket) TICKLING cat's hind foot with FEATHER!
    arm_low = Path(sh_low[0], sh_low[1]).cubic_to(294, 554, 334, 583, 368, 583, steps=16).pts
    c.stroke_polyline(arm_low, 7.5, INK)
    # Rapid tickle motion arcs around gloved hand
    c.stroke_tapered(arc_pts(370, 583, 21, 23, 120, 245, steps=10), 3.0, 1.2, INK)

    # Back of gloved hand palm
    c.draw_ellipse(370, 584, 12, 10, (254, 250, 242), INK, 4.2, angle_deg=-8)

    # Curved central quill shaft (rachis) extending clearly BEHIND/INTO the gripping hand and out to the tip!
    quill_curve = Path(347, 596).cubic_to(376, 581, 424, 565, 482, 569, steps=30).pts
    # Exposed hollow quill stem passing through the hand (from butt end 347,596 to vane base 391,577)
    quill_base = quill_curve[:11]
    c.stroke_tapered(quill_base, 7.6, 5.8, INK)
    c.stroke_tapered(quill_base, 3.4, 2.2, (252, 248, 236))

    # Gripping gloved fingers curled OVER the quill shaft so it clearly sits inside the hand!
    c.draw_ellipse(373, 579, 6.5, 5.0, (254, 250, 242), INK, 3.4, angle_deg=25)
    c.draw_ellipse(379, 583, 6.0, 4.6, (254, 250, 242), INK, 3.4, angle_deg=20)

    # Iconic slightly-curved feather vane with soft downy base tufts, diagonal V-notches, & tip touching cat's paw!
    feather_upper = (
        Path(390, 578)
        # Soft downy base barb tuft 1
        .cubic_to(393, 569, 398, 562, 405, 559)
        .line_to(402, 568)
        # Fluffy arch up along main upper vane
        .cubic_to(407, 557, 416, 550, 427, 548)
        # Prominent diagonal feather barb V-notch 1 (angled backward toward shaft!)
        .line_to(421, 562)
        .line_to(433, 548)
        # Middle upper barb section
        .cubic_to(443, 547, 451, 549, 458, 551)
        # Prominent diagonal V-notch 2
        .line_to(452, 562)
        .line_to(463, 553)
        # Graceful curved taper out to soft tip touching the cat's upturned hind paw at (483, 569)!
        .cubic_to(473, 556, 479, 562, 483, 569)
        .pts
    )
    feather_lower = (
        Path(483, 569)
        # Lower barb edge curving back from tip
        .cubic_to(476, 579, 465, 585, 452, 587)
        # Lower diagonal V-notch 1 (angled back toward shaft!)
        .line_to(447, 575)
        .line_to(444, 588)
        # Middle lower barb belly
        .cubic_to(433, 590, 423, 590, 415, 589)
        # Lower diagonal V-notch 2 (soft downy split near base)
        .line_to(411, 579)
        .line_to(407, 589)
        # Soft downy base taper back onto quill
        .cubic_to(398, 588, 393, 583, 390, 578)
        .pts
    )
    feather_outline = feather_upper + feather_lower[1:]
    vane_shaft = quill_curve[9:]

    # Two-tone feather shading split cleanly along the curved central quill shaft
    upper_half = feather_upper + list(reversed(vane_shaft))
    lower_half = vane_shaft + feather_lower[1:]
    feather_clip = c._poly_spans(feather_outline)
    c.fill_poly(feather_outline, (255, 253, 248))
    c.fill_poly(lower_half, (214, 233, 248), clip_map=feather_clip)
    c.fill_poly(upper_half, (255, 253, 248), clip_map=feather_clip)

    # Fine diagonal feather barb texture lines radiating forward from central shaft
    for bx0, by0, bx1, by1 in [
        (408, 573, 418, 553),
        (425, 570, 441, 550),
        (440, 568, 454, 552),
        (456, 568, 470, 557),
        (404, 576, 421, 587),
        (423, 572, 439, 586),
        (444, 570, 462, 582),
    ]:
        c.stroke_tapered([(bx0, by0), (bx1, by1)], 1.9, 1.0, (166, 192, 214), clip_map=feather_clip)

    # Crisp outer feather outline
    c.stroke_polyline(feather_outline, 3.6, INK, closed=True)

    # Central curved quill shaft (rachis) running visibly down the middle of the feather vane toward tip
    c.stroke_tapered(vane_shaft, 4.0, 1.4, (62, 70, 86))
    c.stroke_tapered(vane_shaft[:-2], 2.0, 0.8, (255, 252, 244))

    # Little tickle wiggle lines right where the feather tip touches the unbothered paw
    c.stroke_tapered(arc_pts(482, 582, 14, 9, 20, 150, steps=10), 2.8, 1.3, INK)
    c.stroke_tapered(arc_pts(485, 591, 20, 11, 25, 145, steps=10), 2.3, 1.1, INK)


def draw_failed_props(c: Canvas):
    # Cleanly spaced across the foreground floorboards, crisp silhouettes, ZERO text!

    # 1. Tipped Galvanized Water Bucket + Glossy Spilled Puddle (bottom-left)
    puddle = (
        Path(126, 932)
        .cubic_to(170, 904, 274, 904, 308, 930)
        .cubic_to(340, 954, 290, 988, 232, 984)
        .cubic_to(176, 980, 150, 998, 110, 976)
        .cubic_to(80, 960, 92, 944, 126, 932)
        .pts
    )
    c.fill_poly(puddle, (98, 196, 244), alpha=225)
    c.fill_ellipse(216, 938, 54, 13, (218, 248, 255), alpha=190)
    c.fill_ellipse(152, 962, 22, 6, (218, 248, 255), alpha=160)
    c.stroke_polyline(puddle, 4.2, (38, 104, 148), closed=True)
    c.draw_ellipse(336, 958, 13, 6.5, (98, 196, 244), (38, 104, 148), 3.4)
    c.draw_ellipse(360, 946, 7, 4, (98, 196, 244), (38, 104, 148), 2.8)

    c.draw_soft_shadow(96, 936, 66, 20, max_alpha=85, layers=5)
    c.draw_ellipse(44, 906, 12, 32, (132, 148, 166), INK, 4.8, angle_deg=-6)
    bucket_body = [(44, 874), (138, 860), (148, 946), (48, 938)]
    b_clip = c._poly_spans(bucket_body)
    c.fill_poly(bucket_body, (172, 186, 204))
    c.fill_poly([(44, 908), (148, 912), (148, 948), (44, 942)], (134, 148, 168), clip_map=b_clip)
    c.fill_poly([(48, 882), (138, 870), (139, 882), (48, 892)], (214, 226, 238), clip_map=b_clip)
    c.stroke_polyline(arc_pts(88, 903, 11, 36, 95, 265, angle_deg=-6, steps=14), 3.6, (104, 118, 136))
    c.stroke_polyline(bucket_body, 5.0, INK, closed=True)
    c.draw_ellipse(143, 903, 17, 43, (84, 98, 116), INK, 5.0, angle_deg=-7)
    c.fill_ellipse(146, 926, 12, 14, (98, 196, 244))
    c.stroke_polyline(arc_pts(150, 924, 38, 24, -45, 120, steps=18), 4.0, INK)

    # 2. Snapped-in-Half Heavy Mallet / Hammer (center-left floor)
    c.draw_soft_shadow(442, 924, 86, 18, max_alpha=78, layers=5)
    m_cx, m_cy, m_ang = 386, 910, -14.0
    m_head = rot_pts(rounded_rect_pts(m_cx - 34, m_cy - 28, m_cx + 34, m_cy + 28, 10), m_cx, m_cy, m_ang)
    c.fill_poly(m_head, (118, 126, 142))
    m_hi = rot_pts(rounded_rect_pts(m_cx - 28, m_cy - 22, m_cx + 28, m_cy - 8, 5), m_cx, m_cy, m_ang)
    c.fill_poly(m_hi, (168, 176, 192))
    c.stroke_polyline(m_head, 5.2, INK, closed=True)
    stub1 = rot_pts(
        [(m_cx + 34, m_cy - 9), (m_cx + 80, m_cy - 9), (m_cx + 70, m_cy), (m_cx + 84, m_cy + 9), (m_cx + 34, m_cy + 9)],
        m_cx, m_cy, m_ang
    )
    c.draw_shape(stub1, (210, 146, 82), INK, 4.6)
    stub2 = [
        (476, 914), (490, 920), (480, 930),
        (542, 948), (548, 930), (494, 912),
    ]
    c.draw_shape(stub2, (210, 146, 82), INK, 4.6)

    # 3. Spilled Empty Ceramic Coffee Mug (center-right floor, zero logos/text!)
    c.draw_soft_shadow(626, 892, 56, 15, max_alpha=76, layers=5)
    c.fill_ellipse(560, 898, 32, 12, (72, 40, 24))
    c.fill_ellipse(554, 895, 14, 4, (124, 80, 54), alpha=160)
    c.stroke_polyline(ellipse_pts(560, 898, 32, 12, steps=32), 3.4, INK, closed=True)
    c.stroke_polyline(arc_pts(636, 846, 17, 16, 180, 365, steps=16), 9.5, INK)
    c.stroke_polyline(arc_pts(636, 846, 17, 16, 180, 365, steps=16), 4.8, (248, 242, 228))
    mug = rounded_rect_pts(590, 850, 664, 902, 11)
    mug_clip = c._poly_spans(mug)
    c.fill_poly(mug, (250, 244, 230))
    c.fill_poly([(590, 882), (664, 882), (664, 904), (590, 904)], (222, 212, 194), clip_map=mug_clip)
    c.fill_poly([(634, 850), (648, 850), (648, 902), (634, 902)], (222, 92, 72), clip_map=mug_clip)
    c.stroke_polyline(mug, 4.8, INK, closed=True)
    c.draw_ellipse(592, 876, 12, 25, (86, 52, 36), INK, 4.6)

    # 4. Second Tiny Backup Alarm Clock — Total Casualty Passed Out Cold on the Floor!
    bx, by = 812, 922
    c.draw_soft_shadow(bx, by + 28, 70, 18, max_alpha=86, layers=6)

    # Limp rubber-hose legs & arms splayed flat in utter defeat
    c.stroke_polyline([(bx - 24, by + 28), (bx - 48, by + 40)], 5.5, INK)
    c.draw_ellipse(bx - 52, by + 40, 10, 5.5, (234, 184, 56), INK, 3.4, angle_deg=15)
    c.stroke_polyline([(bx + 18, by + 30), (bx + 44, by + 42)], 5.5, INK)
    c.draw_ellipse(bx + 48, by + 42, 10, 5.5, (234, 184, 56), INK, 3.4, angle_deg=-15)
    c.stroke_polyline([(bx - 38, by + 10), (bx - 66, by + 22)], 5.0, INK)
    c.draw_ellipse(bx - 69, by + 23, 8, 6.5, (252, 248, 240), INK, 3.2)
    c.stroke_polyline([(bx + 36, by + 14), (bx + 62, by + 24)], 5.0, INK)
    c.draw_ellipse(bx + 65, by + 25, 8, 6.5, (252, 248, 240), INK, 3.2)

    # Unwound brass wind-up key sticking out sideways
    c.stroke_segment(bx + 36, by - 8, bx + 58, by - 16, 4.8, INK)
    c.draw_ellipse(bx + 64, by - 23, 9, 6.5, (236, 186, 56), INK, 3.6, angle_deg=22)
    c.draw_ellipse(bx + 66, by - 10, 9, 6.5, (236, 186, 56), INK, 3.6, angle_deg=-18)

    # Bent limp center striker + tiny twin brass bells slumped crookedly
    c.stroke_polyline([(bx - 2, by - 36), (bx + 2, by - 50), (bx + 12, by - 52)], 3.8, INK)
    c.draw_ellipse(bx + 14, by - 52, 5.5, 5.5, (236, 186, 56), INK, 3.0)
    c.draw_ellipse(bx - 30, by - 34, 17, 11, (236, 186, 56), INK, 4.2, angle_deg=-28)
    c.draw_ellipse(bx + 18, by - 35, 17, 11, (236, 186, 56), INK, 4.2, angle_deg=26)

    # Mini teal-mint clock body slumped askew
    c.draw_ellipse(bx, by, 44, 38, (58, 170, 158), INK, 5.2, angle_deg=14)
    c.draw_ellipse(bx - 3, by + 2, 33, 28, (252, 248, 236), INK, 4.0, angle_deg=14)

    # Tiny round dot/tick markers ONLY around mini dial (zero numerals!)
    for i in range(8):
        a = math.radians(i * 45)
        c.fill_circle(bx - 3 + math.cos(a) * 23, by + 2 + math.sin(a) * 19, 2.0, INK)

    # Exhausted eye-bags + closed curved eyes + pink tongue flopped into tiny drool spot!
    c.stroke_polyline(arc_pts(bx - 13, by, 8, 6, 20, 160, steps=10), 2.6, (132, 98, 138))
    c.stroke_polyline(arc_pts(bx + 7, by + 1, 8, 6, 20, 160, steps=10), 2.6, (132, 98, 138))
    c.stroke_polyline(arc_pts(bx - 13, by - 3, 8, 5.5, 15, 165, steps=10), 3.4, INK)
    c.stroke_polyline(arc_pts(bx + 7, by - 2, 8, 5.5, 15, 165, steps=10), 3.4, INK)
    c.fill_ellipse(bx - 3, by + 35, 10, 3.5, (168, 224, 246), alpha=165)
    c.draw_ellipse(bx - 3, by + 13, 8, 5, (92, 20, 32), INK, 3.0)
    tongue = (
        Path(bx - 9, by + 13)
        .line_to(bx + 3, by + 13)
        .cubic_to(bx + 4, by + 32, bx - 10, by + 32, bx - 9, by + 13)
        .pts
    )
    c.draw_shape(tongue, (246, 118, 138), INK, 3.2)
    c.stroke_segment(bx - 3, by + 15, bx - 3, by + 25, 2.0, (194, 70, 92))

    # Tiny glossy sleep bubbles floating above the passed-out mini clock (NO "Zzz" letters!)
    for sbx, sby, sbr in [(bx - 20, by - 58, 7.5), (bx - 10, by - 82, 14.0)]:
        c.fill_circle(sbx, sby, sbr, (210, 244, 255), alpha=135)
        c.stroke_polyline(ellipse_pts(sbx, sby, sbr, sbr, steps=28), 2.8, (62, 126, 166), closed=True)
        c.fill_circle(sbx - sbr * 0.35, sby - sbr * 0.35, max(2.0, sbr * 0.22), (255, 255, 255))


def main():
    out_dir = os.environ.get("MAKEFUN_OUTPUT_DIR", "/output")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "entry.png")

    canvas = Canvas(W, H, SS)
    draw_background(canvas)
    draw_bed_and_pillow(canvas)
    draw_sleeping_cat(canvas)
    draw_stool_and_alarm_clock(canvas)
    draw_failed_props(canvas)
    canvas.save_png(out_path)


if __name__ == "__main__":
    main()

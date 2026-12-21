import os

_GT = bytearray(b'\x01' * 256)
_GT[35] = 0
_GT[10] = 0
_GT = bytes(_GT)

_BT = bytearray(b'1' * 256)
_BT[35] = 48
_BT[10] = 48
_BT = bytes(_BT)

_O32 = b'\x01' * 32
_Z32 = b'\x00' * 32
_B28 = None


def _bibfs_cells(grid, w, qa, qb, dist):
    o32, z32 = _O32, _Z32
    lg = w + 32
    w31, w32, w33 = 31 * w, 32 * w, 33 * w
    me, ot = 2, 3

    while qa and qb:
        if len(qa) > len(qb):
            qa, qb = qb, qa
            me, ot = ot, me

        if len(qa) == 1:
            u = qa[0]
            pd = 0
            while True:
                grid[u] = 0
                dist += 1
                nxt = cnt = 0
                v = u + 1; g = grid[v]
                if g:
                    if g == 1: grid[v] = me; nxt = v; cnt = 1
                    elif g == ot: return dist
                v = u - 1; g = grid[v]
                if g:
                    if g == 1:
                        grid[v] = me
                        if cnt: qa = [nxt, v]; cnt = 2
                        else: nxt = v; cnt = 1
                    elif g == ot: return dist
                v = u + w; g = grid[v]
                if g:
                    if g == 1:
                        grid[v] = me
                        if cnt == 0: nxt = v; cnt = 1
                        elif cnt == 1: qa = [nxt, v]; cnt = 2
                        else: qa.append(v)
                    elif g == ot: return dist
                v = u - w; g = grid[v]
                if g:
                    if g == 1:
                        grid[v] = me
                        if cnt == 0: nxt = v; cnt = 1
                        elif cnt == 1: qa = [nxt, v]; cnt = 2
                        else: qa.append(v)
                    elif g == ot: return dist
                if cnt == 1:
                    d = nxt - u
                    u = nxt
                    if d == pd:
                        if d == 1:
                            while grid[u + 1:u + 33] == o32 and grid[u - w:u - w + 32] == z32 and grid[u + w:u + w + 32] == z32:
                                grid[u:u + 32] = z32; u += 32; grid[u] = me; dist += 32
                        elif d == -1:
                            while u >= lg and grid[u - 32:u] == o32 and grid[u - w - 31:u - w + 1] == z32 and grid[u + w - 31:u + w + 1] == z32:
                                grid[u - 31:u + 1] = z32; u -= 32; grid[u] = me; dist += 32
                        elif d == w:
                            while grid[u + w:u + w33:w] == o32 and grid[u - 1:u + w32 - 1:w] == z32 and grid[u + 1:u + w32 + 1:w] == z32:
                                grid[u:u + w32:w] = z32; u += w32; grid[u] = me; dist += 32
                        elif d == -w:
                            while u >= w33 and grid[u - w32:u:w] == o32 and grid[u - w31 - 1:u:w] == z32 and grid[u - w31 + 1:u + 2:w] == z32:
                                grid[u - w31:u + 1:w] = z32; u -= w32; grid[u] = me; dist += 32
                    else:
                        pd = d
                elif cnt == 0:
                    return -1
                else:
                    break
            continue

        dist += 1
        nq = []
        ap = nq.append
        for u in qa:
            grid[u] = 0
            v = u + 1; g = grid[v]
            if g:
                if g == 1: grid[v] = me; ap(v)
                elif g == ot: return dist
            v = u - 1; g = grid[v]
            if g:
                if g == 1: grid[v] = me; ap(v)
                elif g == ot: return dist
            v = u + w; g = grid[v]
            if g:
                if g == 1: grid[v] = me; ap(v)
                elif g == ot: return dist
            v = u - w; g = grid[v]
            if g:
                if g == 1: grid[v] = me; ap(v)
                elif g == ot: return dist
        qa = nq
    return -1


def _probe_end(grid, w, eu, su, max_cells=512):
    grid[eu] = 0
    seen = [eu]
    s_ap = seen.append
    q = [eu]
    dist = 0
    while q:
        dist += 1
        nq = []
        ap = nq.append
        for u in q:
            for v in (u + 1, u - 1, u + w, u - w):
                if grid[v]:
                    if v == su:
                        return dist
                    grid[v] = 0; ap(v); s_ap(v)
        if len(seen) >= max_cells:
            for u in seen:
                grid[u] = 1
            return None
        q = nq
    return -1


def _astar_2bucket(grid, w, su, eu, er, ec, mdist, k_limit, node_limit):
    er_lo = (er + 1) * w
    er_hi = er_lo + w
    grid[su] = 0
    cur = [su]
    nxt = []
    k = 0
    expanded = 0

    while cur:
        cpop = cur.pop
        cap = cur.append
        nap = nxt.append
        while cur:
            u = cpop()
            expanded += 1
            col = u % w
            v = u + 1; g = grid[v]
            if g:
                if col < ec:
                    if v == eu: return mdist + (k << 1)
                    grid[v] = 0; cap(v)
                elif g == 1: grid[v] = 2; nap(v)
            v = u - 1; g = grid[v]
            if g:
                if col > ec:
                    if v == eu: return mdist + (k << 1)
                    grid[v] = 0; cap(v)
                elif g == 1: grid[v] = 2; nap(v)
            v = u + w; g = grid[v]
            if g:
                if u < er_lo:
                    if v == eu: return mdist + (k << 1)
                    grid[v] = 0; cap(v)
                elif g == 1: grid[v] = 2; nap(v)
            v = u - w; g = grid[v]
            if g:
                if u >= er_hi:
                    if v == eu: return mdist + (k << 1)
                    grid[v] = 0; cap(v)
                elif g == 1: grid[v] = 2; nap(v)

            if not cur:
                break

            u = cpop()
            expanded += 1
            col = u % w
            v = u + w; g = grid[v]
            if g:
                if u < er_lo:
                    if v == eu: return mdist + (k << 1)
                    grid[v] = 0; cap(v)
                elif g == 1: grid[v] = 2; nap(v)
            v = u - w; g = grid[v]
            if g:
                if u >= er_hi:
                    if v == eu: return mdist + (k << 1)
                    grid[v] = 0; cap(v)
                elif g == 1: grid[v] = 2; nap(v)
            v = u + 1; g = grid[v]
            if g:
                if col < ec:
                    if v == eu: return mdist + (k << 1)
                    grid[v] = 0; cap(v)
                elif g == 1: grid[v] = 2; nap(v)
            v = u - 1; g = grid[v]
            if g:
                if col > ec:
                    if v == eu: return mdist + (k << 1)
                    grid[v] = 0; cap(v)
                elif g == 1: grid[v] = 2; nap(v)

            if expanded >= node_limit:
                return None

        if not nxt:
            return -1
        k += 1
        if k > k_limit:
            return None
        cur = []
        cap = cur.append
        for u in nxt:
            if grid[u]:
                grid[u] = 0
                cap(u)
        nxt = []
    return -1


def _bitset_bfs(chunk, total, w, s, e):
    global _B28
    open_mask = int(chunk.translate(_BT), 2)
    f = 1 << (total - 1 - s)
    target = 1 << (total - 1 - e)
    unvisited = open_mask ^ f
    dist = 0
    narrow_lim = total // 10000
    if narrow_lim < 16:
        narrow_lim = 16
    narrow_streak = 0

    while f:
        dist += 1
        f = ((f << 1) | (f >> 1) | (f << w) | (f >> w)) & unvisited
        if f & target:
            return dist
        unvisited ^= f

        if (dist & 63) == 0 and f:
            if f.bit_count() <= narrow_lim:
                narrow_streak += 1
                if narrow_streak >= 2:
                    if _B28 is None:
                        _B28 = tuple(bytes((v >> sh) & 1 for sh in (7, 6, 5, 4, 3, 2, 1, 0)) for v in range(256))
                    nbytes = (total + 7) >> 3
                    raw = unvisited.to_bytes(nbytes, 'big')
                    pad_bits = (nbytes << 3) - total
                    expanded = b''.join(map(_B28.__getitem__, raw))
                    grid = bytearray(w)
                    grid += expanded[pad_bits:] if pad_bits else expanded
                    grid += bytes(w + 1)

                    base = w + total
                    q = []
                    q_ap = q.append
                    bits = f
                    while bits:
                        lsb = bits & -bits
                        q_ap(base - lsb.bit_length())
                        bits ^= lsb
                    eu = w + e
                    while q:
                        dist += 1
                        nq = []
                        ap = nq.append
                        for u in q:
                            v = u + 1
                            if grid[v]:
                                if v == eu: return dist
                                grid[v] = 0; ap(v)
                            v = u - 1
                            if grid[v]:
                                if v == eu: return dist
                                grid[v] = 0; ap(v)
                            v = u + w
                            if grid[v]:
                                if v == eu: return dist
                                grid[v] = 0; ap(v)
                            v = u - w
                            if grid[v]:
                                if v == eu: return dist
                                grid[v] = 0; ap(v)
                        q = nq
                    return -1
            else:
                narrow_streak = 0
    return -1


def solve_maze(chunk):
    total = len(chunk)
    c = chunk.find(10)
    if c == -1:
        s = chunk.find(83)
        e = chunk.find(69)
        lo, hi = (s, e) if s < e else (e, s)
        return -1 if 35 in chunk[lo:hi] else hi - lo

    w = c + 1
    s = chunk.find(83)
    e = chunk.find(69)

    if c == 1:
        lo, hi = (s, e) if s < e else (e, s)
        return -1 if 35 in chunk[lo:hi:2] else (hi - lo) >> 1

    sr, sc = divmod(s, w)
    er, ec = divmod(e, w)
    mdist = abs(sr - er) + abs(sc - ec)
    if mdist == 1:
        return 1

    if 35 not in chunk:
        return mdist

    if sr == er:
        lo, hi = (s, e) if s < e else (e, s)
        if 35 not in chunk[lo:hi + 1]:
            return mdist
    elif sc == ec:
        lo, hi = (s, e) if s < e else (e, s)
        if 35 not in chunk[lo:hi + 1:w]:
            return mdist
    else:
        p1 = sr * w + ec
        hlo, hhi = (s, p1) if s < p1 else (p1, s)
        if 35 not in chunk[hlo:hhi + 1]:
            vlo, vhi = (p1, e) if p1 < e else (e, p1)
            if 35 not in chunk[vlo:vhi + 1:w]:
                return mdist
        p2 = er * w + sc
        vlo, vhi = (s, p2) if s < p2 else (p2, s)
        if 35 not in chunk[vlo:vhi + 1:w]:
            hlo, hhi = (p2, e) if p2 < e else (e, p2)
            if 35 not in chunk[hlo:hhi + 1]:
                return mdist

    if (
        (sc == 0 or chunk[s - 1] == 35)
        and (sc + 1 == c or chunk[s + 1] == 35)
        and (s < w or chunk[s - w] == 35)
        and (s + w >= total or chunk[s + w] == 35)
    ):
        return -1
    if (
        (ec == 0 or chunk[e - 1] == 35)
        and (ec + 1 == c or chunk[e + 1] == 35)
        and (e < w or chunk[e - w] == 35)
        and (e + w >= total or chunk[e + w] == 35)
    ):
        return -1

    grid = bytearray(w)
    grid += chunk.translate(_GT)
    grid += bytes(w + 1)
    su = w + s
    eu = w + e

    if total < 4000:
        grid[su] = 2
        grid[eu] = 3
        return _bibfs_cells(grid, w, [su], [eu], 0)

    step = 293 if w % 293 else 283
    sample = chunk[::step]
    wall_pct = sample.count(35) * 100 // len(sample)

    if wall_pct >= 43:
        grid[su] = 2
        grid[eu] = 3
        return _bibfs_cells(grid, w, [su], [eu], 0)

    res = _probe_end(grid, w, eu, su, 512)
    if res is not None:
        return res

    if wall_pct < 25:
        res = _astar_2bucket(grid, w, su, eu, er, ec, mdist, 35, 12000)
    else:
        res = _astar_2bucket(grid, w, su, eu, er, ec, mdist, 110, 80000)
    if res is not None:
        return res

    return _bitset_bfs(chunk, total, w, s, e)


def main():
    in_dir = os.environ.get('MAKEFUN_INPUT_DIR') or '/input'
    out_dir = os.environ.get('MAKEFUN_OUTPUT_DIR') or '/output'
    in_name = next((n for n in os.listdir(in_dir) if n.endswith('.in')), None)
    if in_name is None:
        return

    with open(os.path.join(in_dir, in_name), 'rb') as f:
        data = f.read()

    if data.endswith(b'\n'):
        data = data[:-1]

    out_bytes = ('\n'.join(str(solve_maze(ch)) for ch in data.split(b'\n\n')) + '\n').encode('ascii')
    with open(os.path.join(out_dir, in_name[:-3] + '.out'), 'wb') as f:
        f.write(out_bytes)


if __name__ == '__main__':
    main()

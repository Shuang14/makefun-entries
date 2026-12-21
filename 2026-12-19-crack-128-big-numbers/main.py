import os
from math import gcd, isqrt, prod

# Sieve odd primes 3..1009 (next prime is 1013; 1013^2 = 1026169, 1013^3 = 1039509197)
_sieve = bytearray(b"\x01") * 505
for _i in range(1, 16):
    if _sieve[_i]:
        _p = (_i << 1) + 1
        _st = (_p * _p) >> 1
        _sieve[_st::_p] = bytes((504 - _st) // _p + 1)

_ODD_PRIMES = tuple((_i << 1) + 1 for _i in range(1, 505) if _sieve[_i])
_SMALL_SET = frozenset(_ODD_PRIMES)

_T_TINY = _ODD_PRIMES[:14]  # 3..47 (product < 2^59)
_P_TINY = prod(_T_TINY)

_T_Q1 = _ODD_PRIMES[14:52]
_T_Q2 = _ODD_PRIMES[52:90]
_T_Q3 = _ODD_PRIMES[90:128]
_T_Q4 = _ODD_PRIMES[128:]
_QUARTERS = (
    (prod(_T_Q1), _T_Q1),
    (prod(_T_Q2), _T_Q2),
    (prod(_T_Q3), _T_Q3),
    (prod(_T_Q4), _T_Q4),
)
_P_ALL = _P_TINY * _QUARTERS[0][0] * _QUARTERS[1][0] * _QUARTERS[2][0] * _QUARTERS[3][0]

_MR_SMALL = (7, 61)
_MR_LARGE = (325, 9375, 28178, 450775, 9780504, 1795265022)
_THIRD = 1.0 / 3.0


def _is_prime_large(n, _pow=pow, _mr_s=_MR_SMALL, _mr_l=_MR_LARGE):
    """Deterministic Miller-Rabin for odd n >= 1026169 and n < 2^64."""
    n1 = n - 1
    r = (n1 & -n1).bit_length() - 1
    d = n1 >> r

    x = _pow(2, d, n)
    if x != 1 and x != n1:
        for _ in range(r - 1):
            x = (x * x) % n
            if x == n1:
                break
        else:
            return False

    bases = _mr_s if n < 4759123141 else _mr_l
    for a in bases:
        x = _pow(a, d, n)
        if x == 1 or x == n1:
            continue
        for _ in range(r - 1):
            x = (x * x) % n
            if x == n1:
                break
        else:
            return False
    return True


def _brent_rho(n, _gcd=gcd):
    """Brent-variant Pollard Rho with half-round skip and 8-way balanced product tree."""
    # Specialized fast path for c = 1 (succeeds on >99.9% of composite inputs)
    y = 2
    g = 1
    r = 1
    q = 1
    while r < 256 and g == 1:
        x = y
        ys = y
        for _ in range(r):
            y = y * y % n + 1
            q = q * (x - y) % n
        g = _gcd(q, n)
        r <<= 1

    while g == 1:
        x = y
        # Advance first r // 2 steps without difference accumulation
        for _ in range(r >> 5):
            y = y * y % n + 1; y = y * y % n + 1; y = y * y % n + 1; y = y * y % n + 1
            y = y * y % n + 1; y = y * y % n + 1; y = y * y % n + 1; y = y * y % n + 1
            y = y * y % n + 1; y = y * y % n + 1; y = y * y % n + 1; y = y * y % n + 1
            y = y * y % n + 1; y = y * y % n + 1; y = y * y % n + 1; y = y * y % n + 1
        # Accumulate remaining r // 2 steps in 128-step GCD batches (16 * 8-step trees)
        for _ in range(r >> 8):
            ys = y
            for _ in range(16):
                y1 = y * y % n + 1; y2 = y1 * y1 % n + 1
                y3 = y2 * y2 % n + 1; y4 = y3 * y3 % n + 1
                y5 = y4 * y4 % n + 1; y6 = y5 * y5 % n + 1
                y7 = y6 * y6 % n + 1; y = y7 * y7 % n + 1
                q = q * (
                    (((x - y1) * (x - y2)) * ((x - y3) * (x - y4)))
                    * (((x - y5) * (x - y6)) * ((x - y7) * (x - y)))
                ) % n
            g = _gcd(q, n)
            if g != 1:
                break
        r <<= 1

    if g == n:
        while True:
            ys = ys * ys % n + 1
            g = _gcd(x - ys, n)
            if g > 1:
                break
    if g != n:
        return g

    # Fallback loop for c >= 2
    c = 2
    while True:
        if c == n - 2:
            c += 1
        y = 2
        g = 1
        r = 1
        q = 1
        while r < 256 and g == 1:
            x = y
            ys = y
            for _ in range(r):
                y = (y * y + c) % n
                q = q * (x - y) % n
            g = _gcd(q, n)
            r <<= 1
        while g == 1:
            x = y
            for _ in range(r >> 5):
                y = (y * y + c) % n; y = (y * y + c) % n; y = (y * y + c) % n; y = (y * y + c) % n
                y = (y * y + c) % n; y = (y * y + c) % n; y = (y * y + c) % n; y = (y * y + c) % n
                y = (y * y + c) % n; y = (y * y + c) % n; y = (y * y + c) % n; y = (y * y + c) % n
                y = (y * y + c) % n; y = (y * y + c) % n; y = (y * y + c) % n; y = (y * y + c) % n
            for _ in range(r >> 8):
                ys = y
                for _ in range(16):
                    y1 = (y * y + c) % n; y2 = (y1 * y1 + c) % n
                    y3 = (y2 * y2 + c) % n; y4 = (y3 * y3 + c) % n
                    y5 = (y4 * y4 + c) % n; y6 = (y5 * y5 + c) % n
                    y7 = (y6 * y6 + c) % n; y = (y7 * y7 + c) % n
                    q = q * (
                        (((x - y1) * (x - y2)) * ((x - y3) * (x - y4)))
                        * (((x - y5) * (x - y6)) * ((x - y7) * (x - y)))
                    ) % n
                g = _gcd(q, n)
                if g != 1:
                    break
            r <<= 1
        if g == n:
            while True:
                ys = (ys * ys + c) % n
                g = _gcd(x - ys, n)
                if g > 1:
                    break
        if g != n:
            return g
        c += 1


_CORE_CACHE = {}


def _factor_large(
    m,
    _cache=_CORE_CACHE,
    _is_p=_is_prime_large,
    _isqrt=isqrt,
    _rho=_brent_rho,
    _third=_THIRD,
):
    """Factor odd m > 1 having all prime factors >= 1013; returns sorted list of primes."""
    if m < 1026169:
        return [m]
    res = _cache.get(m)
    if res is not None:
        return res
    if _is_p(m):
        res = [m]
        _cache[m] = res
        return res

    # Perfect square and 1-step Fermat close-factor check
    s = _isqrt(m)
    if s * s == m:
        half = _factor_large(s)
        res = sorted(half + half)
        _cache[m] = res
        return res
    s1 = s + 1
    d = s1 * s1 - m
    r = _isqrt(d)
    if r * r == d:
        if m < 1039509197:
            res = [s1 - r, s1 + r]
        else:
            res = sorted(_factor_large(s1 - r) + _factor_large(s1 + r))
        _cache[m] = res
        return res

    # Exact perfect cube check (proven exact for all m < 2^62)
    rc = int(m ** _third + 0.5)
    if rc * rc * rc == m:
        third = _factor_large(rc)
        res = sorted(third * 3)
        _cache[m] = res
        return res

    g = _rho(m)
    other = m // g
    if m < 1039509197:
        res = [g, other] if g <= other else [other, g]
    else:
        res = sorted(_factor_large(g) + _factor_large(other))
    _cache[m] = res
    return res


def main():
    in_dir = os.environ.get("MAKEFUN_INPUT_DIR") or "/input"
    out_dir = os.environ.get("MAKEFUN_OUTPUT_DIR") or "/output"
    os.makedirs(out_dir, exist_ok=True)

    in_files = sorted(f for f in os.listdir(in_dir) if f.endswith(".in"))

    _gcd = gcd
    _p_all = _P_ALL
    _p_tiny = _P_TINY
    _t_tiny = _T_TINY
    _quarters = _QUARTERS
    _small_set = _SMALL_SET
    _f_large = _factor_large

    line_cache = {}

    for fname in in_files:
        in_path = os.path.join(in_dir, fname)
        with open(in_path, "rb") as f:
            data = f.read().split()

        out = []
        if data:
            n_items = int(data[0])
            out_append = out.append

            for idx in range(1, n_items + 1):
                x0 = int(data[idx])
                cached = line_cache.get(x0)
                if cached is not None:
                    out_append(cached)
                    continue

                x = x0
                factors = []
                f_append = factors.append

                # Strip powers of 2 via trailing-zero bit count
                if (x & 1) == 0:
                    tz = (x & -x).bit_length() - 1
                    if tz == 1:
                        f_append(2)
                    else:
                        factors.extend([2] * tz)
                    x >>= tz

                # Strip odd primes <= 1009 via hierarchical GCD
                if x > 1:
                    g = _gcd(x, _p_all)
                    if g > 1:
                        g0 = _gcd(g, _p_tiny)
                        if g0 > 1:
                            for p in _t_tiny:
                                if g0 % p == 0:
                                    f_append(p)
                                    x //= p
                                    while x % p == 0:
                                        f_append(p)
                                        x //= p
                                    g //= p
                                    g0 //= p
                                    if g0 == 1:
                                        break
                        if g > 1:
                            if g in _small_set:
                                f_append(g)
                                x //= g
                                while x % g == 0:
                                    f_append(g)
                                    x //= g
                            else:
                                for pq, tq in _quarters:
                                    gq = _gcd(g, pq)
                                    if gq > 1:
                                        if gq in _small_set:
                                            f_append(gq)
                                            x //= gq
                                            while x % gq == 0:
                                                f_append(gq)
                                                x //= gq
                                            g //= gq
                                        else:
                                            for p in tq:
                                                if gq % p == 0:
                                                    f_append(p)
                                                    x //= p
                                                    while x % p == 0:
                                                        f_append(p)
                                                        x //= p
                                                    g //= p
                                                    gq //= p
                                                    if gq == 1:
                                                        break
                                        if g == 1:
                                            break
                                        if g in _small_set:
                                            f_append(g)
                                            x //= g
                                            while x % g == 0:
                                                f_append(g)
                                                x //= g
                                            break

                    if x > 1:
                        if x < 1026169:
                            f_append(x)
                        else:
                            factors.extend(_f_large(x))

                line = " ".join(map(str, factors))
                line_cache[x0] = line
                out_append(line)

        out_bytes = ("\n".join(out) + "\n").encode("ascii") if out else b""
        out_path = os.path.join(out_dir, fname[:-3] + ".out")
        with open(out_path, "wb") as f:
            f.write(out_bytes)


if __name__ == "__main__":
    main()

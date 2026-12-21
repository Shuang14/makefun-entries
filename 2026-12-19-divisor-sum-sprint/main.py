import os
import sys
from math import gcd, isqrt

# ---------------------------------------------------------------- small primes
_B = 1000
_sieve = bytearray([1]) * (_B + 1)
_sieve[0] = _sieve[1] = 0
for _i in range(2, isqrt(_B) + 1):
    if _sieve[_i]:
        _sieve[_i * _i::_i] = bytearray(len(_sieve[_i * _i::_i]))
SMALL = [i for i in range(3, _B + 1) if _sieve[i]]  # odd primes <= 1000
_PRIMORIAL = 1
for _p in SMALL:
    _PRIMORIAL *= _p
# every prime factor of a number that survived trial division is > 1000,
# so anything below 1009^2 is prime.
_LIM = 1009 * 1009

_MR_SMALL = (2, 7, 61)  # deterministic for n < 4,759,123,141
_MR_BIG = (2, 325, 9375, 28178, 450775, 9780504, 1795265022)  # n < 2^64


def is_prime(n):
    """Deterministic Miller-Rabin; n odd, n > 1."""
    d = n - 1
    s = (d & -d).bit_length() - 1
    d >>= s
    nm1 = n - 1
    for a in (_MR_SMALL if n < 4759123141 else _MR_BIG):
        a %= n
        if a == 0:
            continue
        x = pow(a, d, n)
        if x == 1 or x == nm1:
            continue
        for _ in range(s - 1):
            x = x * x % n
            if x == nm1:
                break
        else:
            return False
    return True


def brent(n):
    """Pollard-Brent rho; returns a nontrivial factor of odd composite n."""
    c = 1
    while True:
        y = 2
        r = 4  # power of two >= 4, so every batch is a multiple of 4 steps
        q = 1
        g = 1
        x = ys = y
        while g == 1:
            x = y
            for _ in range(r):
                y = (y * y + c) % n
            k = 0
            while k < r and g == 1:
                ys = y
                for _ in range(min(128, r - k) >> 2):  # unrolled x4
                    y = (y * y + c) % n
                    q = q * (x - y) % n
                    y = (y * y + c) % n
                    q = q * (x - y) % n
                    y = (y * y + c) % n
                    q = q * (x - y) % n
                    y = (y * y + c) % n
                    q = q * (x - y) % n
                g = gcd(q, n)
                k += 128
            r <<= 1
        if g == n:
            g = 1
            while g == 1:
                ys = (ys * ys + c) % n
                g = gcd(x - ys, n)
        if g != n:
            return g
        c += 2


def _add(f, p, e):
    f[p] = f.get(p, 0) + e


def _split(n, f, mult):
    """n has no prime factor <= 1000, n > 1."""
    if n < _LIM or is_prime(n):
        _add(f, n, mult)
        return
    # perfect powers (max exponent possible is 6 -> check 2, 3, 5)
    r = isqrt(n)
    if r * r == n:
        _split(r, f, mult * 2)
        return
    r = round(n ** (1.0 / 3))
    for t in (r - 1, r, r + 1):
        if t > 1 and t * t * t == n:
            _split(t, f, mult * 3)
            return
    r = round(n ** 0.2)
    for t in (r - 1, r, r + 1):
        if t > 1 and t ** 5 == n:
            _split(t, f, mult * 5)
            return
    d = brent(n)
    _split(d, f, mult)
    _split(n // d, f, mult)


def factorize(n):
    f = {}
    if not n & 1:
        t = (n & -n).bit_length() - 1
        f[2] = t
        n >>= t
    if n == 1:
        return f
    g = gcd(n, _PRIMORIAL)
    if g > 1:
        for p in SMALL:
            if g % p == 0:
                e = 1
                n //= p
                while n % p == 0:
                    n //= p
                    e += 1
                f[p] = e
                g //= p
                if g == 1:
                    break
    if n > 1:
        _split(n, f, 1)
    return f


def sigma(n):
    res = 1
    for p, e in factorize(n).items():
        if e == 1:
            res *= p + 1
        else:
            res *= (p ** (e + 1) - 1) // (p - 1)
    return res


def main():
    in_dir = os.environ.get("MAKEFUN_INPUT_DIR", "/input")
    out_dir = os.environ.get("MAKEFUN_OUTPUT_DIR", "/output")
    names = sorted(x for x in os.listdir(in_dir) if x.endswith(".in"))
    name = names[0]
    with open(os.path.join(in_dir, name), "rb") as fh:
        tok = fh.read().split()
    n = int(tok[0])
    cache = {}
    out = []
    for t in tok[1:1 + n]:
        x = int(t)
        v = cache.get(x)
        if v is None:
            v = cache[x] = sigma(x)
        out.append(v)
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, name[:-3] + ".out"), "w") as fh:
        fh.write("\n".join(map(str, out)) + "\n")


if __name__ == "__main__":
    main()

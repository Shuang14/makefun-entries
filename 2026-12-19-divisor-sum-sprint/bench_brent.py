import os
import random
import sys
import time
from math import gcd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import main as M  # noqa: E402


def brent_unrolled(n):
    c = 1
    while True:
        y = 2
        r = 4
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
                for _ in range(min(128, r - k) >> 2):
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


random.seed(7)


def rp(bits):
    while True:
        c = random.getrandbits(bits) | (1 << (bits - 1)) | 1
        if all(pow(a, c - 1, c) == 1 for a in (2, 3, 5, 7, 11, 13)):
            return c


ns = [rp(31) * rp(31) for _ in range(60)]
for name, fn in (("current", M.brent), ("unrolled4", brent_unrolled),
                 ("current", M.brent), ("unrolled4", brent_unrolled)):
    t0 = time.perf_counter()
    for n in ns:
        d = fn(n)
        assert 1 < d < n and n % d == 0
    print(f"{name:10s} {(time.perf_counter() - t0) / len(ns) * 1000:.2f} ms per semiprime")

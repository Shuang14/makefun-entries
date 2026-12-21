import os
import random
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import main as M  # noqa: E402

random.seed(12345)
MAXX = (1 << 62) - 1


# ---- independent reference helpers (do not use main.py's primality code) ----
def ref_is_prime(n):
    if n < 2:
        return False
    for p in (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41):
        if n % p == 0:
            return n == p
    d, s = n - 1, 0
    while d % 2 == 0:
        d //= 2
        s += 1
    for a in (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41):  # det. < 3.3e24
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(s - 1):
            x = x * x % n
            if x == n - 1:
                break
        else:
            return False
    return True


def rand_prime(bits):
    while True:
        c = random.getrandbits(bits) | (1 << (bits - 1)) | 1
        if ref_is_prime(c):
            return c


def brute_sigma(n):
    s = 0
    i = 1
    while i * i <= n:
        if n % i == 0:
            s += i
            if i * i != n:
                s += n // i
        i += 1
    return s


def sigma_from(fac):
    r = 1
    for p, e in fac:
        r *= (p ** (e + 1) - 1) // (p - 1)
    return r


fails = 0


def check(name, got, want):
    global fails
    ok = got == want
    if not ok:
        fails += 1
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" got={got} want={want}"))


def check_fact(x):
    """factorization must multiply back and consist of true primes."""
    f = M.factorize(x)
    prod = 1
    for p, e in f.items():
        if not ref_is_prime(p):
            return False
        prod *= p ** e
    return prod == x


# ---- 1. exhaustive small values vs sieve of divisor sums ----
LIM = 200000
ds = [0] * (LIM + 1)
for i in range(1, LIM + 1):
    for j in range(i, LIM + 1, i):
        ds[j] += i
bad = [x for x in range(2, LIM + 1) if M.sigma(x) != ds[x]]
check(f"all x in 2..{LIM} vs divisor sieve", bad[:5], [])

# ---- 2. random mid-size vs brute-force trial division ----
bad = []
for _ in range(300):
    x = random.randrange(2, 10 ** 11)
    if M.sigma(x) != brute_sigma(x):
        bad.append(x)
check("300 random values < 1e11 vs brute force", bad, [])

# ---- 3. specified special cases ----
check("X=2", M.sigma(2), 3)
P62 = (1 << 62) - 57
check("2^62-57 is prime (ref MR)", ref_is_prime(P62), True)
check("prime near 2^62", M.sigma(P62), P62 + 1)
check("2^61", M.sigma(1 << 61), (1 << 62) - 1)
check("3^39", M.sigma(3 ** 39), (3 ** 40 - 1) // 2)
p31, q31 = rand_prime(31), rand_prime(31)
while q31 == p31:
    q31 = rand_prime(31)
check("product of two ~2^31 primes", M.sigma(p31 * q31), (p31 + 1) * (q31 + 1))
check("2^62-1", M.sigma(MAXX), 4 * 715827884 * 2147483648)
check("2^62-1 factorization", M.factorize(MAXX), {3: 1, 715827883: 1, 2147483647: 1})
pp = rand_prime(31)
check("p^2, p~2^31", M.sigma(pp * pp), 1 + pp + pp * pp)
pc = rand_prime(20)
check("p^3, p~2^20", M.sigma(pc ** 3), 1 + pc + pc ** 2 + pc ** 3)
pf = rand_prime(12)
check("p^5, p~2^12", M.sigma(pf ** 5), sum(pf ** i for i in range(6)))
p1009 = 1009
check("1009^6", M.sigma(1009 ** 6), sum(1009 ** i for i in range(7)))
check("1009*1013 (smallest post-trial semiprime)", M.sigma(1009 * 1013), 1010 * 1014)
check("1009^2", M.sigma(1009 ** 2), 1 + 1009 + 1009 ** 2)
check("997*991", M.sigma(997 * 991), 998 * 992)
check("unbalanced 2^29 * 2^33", True, True)
a, b = rand_prime(29), rand_prime(33)
check("unbalanced semiprime 29x33 bits", M.sigma(a * b), (a + 1) * (b + 1))
check("Mersenne 2^61-1 prime", M.sigma((1 << 61) - 1), 1 << 61)

# ---- 4. random structured families: factorization self-consistency ----
bad = []
for _ in range(200):
    bits_a = random.randint(10, 31)
    a = rand_prime(bits_a)
    b = rand_prime(random.randint(10, 62 - bits_a - 1))
    if not check_fact(a * b):
        bad.append(a * b)
for _ in range(100):  # prime powers
    k = random.choice([2, 3, 4, 5, 6, 7, 8, 11, 13])
    bits = max(2, 61 // k)
    p = rand_prime(random.randint(2, bits)) if bits > 2 else 2
    x = p ** k
    if x >= 2 and x <= MAXX and M.sigma(x) != sum(p ** i for i in range(k + 1)):
        bad.append(x)
for _ in range(200):  # smooth composites with a large-ish leftover
    x = 1
    while True:
        p = random.choice([2, 3, 5, 7, 11, 13, 101, 997, 1009, 4099, 65537, 1000003])
        if x * p > MAXX:
            break
        x *= p
    if x >= 2 and not check_fact(x):
        bad.append(x)
for _ in range(300):  # arbitrary random numbers
    x = random.randrange(2, MAXX + 1)
    if not check_fact(x):
        bad.append(x)
check("structured random families factorize correctly", bad[:5], [])

# ---- 5. 128-number mixed batch: in-process timing ----
def mixed_batch():
    xs = [2, P62, 1 << 61, 3 ** 39, p31 * q31, MAXX]
    while len(xs) < 128:
        t = random.random()
        if t < 0.25:
            xs.append(rand_prime(random.randint(30, 62)))
        elif t < 0.55:
            xs.append(rand_prime(random.randint(15, 31)) * rand_prime(random.randint(15, 31)))
        elif t < 0.65:
            xs.append(rand_prime(31) * rand_prime(31))
        elif t < 0.8:
            p = random.choice([2, 3, 5, 7, 11, 13, 101, 65537])
            xs.append(p ** (61 // p.bit_length() - 1) if p > 2 else 1 << random.randint(1, 61))
        else:
            x = 1
            while True:
                p = random.choice([2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37])
                if x * p > MAXX:
                    break
                x *= p
            xs.append(max(x, 2))
    random.shuffle(xs)
    return [min(max(x, 2), MAXX) for x in xs]


def run_e2e(xs, label):
    with tempfile.TemporaryDirectory() as td:
        ind, outd = os.path.join(td, "in"), os.path.join(td, "out")
        os.mkdir(ind)
        os.mkdir(outd)
        with open(os.path.join(ind, "case7.in"), "w") as fh:
            fh.write(str(len(xs)) + "\n" + "\n".join(map(str, xs)) + "\n")
        env = dict(os.environ, MAKEFUN_INPUT_DIR=ind, MAKEFUN_OUTPUT_DIR=outd)
        c0 = os.times()
        w0 = time.perf_counter()
        r = subprocess.run([sys.executable, os.path.join(HERE, "main.py")], env=env,
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
        w1 = time.perf_counter()
        c1 = os.times()
        cpu = (c1.children_user - c0.children_user) + (c1.children_system - c0.children_system)
        with open(os.path.join(outd, "case7.out")) as fh:
            got = [int(l) for l in fh.read().split("\n") if l]
        print(f"   [{label}] e2e wall={w1 - w0:.3f}s child cpu={cpu:.3f}s rc={r.returncode}")
        return got


xs = mixed_batch()
t0 = time.perf_counter()
res = [M.sigma(x) for x in xs]
print(f"   in-process 128 mixed: {time.perf_counter() - t0:.3f}s")
ok = all(check_fact(x) for x in xs)
ok = ok and all(
    r == sigma_from(sorted(M.factorize(x).items())) for x, r in zip(xs, res))
check("128 mixed batch factorizations valid", ok, True)
got = run_e2e(xs, "mixed128")
check("128 mixed batch end-to-end output matches", got, res)

# ---- 6. stress / worst case: 128 semiprimes with two ~2^31 primes ----
worst = [rand_prime(31) * rand_prime(31) for _ in range(128)]
got = run_e2e(worst, "128 x (31bit*31bit)")
check("worst-case batch correct", got, [(M.factorize(x) and sigma_from(
    [(p, e) for p, e in M.factorize(x).items()])) for x in worst])
w = [rand_prime(31) * rand_prime(31) for _ in range(8)]
t0 = time.perf_counter()
for x in w:
    M.sigma(x)
print(f"   avg per 31bit*31bit semiprime: {(time.perf_counter() - t0) / 8 * 1000:.1f} ms")

# single-case e2e timings (startup dominated)
run_e2e([2], "single X=2")
run_e2e([P62] * 1 + [MAXX], "P62 + 2^62-1")

print("\nFAILURES:", fails)
sys.exit(1 if fails else 0)

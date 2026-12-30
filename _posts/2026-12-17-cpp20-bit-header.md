---
layout: post
topic: modern-cpp
std: "C++20"
order: 6
title: "C++20 <bit>: std::countr_one and friends"
nav_title: "std::countr_one and <bit>"
date: 2026-12-17 18:30:00 +0900
blurb: "Counting bits from either end, finding the first free slot in a bitmap with one instruction, visiting set bits, and rounding to powers of two, with a 30x benchmark against the bit-by-bit loop."
permalink: /blog/cpp-topics/modern-cpp/bit
---

This is the **bits and bytes** group. Every function in it is `constexpr`, so everything from the
[previous post](/blog/cpp-topics/modern-cpp/consteval-constinit) applies.

Before C++20, getting "the index of the lowest set bit" in portable C++ meant a loop, or a
compiler builtin like `__builtin_ctz` with its own rules. C++20's `<bit>` header gives these
operations standard names, defines them for every input (including zero), and they compile to
single instructions. This post walks through the counting functions with pictures, then two
practical uses: a slot allocator and visiting set bits, plus the power-of-two helpers that the
[thread pool queue](/blog/cpp-topics/thread-pool/lock-free-queue) relies on.

The examples are in the
[cpp-std-examples](https://github.com/SungjaeJung1031/cpp-std-examples) repository under
`cpp20/bit_countr_one/`. Every value on this page is a `CHECK` there.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## Counting from each end

Four functions count consecutive equal bits, from the high end (`l` for left) or the low end
(`r` for right):

```cpp
#include <bit>

std::uint8_t x = 0b1110'0111;
std::countl_one(x);   // 3: leading 1s
std::countr_one(x);   // 3: trailing 1s
std::popcount(x);     // 6: all the 1s

std::uint8_t y = 0b0001'0000;
std::countl_zero(y);  // 3: leading 0s
std::countr_zero(y);  // 4: trailing 0s
```

<img src="{{ '/assets/img/content/bit/count-family.svg' | relative_url }}" alt="x = 1110 0111: countl_one counts 3 ones from the high end, countr_one counts 3 ones from the low end, popcount is 6. y = 0001 0000: countl_zero is 3, countr_zero is 4" style="width:100%; max-width:760px;" />

Two ways to read the trailing counts that will matter below:

- `countr_zero(y)` is the **index of the lowest 1 bit**.
- `countr_one(x)` is the **index of the lowest 0 bit**.

When every bit matches, the answer is the width of the type: `countr_one(std::uint8_t{0xFF})` is
8, and for a `std::uint64_t` of all ones it's 64. So the result depends on the type you pass, and
that's the first thing to be careful about.

## Use 1: the first free slot in a bitmap

A common way to track which of 64 slots are in use is one `std::uint64_t`, with bit *i* set when
slot *i* is taken. The first free slot is the lowest 0 bit, which is exactly `countr_one`:

```cpp
// bit i = 1 means slot i is used. Returns -1 when all 64 are used.
int first_free_slot(std::uint64_t used) {
  const int idx = std::countr_one(used);
  return idx == 64 ? -1 : idx;
}
```

<img src="{{ '/assets/img/content/bit/first-free.svg' | relative_url }}" alt="A 16-slot bitmap 1011 0100 0111 1111: the low 7 bits are 1 (taken), so countr_one is 7 and slot 7 is the first free one. The CPU computes it as tzcnt of the inverted bitmap" style="width:100%; max-width:760px;" />

### What it compiles to

`countr_one(x)` is `countr_zero(~x)`, and counting trailing zeros is a hardware instruction. GCC
13 at `-O2`:

```text
first_free_slot(unsigned long):          # -march=x86-64-v3 (Haswell and later)
        notq    %rdi
        xorl    %eax, %eax
        tzcntq  %rdi, %rax
        ret

first_free_slot(unsigned long):          # baseline x86-64
        notq    %rdi
        xorl    %edx, %edx
        movl    $64, %eax
        rep bsfq  %rdi, %rdx               # bsf is undefined for 0, so ...
        testq   %rdi, %rdi
        cmovne  %edx, %eax                 # ... a branchless fix-up returns 64
        ret
```

The hand-written version, `while (i < 64 && ((used >> i) & 1)) ++i;`, compiles to a loop that
tests one bit per iteration.

### How much faster

`bench_first_free.cpp` in the repository calls both versions on 65,536 random bitmaps whose first
free slot is spread evenly over 0 to 63:

<img src="{{ '/assets/img/content/bit/bench.svg' | relative_url }}" alt="Bar chart: bit-by-bit loop 19.8 ns per call, std::countr_one 0.66 ns per call" style="width:100%; max-width:760px;" />

*Time per call. Compare the two rows in a column. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

| Version | GCC 13 `-O2` | GCC 13 `-O2 -march=x86-64-v3` | Clang 18 `-O2` |
|---|---:|---:|---:|
| bit-by-bit loop | 19.8 ns | 19.3 ns | 16.3 ns |
| `std::countr_one` | 0.66 ns | 0.50 ns | 0.63 ns |

About **30x**, on a 4-vCPU Intel Xeon VM at 2.3 GHz. The loop averages 32 iterations, and its exit
branch is unpredictable because the answer is random; `countr_one` has no branch at all.

## Use 2: visiting every set bit

The other half of the bitmap pattern: do something for each **used** slot. `countr_zero` gives
the lowest 1 bit, and `mask &= mask - 1` clears it:

```cpp
std::vector<int> set_bits(std::uint64_t mask) {
  std::vector<int> out;
  while (mask != 0) {
    out.push_back(std::countr_zero(mask));   // index of the lowest 1
    mask &= mask - 1;                        // clear that bit
  }
  return out;
}
CHECK((set_bits(0b1010'0101) == std::vector<int>{0, 2, 5, 7}));
```

<img src="{{ '/assets/img/content/bit/set-bits.svg' | relative_url }}" alt="mask 1010 0101: countr_zero gives 0, 2, 5 and 7 in turn, and mask &= mask - 1 clears the lowest 1 each time until mask is 0" style="width:100%; max-width:760px;" />

Why `mask & (mask - 1)` clears the lowest 1: subtracting 1 turns that bit into 0 and every 0 below
it into 1, and nothing above it changes. ANDing with the original keeps the bits above and zeros
the rest. The loop runs once per **set** bit, so a sparse 64-bit mask costs a handful of
iterations instead of 64.

## Powers of two

| Function | For `x = 100` | Meaning |
|---|---|---|
| `bit_width(x)` | 7 | Bits needed to represent `x` |
| `bit_floor(x)` | 64 | Largest power of two `<= x` |
| `bit_ceil(x)` | 128 | Smallest power of two `>= x` |
| `has_single_bit(x)` | `false` | `x` is a power of two |

<img src="{{ '/assets/img/content/bit/pow2.svg' | relative_url }}" alt="100 is 0110 0100 in binary, which needs 7 bits. On a number line, bit_floor(100) is 64 and bit_ceil(100) is 128" style="width:100%; max-width:760px;" />

This is exactly what the [part 2 lock-free queue](/blog/cpp-topics/thread-pool/lock-free-queue)
does in its constructor:

```cpp
: mask_(std::bit_ceil(capacity < 2 ? std::size_t{2} : capacity) - 1)
```

Rounding the capacity up to a power of two makes `p & mask_` equal to `p % capacity`, so the
hot path uses an AND instead of a division.

Two edge cases: `bit_ceil(0)` is 1, and `bit_ceil(x)` is **undefined** if the result doesn't fit
in the type (for example `bit_ceil(std::uint8_t{200})`). Clamp large inputs before rounding.

## The rest of `<bit>`

- `std::rotl(x, s)` / `std::rotr(x, s)`: rotate, with bits that fall off one end coming back on
  the other. `rotl(std::uint8_t{0b1000'0001}, 1) == 0b0000'0011`.
- `std::bit_cast<To>(from)`: reinterpret an object's bytes as another trivially copyable type of
  the same size, without the undefined behavior of `reinterpret_cast` or a union. For example,
  `std::bit_cast<std::uint32_t>(1.0f)` is `0x3F800000`. It's `constexpr`.
- `std::endian::native`: compare against `std::endian::little` or `big` at compile time.
- C++23 adds `std::byteswap`.

## Pitfalls

- **Unsigned types only.** `std::countr_one(7)` doesn't compile because `7` is an `int`. Use
  `7u` or a fixed-width unsigned type, which also makes the all-ones result predictable.
- **The all-ones (or all-zeros) answer is the bit width**, so `countr_one` returns 8, 16, 32 or
  64 depending on the type. Check for it explicitly, as `first_free_slot` does.
- **Zero is well defined.** `std::countr_zero(0u)` is 32, whereas `__builtin_ctz(0)` is undefined
  behavior. That alone is a good reason to switch.
- **Small types are promoted in expressions.** `std::countl_zero(~std::uint8_t{0x0F})` doesn't
  compile, because `~` promotes to `int`. Cast back: `std::uint8_t(~v)`.

## Quick review

**How do you find the lowest set bit, or the lowest free slot in a bitmap?** `std::countr_zero(x)`
gives the index of the lowest 1; `std::countr_one(x)` the index of the lowest 0 (the first free
slot). Each compiles to one instruction (`tzcnt`) on modern x86. Here it was about 30x faster
than a bit-by-bit loop.

**How do you visit only the set bits?** Loop while `mask != 0`: take `countr_zero(mask)`, then
clear that bit with `mask &= mask - 1`.

**How do you check for or round to a power of two?** `std::has_single_bit(x)`, and
`std::bit_ceil(x)` / `std::bit_floor(x)`. Before C++20: `x && !(x & (x - 1))`.

**Why make a ring buffer's capacity a power of two?** Then `i % capacity` becomes `i & (capacity - 1)`,
an AND instead of a division.

**Why do the `<bit>` functions take only unsigned types?** Shifting into or counting the sign bit
of a signed integer is easy to get wrong (and right shift of negatives is implementation-defined
before C++20). Restricting to unsigned avoids the question.

## Key points

- `countr_one(x)` is the index of the lowest 0 bit, `countr_zero(x)` the index of the lowest 1.
- A 64-slot bitmap allocator finds a free slot with one `tzcnt`: about 30x faster than the loop
  here.
- `countr_zero` plus `mask &= mask - 1` visits only the set bits.
- `bit_ceil` rounds capacities to a power of two so `% capacity` becomes `& mask`.
- Every function is `constexpr`, defined for zero, and takes unsigned types only.

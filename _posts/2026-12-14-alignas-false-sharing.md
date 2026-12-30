---
layout: post
topic: performance
order: 2
title: "alignas and false sharing"
date: 2026-12-14 21:00:00 +0900
blurb: "Two threads, two independent counters, and a 5x slowdown: what false sharing is, how alignas fixes it, and what it costs."
permalink: /blog/cpp-topics/alignas-false-sharing
---

Two threads each increment **their own** counter. They never touch each other's data, so there
should be nothing to contend on. Yet depending on one line of declaration, the same program runs
in 3.0 seconds or 0.6 seconds. This page explains why, and how `alignas` fixes it.

## The experiment

```cpp
struct Packed {                                   // a and b are 8 bytes apart
  std::atomic<std::uint64_t> a{0};
  std::atomic<std::uint64_t> b{0};
};

struct Padded {                                   // a and b are 64 bytes apart
  alignas(64) std::atomic<std::uint64_t> a{0};
  alignas(64) std::atomic<std::uint64_t> b{0};
};

// thread 1: 100M times  s.a.fetch_add(1, std::memory_order_relaxed);
// thread 2: 100M times  s.b.fetch_add(1, std::memory_order_relaxed);
```

Results on a 4-vCPU Intel Xeon VM (GCC 13, `-O2`, three runs each; lower is better,
[how it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }})):

| Layout | `sizeof` | Distance between `a` and `b` | Time |
|---|---:|---:|---:|
| `Packed` | 16 bytes | 8 bytes | 3,030 to 3,060 ms |
| `Padded` | 128 bytes | 64 bytes | 614 to 637 ms |

About **5x faster**, just by moving `b` 56 bytes further away.

## What's going on: cache lines

CPUs don't move single bytes between memory and cache. They move **cache lines**, 64 bytes on
virtually all x86 and most ARM cores. Cache coherence (the MESI protocol and its variants) also
works per line: before a core can write to a line, it must own that line exclusively, which
invalidates every other core's copy.

In `Packed`, `a` and `b` sit in the **same** 64-byte line. So every increment by thread 1
invalidates thread 2's copy, and vice versa. The line ping-pongs between the two cores' caches on
almost every write, and each transfer costs tens of nanoseconds instead of the ~1 ns of an L1 hit.

The threads share no *data*, only a *cache line*. That's **false sharing**: the hardware treats
them as if they were sharing, even though the program doesn't.

## The fix: `alignas`

`alignas(N)` tells the compiler to place an object at an address that is a multiple of `N`. When
two members are each `alignas(64)`, they start on different cache lines, so each core can keep its
own line in the exclusive state and write to it at L1 speed.

C++17 also provides a portable name for "the distance that avoids false sharing":

```cpp
#include <new>
struct alignas(std::hardware_destructive_interference_size) Counter {
  std::atomic<std::uint64_t> value{0};
};
```

On this machine it's 64. Two practical caveats: GCC warns when you use it in a header
(`-Winterference-size`), because the value may differ between compiler flags and break ABI; and
some Intel CPUs prefetch cache lines in **pairs**, so high-performance libraries often pad to 128
bytes. Many codebases simply define their own `constexpr std::size_t kCacheLine = 64;`.

## Where it matters, and where it doesn't

**Pad** data that different threads **write** frequently:

- Per-thread counters and statistics
- The producer and consumer indices of a queue (see
  [part 2 of the thread pool series](/blog/cpp-topics/thread-pool/lock-free-queue), where padding
  them saved 15 to 25% under contention)
- Per-worker state in a thread pool (local queues, flags)
- Locks or atomics that sit next to unrelated hot data

**Don't pad** everything:

- Padding costs memory: `Padded` is 128 bytes instead of 16. In an array of a million elements,
  that's 128 MB instead of 16 MB, and the extra cache misses can cost more than false sharing ever
  did.
- Read-mostly data shared by all threads is fine on one line. Reads don't invalidate anything.
- Data used by a single thread doesn't need it.

The rule of thumb: **separate what different threads write; keep together what one thread uses.**

## How to find it

False sharing doesn't show up in a normal profiler as "waiting". The code just looks slow on simple
operations. On Linux, `perf c2c` (cache-to-cache) reports cache lines that bounce between cores
and the exact fields involved. Intel VTune's memory access analysis does the same.

## Quick review

**What is false sharing?** Two threads write different variables that happen to share one 64-byte
cache line. The cores keep invalidating each other's copy, so independent writes run as if they
were contended. Here it made two counters 5x slower.

**How do you fix it?** Put the data on separate lines: `alignas(64)` on each per-thread object,
or `std::hardware_destructive_interference_size` (C++17) where the compiler supports it.

**Why not pad everything?** Padding multiplies memory use (16 to 128 bytes per element here) and
spreads data over more lines, which costs cache misses. Pad only data that different threads
*write* often.

**How do you find false sharing in a real program?** It doesn't look like waiting in a profiler,
just slow simple code. `perf c2c` on Linux, or VTune's memory access analysis, shows cache lines
bouncing between cores and the fields on them.

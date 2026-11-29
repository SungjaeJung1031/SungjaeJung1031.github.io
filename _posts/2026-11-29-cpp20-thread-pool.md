---
layout: post
title: "C++20 thread pool"
date: 2026-11-29 09:00:00 +0900
blurb: "Kicking off a small project: a work-stealing thread pool and lock-free queue, built to be tested and benchmarked."
permalink: /blog/cpp20-thread-pool
---

Thread pools are one of those components every performance-minded C++ codebase ends up needing,
and one of the easiest to get subtly wrong. I've run into concurrency issues in real-world production systems, and I wanted a
small, public project where I could make every design decision explicit, test it properly, and back
each claim with numbers.

## Goals

- **Modern C++20**: `std::jthread` and `std::stop_token` for shutdown, concepts for the task interface.
- **Two queue designs**: a simple mutex + condition variable queue as a baseline, and a lock-free
  bounded MPMC queue.
- **Work stealing**: per-worker deques so threads mostly touch their own data, stealing only when idle.
- **Correctness first**: GoogleTest unit tests, stress tests, and CI that runs everything under
  ThreadSanitizer and AddressSanitizer.
- **NUMA awareness**: on multi-socket machines, pin workers to cores, keep each worker's queue and
  task memory on its local NUMA node, and prefer stealing from neighbors on the same node.
- **Honest benchmarks**: Google Benchmark comparisons against `std::async` and the mutex baseline,
  across task sizes and thread counts.

## Questions I want the benchmarks to answer

1. At what task size does the scheduling overhead stop mattering?
2. How much does cache-line padding (avoiding false sharing) actually buy on the queue indices?
3. Where is `std::memory_order_relaxed` actually safe (counters, statistics, the "fast path" check before
   a real synchronization), and where does it silently break correctness? What do acquire/release and
   `seq_cst` cost compared to it on x86 and ARM?
4. When does work stealing beat a single shared queue, and when is it just extra complexity?
5. On a multi-socket (multi-NUMA-node) machine, how much does remote memory access hurt, and how much
   do thread pinning, first-touch allocation, and node-local stealing win back?

## Plan

Planned posts in this series:

1. **The baseline**: a mutex + condition variable pool, the test harness, and the benchmark setup.
2. **A lock-free MPMC queue**: design, ABA and false sharing, and verifying it with ThreadSanitizer.
3. **`std::memory_order_relaxed` in practice**: what it guarantees, what it doesn't, and where I could
   (and couldn't) use it in the queue, with measurements.
4. **Work stealing**: per-worker deques and when stealing pays off.
5. **NUMA-aware scheduling**: thread pinning, first-touch allocation, `libnuma`/`hwloc`, and node-local
   stealing on a multi-socket machine.

Each post covers the design, the measurements, and anything that broke along the way.

The code will live at
[github.com/SungjaeJung1031/cpp-thread-pool](https://github.com/SungjaeJung1031/cpp-thread-pool).

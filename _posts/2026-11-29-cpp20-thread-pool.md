---
layout: post
title: "C++20 thread pool"
date: 2026-11-29 09:00:00 +0900
blurb: "A thread pool built step by step, from a mutex-based baseline to a lock-free, work-stealing, NUMA-aware scheduler."
permalink: /blog/cpp-topics/thread-pool/
redirect_from:
  - /blog/cpp20-thread-pool
  - /cpp-topics/thread-pool/
---

Thread pools are one of those components every performance-minded C++ codebase ends up needing,
and one of the easiest to get subtly wrong. I've run into concurrency issues in real-world
production systems, and I wanted a small, public project where every design decision is explicit,
tested under ThreadSanitizer, and backed by measurements.

The code is at
[github.com/SungjaeJung1031/cpp-thread-pool](https://github.com/SungjaeJung1031/cpp-thread-pool).
Each step of the project gets its own page that walks through the important code.

## Parts

1. [**The baseline**](/blog/cpp-topics/thread-pool/baseline): one shared queue, a mutex, and
   `std::jthread`. The design, the code, and the first benchmark numbers.
2. [**A lock-free MPMC queue**](/blog/cpp-topics/thread-pool/lock-free-queue): a ring buffer with
   sequence numbers, sleeping on `std::atomic::wait` without losing wake-ups, and why lock-free
   isn't automatically faster.
3. **`std::memory_order_relaxed` in practice** (coming next)
4. **Work stealing**
5. **NUMA-aware scheduling**

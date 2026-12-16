---
layout: post
topic: concurrency
title: "C++20 thread pool"
nav_title: "C++20 thread pool: overview"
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
3. [**C++ atomic memory ordering options**](/blog/cpp-topics/thread-pool/memory-ordering): what each `std::memory_order` guarantees, two experiments that show the difference, and why each atomic in the pool uses the order it does.
4. **Work stealing** (coming next)
5. **NUMA-aware scheduling**

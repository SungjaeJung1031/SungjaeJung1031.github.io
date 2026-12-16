---
layout: default
title: C++ Topics
permalink: /blog/cpp-topics/
redirect_from: /cpp-topics/
---

<h1 class="page-heading">C++ Topics</h1>

Longer write-ups on C++ performance and systems topics, grouped by subject. Each series follows one
project step by step, with the code, the tests, and the measurements behind every claim.

## Concurrency

**[C++20 thread pool](/blog/cpp-topics/thread-pool/)**: from a mutex-based baseline to a lock-free,
work-stealing, NUMA-aware scheduler.
([code](https://github.com/SungjaeJung1031/cpp-thread-pool))

1. [The baseline](/blog/cpp-topics/thread-pool/baseline): one shared queue, a mutex, and `std::jthread`
2. [A lock-free MPMC queue](/blog/cpp-topics/thread-pool/lock-free-queue): sequence-numbered ring
   buffer, sleeping on `std::atomic::wait`, and why lock-free isn't automatically faster
3. [C++ atomic memory ordering options](/blog/cpp-topics/thread-pool/memory-ordering): what each `std::memory_order` guarantees, measured, and why each atomic in the pool uses the order it does
4. Work stealing (coming next)
5. NUMA-aware scheduling

## Modern C++ features

Short, runnable notes on standard features, grouped by standard. Each claim is checked by a test
in CI. (Repository: cpp-std-examples, coming soon.)

- **C++20**: `std::views` (lazy range pipelines and their dangling-view traps),
  `std::countr_one` and the `<bit>` header
- **C++23 / C++26**: planned (`std::expected`, `std::ranges::to`, deducing `this`, reflection)

## C++ techniques and traps

Patterns and pitfalls from real codebases, each with a self-checking example.
(Repository: cpp-tricks, coming soon.)

- **X-Macros**: one list that generates an enum, its string conversions, and lookup tables
- **Smart pointers**: ownership choices, `shared_ptr` cycles from mutual references, lambda
  capture cycles, `shared_from_this` traps
- **Template metaprogramming**: traits, SFINAE vs `if constexpr` vs concepts, type lists, CRTP
- **Keywords that are easy to get wrong**: `constexpr`/`consteval`/`constinit`, `inline`,
  `static`, `noexcept`, `volatile`, and more

## Performance fundamentals

- [**alignas and false sharing**](/blog/cpp-topics/alignas-false-sharing): two threads, two
  independent counters, and a 5x slowdown. Cache lines, `alignas`, and when padding is worth it.

## Memory allocation

**tcmalloc** (planned): how per-thread caches and size classes work, and what swapping the
allocator does to the thread pool's per-task allocations.

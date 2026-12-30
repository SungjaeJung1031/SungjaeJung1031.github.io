{{ include.h | default: '##' }} [Concurrency](/blog/topics/concurrency/)

**Concurrency basics** (planned), the problems every multithreaded program has to handle:

1. Race conditions and data races: what the memory model forbids, and catching them with
   ThreadSanitizer
2. Deadlocks: lock ordering, `std::scoped_lock`, and `try_lock` back-off
3. Lock-free basics: compare-and-swap loops, the ABA problem, and when a mutex is the better choice

**C++20 thread pool**: from a mutex-based baseline to a lock-free,
work-stealing, NUMA-aware scheduler.
([code](https://github.com/SungjaeJung1031/cpp-thread-pool))

1. [The baseline](/blog/cpp-topics/thread-pool/baseline): one shared queue, a mutex, and `std::jthread`
2. [A lock-free MPMC queue](/blog/cpp-topics/thread-pool/lock-free-queue): sequence-numbered ring
   buffer, sleeping on `std::atomic::wait`, and why lock-free isn't automatically faster
3. [C++ atomic memory ordering options](/blog/cpp-topics/thread-pool/memory-ordering): what each `std::memory_order` guarantees, measured, and why each atomic in the pool uses the order it does
4. Work stealing (coming next)
5. NUMA-aware scheduling

{{ include.h | default: '##' }} [Modern C++ features](/blog/topics/modern-cpp/)

Short, runnable notes on standard features, grouped by standard. Each claim is checked by a test
in CI. ([code](https://github.com/SungjaeJung1031/cpp-std-examples))

C++20, in reading order. Each group builds on the one before.

**Non-owning views**

1. [`std::span`](/blog/cpp-topics/modern-cpp/span): a pointer and a size, slicing, and the ways it dangles
2. [`std::views`](/blog/cpp-topics/modern-cpp/views): lazy range pipelines and their dangling-view traps

**Generic code and compile time**

3. [Concepts](/blog/cpp-topics/modern-cpp/concepts): named requirements, better errors, and overloading by constraint
4. [Three-way comparison (`<=>`)](/blog/cpp-topics/modern-cpp/three-way-comparison): one line for six operators, and why `==` stays separate
5. [`consteval`, `constinit`, and constexpr containers](/blog/cpp-topics/modern-cpp/consteval-constinit): deciding when code runs
{: start="3"}

**Bits and bytes**

6. [`std::countr_one` and the `<bit>` header](/blog/cpp-topics/modern-cpp/bit): bit counting, bitmap slot allocators, powers of two
{: start="6"}

**Concurrency tools**

7. [`std::latch`, `std::barrier`, `std::counting_semaphore`, `std::atomic_ref`](/blog/cpp-topics/modern-cpp/sync-primitives): the missing synchronization tools
{: start="7"}

**Text, time and diagnostics**

8. [`std::format`](/blog/cpp-topics/modern-cpp/format): type-safe, checked at compile time, and faster than printf
9. [`std::chrono` calendars and time zones](/blog/cpp-topics/modern-cpp/chrono-calendar): dates that can't lie to you
10. [`std::source_location`](/blog/cpp-topics/modern-cpp/source-location): the caller's file and line, without macros
{: start="8"}

**Coroutines**

11. [Coroutines](/blog/cpp-topics/modern-cpp/coroutines): building a lazy `Generator<T>` by hand
{: start="11"}

**Wrap-up**

12. [Small C++20 improvements](/blog/cpp-topics/modern-cpp/small-improvements): designated initializers, `contains`, `std::erase`, `cmp_less` and more
13. [Modules](/blog/cpp-topics/modern-cpp/modules): `import` instead of `#include`, and what it does to the build
{: start="12"}

C++23 / C++26 are planned next (`std::expected`, `std::ranges::to`, deducing `this`, reflection).

{{ include.h | default: '##' }} [C++ techniques and traps](/blog/topics/cpp-techniques/)

Patterns and pitfalls from real codebases, each with a self-checking example.
([code](https://github.com/SungjaeJung1031/cpp-tricks))

1. [**Value categories: lvalues, rvalues and forwarding**](/blog/cpp-topics/cpp-techniques/value-categories):
   what may be moved from, why a `T&&` variable is an lvalue, and what `std::forward` does
2. **Keywords that are easy to get wrong** (planned): `constexpr`/`consteval`/`constinit`, `inline`,
   `static`, `noexcept`, `volatile`, and more
3. **Template metaprogramming** (planned): traits, SFINAE vs `if constexpr` vs concepts, type lists,
   CRTP
4. **X-Macros** (planned): one list that generates an enum, its string conversions, and lookup tables

{{ include.h | default: '##' }} [Performance fundamentals](/blog/topics/performance/)

How to measure, and what the measurements show.

**Measure first**

- [**Measuring performance**](/blog/cpp-topics/performance/measuring): how a 1 ns call is timed, four rules for
  numbers you can trust, and how to read the tables on this blog
- [**Profiling with gprofng**](/blog/cpp-topics/performance/profiling): finding the slow part of a program, from
  2,068 ms to 28 ms in two steps

**What the hardware and the compiler do**

1. [**Cache locality**](/blog/cpp-topics/performance/cache-locality): cache lines, a load that costs
   1.3 ns or 200 ns, row vs column order (18x), `vector` vs `list` (up to 390x), AoS vs SoA
2. [**alignas and false sharing**](/blog/cpp-topics/alignas-false-sharing): two threads, two
   independent counters, and a 5x slowdown. Cache lines, `alignas`, and when padding is worth it.
3. [**Move semantics**](/blog/cpp-topics/performance/move-semantics): `std::move` is a cast, copy
   14 ms vs move 0.02 us, a missing `noexcept` that makes `vector` growth 2.5x slower, and the
   `return std::move` and destructor traps
4. [**The cost of virtual functions**](/blog/cpp-topics/performance/virtual-functions): how a vtable
   works, an indirect call under 1 ns, lost inlining up to 15x, shuffled types 6x, and `final`, CRTP and
   `std::variant` as ways out

{{ include.h | default: '##' }} [Memory management](/blog/topics/memory-allocation/)

From the stack frame to the allocator, in reading order.
([code](https://github.com/SungjaeJung1031/cpp-under-the-hood))

1. [**Stack and heap**](/blog/cpp-topics/memory/stack-and-heap): how a stack frame is built and
   torn down, what `malloc` does behind a pointer, and measured costs from 8 ns to 3 µs
2. [**Memory fragmentation**](/blog/cpp-topics/memory/fragmentation): free memory you can't use,
   a heap that grows by 25 MB while 26 MB is free, and why freeing half returns nothing to the OS
3. [**Custom allocators**](/blog/cpp-topics/memory/custom-allocators): a bump arena, a fixed-size
   pool, the Allocator interface and `std::pmr`, measured against glibc
4. [**Smart pointers and what they cost**](/blog/cpp-topics/memory/smart-pointers): control blocks,
   `make_shared`, an atomic count that costs 16 ns per copy (400 ns under contention), and cycles
5. [**tcmalloc**](/blog/cpp-topics/memory/tcmalloc): thread caches and size classes, glibc vs
   tcmalloc vs jemalloc swapped with `LD_PRELOAD` (2x faster small allocations, slower cross-thread
   frees), and why none of them fixes fragmentation

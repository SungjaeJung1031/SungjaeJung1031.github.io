---
layout: post
topic: modern-cpp
std: "C++20"
order: 7
title: "C++20 latch, barrier, counting_semaphore and atomic_ref: the missing synchronization tools"
nav_title: "latch, barrier, semaphore, atomic_ref"
date: 2026-12-17 19:30:00 +0900
blurb: "Four small tools that replace hand-rolled condition variable code: a one-shot countdown, a reusable phase barrier with a completion step, a concurrency limiter, and atomic access to plain objects. With a measured start gate."
permalink: /blog/cpp-topics/modern-cpp/sync-primitives
---

This is the **concurrency tools** group, and it pairs with the
[thread pool series](/blog/topics/concurrency/). The pool's
[part 2](/blog/cpp-topics/thread-pool/lock-free-queue) built its sleeping and waking on
`std::atomic::wait`. Before C++20, the higher-level patterns ("wait until these N tasks finish",
"let at most 2 threads in", "everyone finish step k before anyone starts step k+1") meant a
mutex, a condition variable, a counter and a predicate loop, every time. C++20 adds a type for each.

The examples are in [cpp-std-examples](https://github.com/SungjaeJung1031/cpp-std-examples) under
`cpp20/sync_primitives/`. They pass under ThreadSanitizer.

| Tool | Use it for |
|---|---|
| `std::latch` | One-shot countdown: start gates, "wait until N tasks finish" |
| `std::barrier` | Reusable rendezvous for phased algorithms, with a completion step |
| `std::counting_semaphore<N>` | Limit how many threads use a resource at once |
| `std::binary_semaphore` | Lightweight one-way signal between threads |
| `std::atomic_ref<T>` | Atomic operations on an existing, non-atomic object |

## `std::latch`: count down once

A latch holds a counter. Threads call `count_down()`, and anyone in `wait()` is released when it
reaches zero:

```cpp
constexpr int kThreads = 4;
std::latch start{1};          // a start gate
std::latch done{kThreads};    // "all finished"

for (int i = 0; i < kThreads; ++i) {
  ts.emplace_back([&] {
    start.wait();             // block until main opens the gate
    work();
    done.count_down();        // report "finished"
  });
}
start.count_down();           // open the gate: 1 -> 0
done.wait();                  // block until all 4 counted down
```

<img src="{{ '/assets/img/content/sync/latch.svg' | relative_url }}" alt="A latch counting down from 4 to 0 as four workers call count_down; the main thread blocked in wait is released when it reaches 0" style="width:100%; max-width:760px;" />

That `done` latch is exactly "wait for a batch" in a thread pool: give each of N tasks a reference
to a `latch{N}` and `wait()` on it. A latch is **one-shot**: once it reaches zero it stays open,
and counting down past zero is undefined behavior.

### Does a start gate help?

The `start` latch exists so that benchmark threads begin their work together instead of one by one
as they're created. The repository measures how far apart the first and last thread actually
start (`bench_start_skew.cpp`). Lower is better: 0 would be a perfect simultaneous start
([how it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }})):

<img src="{{ '/assets/img/content/sync/skew.svg' | relative_url }}" alt="Bar chart of start skew: 4 threads about 45 microseconds without a gate and 23 with a latch gate; 8 threads about 130 without and 51 with" style="width:100%; max-width:760px;" />

On a 4-vCPU VM it cuts the skew by 2 to 2.5x, but not to zero. The waiting threads are asleep in
the kernel (the same futex wait as `std::atomic::wait`), and waking them is not instant. For
benchmarks that need tighter starts, threads spin on an atomic flag instead. For "wait until all
tasks finish", the sleep is exactly what you want.

## `std::barrier`: phase by phase, reusable

A barrier is for algorithms that run in **steps**, where every thread must finish step *k* before
anyone starts step *k + 1*. Each thread calls `arrive_and_wait()` at the end of its share of a
step. The barrier then resets itself for the next step.

The extra feature is a **completion function**: it runs once per phase, on one thread, after all
threads have arrived and before any is released. That's the one single-threaded moment in each
step, which makes it the place for bookkeeping like swapping double buffers:

```cpp
constexpr int kThreads = 4, kSteps = 3, kN = 1000;
std::vector<int> cur(kN, 1), next(kN, 0);
std::barrier sync{kThreads, [&]() noexcept {
  std::swap(cur, next);      // no other thread is running right now
}};

// in thread number t (0 to kThreads - 1):
for (int step = 0; step < kSteps; ++step) {
  for (int i = t; i < kN; i += kThreads) next[i] = cur[i] * 2;   // read cur, write next
  sync.arrive_and_wait();                                       // swap happens here
}
// after 3 steps, every element is 1 * 2^3 = 8
```

<img src="{{ '/assets/img/content/sync/barrier.svg' | relative_url }}" alt="Four threads run step 0 with different durations, wait at the barrier for the slowest, then the completion function swaps cur and next once, and all four start step 1; the same again before step 2" style="width:100%; max-width:760px;" />

Stencil codes, iterative solvers and simulations all have this shape. Two rules: the completion
function must be `noexcept`, and `arrive_and_drop()` lets a thread leave permanently (the barrier
waits for one fewer thread from then on).

## `std::counting_semaphore`: at most N inside

A semaphore is a counter of available **slots**. `acquire()` takes one or waits until one is free;
`release()` gives one back:

```cpp
std::counting_semaphore<2> slots{2};   // max 2, start with 2 free

// in each of 8 threads:
slots.acquire();
use_limited_resource();                // at most 2 threads are ever here
slots.release();
```

<img src="{{ '/assets/img/content/sync/semaphore.svg' | relative_url }}" alt="Two threads, T1 and T4, are inside a section with two slots; T2, T3, T5 and T6 wait in acquire; when a thread calls release, one waiter enters" style="width:100%; max-width:760px;" />

The repository runs 8 threads through it and checks the maximum number ever inside is at most 2.
Typical uses: limit concurrent connections, file handles, or GPU jobs.

The important difference from a mutex: a semaphore has **no owner**. Any thread may `release()`.
That makes `std::binary_semaphore` a cheap one-way signal ("data is ready", from one thread to
another), and a poor mutex, because nothing stops the wrong thread from unlocking it.

## `std::atomic_ref`: atomic access to plain objects

Sometimes the data is an ordinary `int` array you didn't declare (it came from an API, or it's
only shared during one phase), and you need atomic updates on it for a while. `std::atomic_ref`
wraps a reference to an existing object and gives it the `std::atomic` interface:

```cpp
std::vector<int> histogram(4, 0);   // plain ints

// in each of 4 threads, 10,000 times:
std::atomic_ref<int> bucket(histogram[i % 4]);
bucket.fetch_add(1, std::memory_order_relaxed);

// total is exactly 40,000
```

<img src="{{ '/assets/img/content/sync/atomic-ref.svg' | relative_url }}" alt="A vector of four plain ints; an atomic_ref wraps h[1] so four threads can fetch_add on it; the total is exactly 40,000" style="width:100%; max-width:760px;" />

`memory_order_relaxed` is enough here for the same reason as the counter in the
[memory ordering post](/blog/cpp-topics/thread-pool/memory-ordering): nobody reads the buckets
until the threads are joined. Two rules:

- While **any** `atomic_ref` to an object exists, **every** access to that object must go through
  an `atomic_ref`. A plain read in between is a data race.
- The object must be aligned to `std::atomic_ref<T>::required_alignment`. For `int` that's its
  normal alignment; for a 16-byte struct it may be stricter than `alignof`.

## Pitfalls

- `std::latch` is one-shot. For repeated phases use `std::barrier`.
- The barrier's completion function must be `noexcept` and runs on one of the arriving threads.
- Semaphores have no owner; don't use them as mutexes.
- `atomic_ref` makes access atomic only while **all** accesses use it.

## Quick review

**`latch` vs `barrier`?** A `latch` counts down once and can't be reset: good for "start all
threads together" or "wait until N tasks finish". A `barrier` is reusable for repeated phases and
runs a completion function once per phase.

**What's a semaphore for?** Limiting how many threads do something at once (N connections, N
large buffers). `binary_semaphore` also works as a one-way signal between threads, unlike a mutex
which must be unlocked by the thread that locked it.

**Mutex vs semaphore?** A mutex gives exclusive ownership to one thread, which must release it. A
counting semaphore counts permits, and any thread can release one.

**What is `atomic_ref` for?** Doing atomic operations on an object that isn't declared
`std::atomic`, e.g. a field in a struct that is only shared during one phase. While any
`atomic_ref` to it exists, all access must go through `atomic_ref`.

**How do these wait, and what does that cost?** libstdc++ spins briefly, then sleeps in the kernel
(futex). Waiting costs no CPU, but waking a sleeping thread takes tens of microseconds.

## Key points

- `latch`: one-shot countdown. Start gates and "wait for N tasks".
- `barrier`: reusable phase boundary with a single-threaded completion step between phases.
- `counting_semaphore`: limit concurrency to N. `binary_semaphore`: a one-way signal.
- `atomic_ref`: atomic operations on an object that isn't declared `std::atomic`.
- `latch`, `barrier` and the semaphores wait by sleeping in the kernel (after a short spin in
  libstdc++), so waiting is cheap and waking takes tens of microseconds.

Next group: **text, time and diagnostics**, starting with `std::format`.

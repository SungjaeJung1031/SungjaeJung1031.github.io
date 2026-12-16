---
layout: post
topic: concurrency
title: "C++20 thread pool, part 3: C++ atomic memory ordering options"
nav_title: "Part 3: memory ordering options"
date: 2026-12-16 20:00:00 +0900
blurb: "What relaxed, acquire, release, acq_rel and seq_cst each guarantee, shown with two small experiments, and why every atomic in the part 2 thread pool uses the order it does."
permalink: /blog/cpp-topics/thread-pool/memory-ordering
---

[Part 2](/blog/cpp-topics/thread-pool/lock-free-queue) used four different memory orders and
promised to explain them later. This is that post. It covers what each option guarantees, two
small experiments that show the difference on a real machine, and then a walk through every
atomic operation in the part 2 pool to show why it uses the order it does.

The code is in the [cpp-thread-pool](https://github.com/SungjaeJung1031/cpp-thread-pool)
repository under `examples/memory_order/`.

## The big picture

An atomic operation guarantees two separate things, and it helps to keep them apart:

1. **Atomicity**: the operation itself can't be torn. Two threads doing `fetch_add(1)` at the same
   time always add 2. Every memory order gives you this.
2. **Ordering**: what *other* memory operations, before and after this one, are visible to other
   threads. This is what the `std::memory_order` argument controls.

Ordering is needed because neither the compiler nor the CPU runs your code in the order you wrote
it. The compiler moves loads and stores around when it can prove a single thread can't tell the
difference. The CPU does the same thing in hardware. The most important hardware case is the
**store buffer**: when a core writes, the value first goes into a small private queue and only
later reaches the cache that other cores can see. Meanwhile the core keeps running and can execute
later loads.

<img src="{{ '/assets/img/content/memory-order/store-buffer.svg' | relative_url }}" alt="Two cores, each with a store buffer: core A's store x = 1 waits in its buffer while its load of y reads 0 from shared memory, and core B does the same with y and x" style="width:100%; max-width:760px;" />

From inside one thread nothing looks wrong: a core always sees its own buffered stores. Only
another thread can notice that "store x, then load y" behaved like "load y, then store x".
Memory orders are how you tell both the compiler and the CPU which of these reorderings you can't
afford.

## The options at a glance

| Order | Use it on | Guarantees |
|---|---|---|
| `relaxed` | any operation | Atomicity only. No ordering with other memory operations. |
| `release` | stores (and RMW) | Nothing before it, in this thread, can move after it. |
| `acquire` | loads (and RMW) | Nothing after it, in this thread, can move before it. |
| `acq_rel` | read-modify-write | Both of the above, for an operation that reads and writes. |
| `seq_cst` | any operation | Acquire/release, plus **one global order** of all `seq_cst` operations that every thread agrees on. The default. |
| `consume` | loads | Meant as a cheaper acquire for pointer chains. Compilers treat it as `acquire`, and C++26 deprecates it. Don't use it. |

The one-line summaries hide the important part: `release` and `acquire` do nothing on their own.
They work **in pairs**, on the same atomic variable, and that pair is the topic of most of this
post.

## `relaxed`: atomic, but nothing else

```cpp
std::atomic<long> hits{0};

void on_request() {
  hits.fetch_add(1, std::memory_order_relaxed);
}
```

A statistics counter is the classic correct use of `relaxed`. Each increment is atomic, so no
increment is ever lost, and at the end the total is exact. What you give up is any promise about
*other* memory: seeing `hits == 100` tells you nothing about what else the incrementing threads
wrote. For a counter nobody reads until later, that's fine.

The trap is using a relaxed atomic as a **signal** that other data is ready:

```cpp
int payload = 0;                  // plain, non-atomic data
std::atomic<bool> ready{false};

// producer thread
payload = 42;                                     // (1) write the data
ready.store(true, std::memory_order_relaxed);     // (2) "publish" it

// consumer thread
while (!ready.load(std::memory_order_relaxed)) {} // (3) wait for the flag
std::printf("payload = %d\n", payload);           // (4) read the data
```

1. `payload` is a plain `int`. Writing it is not an atomic operation.
2. The flag store is relaxed, so nothing stops (1) from becoming visible *after* (2), whether the
   compiler or the CPU moves it.
3. The consumer spins until it sees the flag.
4. It then reads `payload`, which may still be 0, or a torn value on some hardware. In C++ terms
   this is a **data race**: (1) and (4) touch the same non-atomic variable, and nothing orders
   them. A data race is undefined behaviour, not just "might print 0".

On x86 this program will almost always print 42, because x86 hardware happens not to reorder two
stores with each other. That's exactly what makes the bug dangerous: it passes every test on your
desktop and breaks on ARM, or when a new compiler version decides to move the store. A tool can
still see it, though. Built with ThreadSanitizer, the relaxed version reports:

```text
WARNING: ThreadSanitizer: data race
  Location is global 'payload' of size 4
SUMMARY: ThreadSanitizer: data race message_passing.cpp:31
payload = 42
```

It prints 42 *and* reports the race. Believe the warning, not the output.

## `release` / `acquire`: publishing data

Fixing the example takes two words:

```cpp
// producer thread
payload = 42;                                     // (1)
ready.store(true, std::memory_order_release);     // (2) release

// consumer thread
while (!ready.load(std::memory_order_acquire)) {} // (3) acquire
std::printf("payload = %d\n", payload);           // (4) always 42
```

1. Same plain write as before.
2. A **release** store is a one-way barrier: nothing written before it in this thread may become
   visible after it. So by the time anyone can see `ready == true`, they can also see
   `payload == 42`.
3. An **acquire** load is the mirror image: nothing after it may be performed before it. Once
   this load reads `true`, the consumer can't have read `payload` early.
4. Because the acquire load read the value written by the release store, the two are said to
   **synchronize**: everything the producer did before (2) *happens before* everything the
   consumer does after (3). Reading `payload` here is safe, and ThreadSanitizer is silent.

<img src="{{ '/assets/img/content/memory-order/release-acquire.svg' | relative_url }}" alt="Producer timeline: payload = 42 above a release store of ready; consumer timeline: an acquire load of ready above the read of payload. An arrow from the store to the load is labelled synchronizes-with; writes can't sink below the release and reads can't rise above the acquire" style="width:100%; max-width:760px;" />

Two details matter in practice:

- The pair must be on the **same atomic variable**, and the acquire must **read the value the
  release wrote** (or a later one in that variable's history). An acquire load of some other
  atomic proves nothing.
- It's one-way. Code *after* a release store may still move *before* it, and code *before* an
  acquire load may still move *after* it. That's what makes these orders cheaper than `seq_cst`.

**`acq_rel`** is the same idea for a read-modify-write such as `fetch_add` or
`compare_exchange`: the read half acts as an acquire and the write half as a release. Use it when
one operation both takes ownership of something and hands something off.

## `seq_cst`: one order for everyone

Release/acquire is enough whenever information flows one way, from a writer to a reader. It is
**not** enough when two threads each write one variable and then read the other's. This is the
store buffering pattern:

```cpp
std::atomic<int> x{0}, y{0};
int r1, r2;

// thread A                      // thread B
x.store(1, std::memory_order_release);   y.store(1, std::memory_order_release);
r1 = y.load(std::memory_order_acquire);  r2 = x.load(std::memory_order_acquire);
```

Can both threads read 0? Intuition says no: whichever store happens first, the other thread's
load must come after it. But a release store followed by an acquire load of a *different*
variable is exactly the reordering the store buffer performs, and release/acquire doesn't forbid
it. Each core's store waits in its own buffer while its load reads the old value of the other
variable.

You don't have to take this on faith. `store_buffering.cpp` runs the two threads for a million
rounds and counts how often both loads return 0. On a 4-vCPU Intel Xeon cloud VM, three runs:

| Orders used | Rounds where r1 == r2 == 0 (out of 1,000,000) |
|---|---|
| `release` stores, `acquire` loads | 19,153 / 32,320 / 37,009 |
| `seq_cst` everywhere | 0 / 0 / 0 |

With `seq_cst`, all four operations fall into one total order that both threads agree on. One of
the two stores is first in that order, so the load in the other thread, which comes after its own
store, must see it. "Both read 0" becomes impossible, and the program checks that it never
happens.

This guarantee isn't free. On x86, `seq_cst` loads, relaxed stores and release stores are all a
plain `mov`, but a `seq_cst` **store** becomes an `xchg`, which drains the store buffer. In a
tight single-thread loop on the same VM, a release store took about 0.7 ns and a `seq_cst` store
about 6.5 ns. Read-modify-write operations like `fetch_add` were about 6.5 ns in every order,
because on x86 they always use a `lock` prefix. On ARM the gaps are different, but `seq_cst` is
never cheaper.

## Every atomic in the part 2 pool

With that vocabulary, here's why each operation in [part 2](/blog/cpp-topics/thread-pool/lock-free-queue)
uses the order it does.

### The queue

```cpp
// try_push
std::size_t pos = enqueue_pos_.value.load(std::memory_order_relaxed);         // (a)
const std::size_t seq = cell->seq.load(std::memory_order_acquire);            // (b)
enqueue_pos_.value.compare_exchange_weak(pos, pos + 1,
                                         std::memory_order_relaxed);          // (c)
std::construct_at(cell->ptr(), std::forward<U>(value));
cell->seq.store(pos + 1, std::memory_order_release);                          // (d)

// try_pop
const std::size_t seq = cell->seq.load(std::memory_order_acquire);            // (e)
out = std::move(*cell->ptr());
cell->seq.store(pos + mask_ + 1, std::memory_order_release);                  // (f)
```

| Op | Order | Why |
|---|---|---|
| (a) read `enqueue_pos_` | `relaxed` | Just a guess at a free position. If it's stale, the CAS fails and we retry. |
| (c) CAS on `enqueue_pos_` | `relaxed` | Decides **who** owns a position. It publishes no data, so it needs atomicity only. |
| (d) producer's `seq` store | `release` | **Publishes** the element. The construction above it must be visible before `seq` says "ready". |
| (e) consumer's `seq` load | `acquire` | Pairs with (d). Seeing `seq == pos + 1` guarantees seeing the whole element. |
| (f) consumer's `seq` store | `release` | **Hands the empty cell back.** The move-out and destructor must finish before a producer reuses the storage. |
| (b) producer's `seq` load | `acquire` | Pairs with (f). Seeing the next lap's value guarantees the consumer is done with the old element. |

So the queue has two release/acquire pairs per cell, one in each direction: (d)→(e) carries an
element from producer to consumer, and (f)→(b) carries the empty slot back. The position counters
only arbitrate between threads of the same kind, so they can be relaxed.

The constructor's `cells_[i].seq.store(i, relaxed)` is relaxed for a different reason: it runs
before the queue is shared with any other thread, and starting the worker threads already orders
it before anything they do.

### The pool

```cpp
// submit()
epoch_.fetch_add(1, std::memory_order_seq_cst);                // (g)
if (sleepers_.load(std::memory_order_seq_cst) > 0)             // (h)
  epoch_.notify_one();

// worker_loop()
sleepers_.fetch_add(1, std::memory_order_seq_cst);             // (i)
const auto e = epoch_.load(std::memory_order_seq_cst);         // (j)
if (queue_.try_pop(task)) { /* ... */ }
epoch_.wait(e, std::memory_order_seq_cst);
sleepers_.fetch_sub(1, std::memory_order_relaxed);             // (k)
```

Look at the shape of (g)–(j): the producer **writes `epoch_`, then reads `sleepers_`**; the worker
**writes `sleepers_`, then reads `epoch_`**. That's the store buffering pattern from the
experiment above, with the variables renamed. With release/acquire, both reads could see the old
values: the producer skips the notify because it sees no sleepers, and the worker goes to sleep
because it sees the old epoch. That's a lost wake-up, and a task sitting in the queue with every
worker asleep. That's why these four operations, and only these, are `seq_cst`.

(k) is relaxed because `sleepers_` is only a hint for skipping a system call. Decrementing it is
never what makes a task visible. If a producer sees the old, higher count, the worst case is one
unnecessary `notify_one()`.

## Using it

Build the examples with the rest of the repository:

```bash
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build
./build/examples/store_buffering        # optional argument: number of rounds
```

```text
rounds:          1000000
release/acquire: both read 0 in 2450 rounds
seq_cst:         both read 0 in 0 rounds
```

The release/acquire count varies a lot from run to run (from about 2,000 to about 37,000 per
million here) because it depends on how the two threads happen to line up. The `seq_cst` count is
always 0, and the program exits with an error if it isn't.

To see the data race, build with ThreadSanitizer and run both message passing variants:

```bash
cmake -S . -B build-tsan -DTP_SANITIZER=thread
cmake --build build-tsan --target message_passing message_passing_relaxed
./build-tsan/examples/message_passing           # silent
./build-tsan/examples/message_passing_relaxed   # reports a data race
```

## Key points

- Every memory order gives **atomicity**. The order only controls how *other* memory operations
  are seen around it.
- `relaxed` is right for counters and for operations that only decide ownership. It is wrong as a
  "data is ready" signal, even when tests pass on x86.
- `release` and `acquire` work **in pairs on the same variable**: everything before the release
  is visible after the acquire that reads it. That covers almost all one-way publishing.
- When two threads each **write one variable and then read the other's**, release/acquire allows
  both to read the old values. That pattern needs `seq_cst`, and we measured the difference:
  thousands of "impossible" outcomes per million rounds versus zero.
- Choose the weakest order you can justify, write the justification down next to the code, and
  run ThreadSanitizer in CI.

## What's next

The pool is now correct and fast for small tasks, but every worker still pulls from **one**
shared queue, and the [part 2 results](/blog/cpp-topics/thread-pool/lock-free-queue#results)
showed that contention on it is the remaining cost. Part 4 gives each worker its own queue and
lets idle workers **steal** from busy ones.

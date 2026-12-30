---
layout: post
topic: concurrency
order: 3
title: "C++20 thread pool, part 3: C++ atomic memory ordering options"
nav_title: "Part 3: memory ordering options"
date: 2026-12-16 20:00:00 +0900
blurb: "What relaxed, acquire, release, acq_rel and seq_cst each guarantee, shown with two small experiments, and why every atomic in the part 2 thread pool uses the order it does."
permalink: /blog/cpp-topics/thread-pool/memory-ordering
---

[Part 2](/blog/cpp-topics/thread-pool/lock-free-queue) used four different memory orders and
promised to explain them later. This is that post. Each option gets the same treatment: what it
guarantees, a **small standalone example**, and then **where part 2 uses it** and why. Two of the
examples are experiments you can run, and they show the difference on a real machine. A summary
table at the end lists every atomic operation in the pool.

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
| `consume` | loads | Meant as a cheaper acquire for pointer chains. Compilers treat it as `acquire`, and C++26 deprecates it. See below. |

The one-line summaries hide the important part: `release` and `acquire` do nothing on their own.
They work **in pairs**, on the same atomic variable, and that pair is the topic of most of this
post.

## `relaxed`: atomic, but nothing else

<img src="{{ '/assets/img/content/memory-order/relaxed.svg' | relative_url }}" alt="relaxed: code before and after a relaxed atomic may move across it in either direction; only the operation itself is indivisible" style="width:100%; max-width:760px;" />

### Small example: a counter

```cpp
std::atomic<long> hits{0};

void on_request() {
  hits.fetch_add(1, std::memory_order_relaxed);
}
```

A statistics counter is the classic correct use of `relaxed`. Each increment is atomic, so no
increment is ever lost: four threads doing 100,000 increments each always end at exactly 400,000.
What you give up is any promise about *other* memory: seeing `hits == 100` tells you nothing about
what else the incrementing threads wrote. For a counter nobody reads until later, that's fine.

### The trap: a relaxed "ready" flag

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

### In part 2

```cpp
// queue constructor, before any other thread exists
cells_[i].seq.store(i, std::memory_order_relaxed);

// try_push / try_pop: find and claim a position
std::size_t pos = enqueue_pos_.value.load(std::memory_order_relaxed);   // (a)
enqueue_pos_.value.compare_exchange_weak(pos, pos + 1,
                                         std::memory_order_relaxed);    // (c)

// worker_loop: after waking up
sleepers_.fetch_sub(1, std::memory_order_relaxed);                       // (k)
```

All of these are counters or ownership decisions, never "data is ready" signals:

- **(a)** is just a guess at a free position. If it's stale, the CAS fails and the loop retries.
- **(c)** decides *who* owns a position. It publishes no data, so atomicity is all it needs. Two
  producers can never both win position 7, whatever the memory order.
- The **constructor** store runs before the queue is shared. Starting the worker threads later
  already orders it before anything they do.
- **(k)** only keeps a hint up to date. If a producer sees the old, higher count, the worst case is
  one unnecessary `notify_one()`.

## `release` / `acquire`: publishing data

### Small example: fixing the flag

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

Each half on its own is a one-way barrier. The release store stops earlier writes from moving
down past it; the acquire load stops later reads from moving up past it:

<img src="{{ '/assets/img/content/memory-order/release.svg' | relative_url }}" alt="release: code before the store cannot move below it, code after it may move above it" style="width:100%; max-width:760px;" />

<img src="{{ '/assets/img/content/memory-order/acquire.svg' | relative_url }}" alt="acquire: code after the load cannot move above it, code before it may move below it" style="width:100%; max-width:760px;" />

Put them on the same variable and you get a handoff between two threads:

<img src="{{ '/assets/img/content/memory-order/release-acquire.svg' | relative_url }}" alt="Producer timeline: payload = 42 above a release store of ready; consumer timeline: an acquire load of ready above the read of payload. An arrow from the store to the load is labelled synchronizes-with; writes can't sink below the release and reads can't rise above the acquire" style="width:100%; max-width:760px;" />

Two details matter in practice:

- The pair must be on the **same atomic variable**, and the acquire must **read the value the
  release wrote** (or a later one in that variable's history). An acquire load of some other
  atomic proves nothing.
- It's one-way. Code *after* a release store may still move *before* it, and code *before* an
  acquire load may still move *after* it. That's what makes these orders cheaper than `seq_cst`.

### In part 2

```cpp
// try_push: the producer fills the cell, then publishes it
std::construct_at(cell->ptr(), std::forward<U>(value));
cell->seq.store(pos + 1, std::memory_order_release);                // (d)

// try_pop: the consumer checks the cell, then reads it
const std::size_t seq = cell->seq.load(std::memory_order_acquire);  // (e)
out = std::move(*cell->ptr());
std::destroy_at(cell->ptr());
cell->seq.store(pos + mask_ + 1, std::memory_order_release);        // (f)

// try_push, one lap later: is the cell free again?
const std::size_t seq = cell->seq.load(std::memory_order_acquire);  // (b)
```

This is the flag example twice over, with `seq` playing the role of `ready`:

- **(d) → (e)** carries an **element** from producer to consumer. The release store comes after
  `construct_at`, so a consumer whose acquire load sees `seq == pos + 1` also sees the whole,
  constructed element. That's `payload` and `ready` again.
- **(f) → (b)** carries the **empty cell** back. The consumer's move and destructor come before
  its release store, so a producer whose acquire load sees the next lap's value knows nobody is
  still reading the old element when it constructs a new one in the same storage.

Each cell's `seq` is the only variable used for publishing, and every pair is on that same
variable, which is exactly the rule from the small example.

## `acq_rel`: both halves in one operation

<img src="{{ '/assets/img/content/memory-order/acq-rel.svg' | relative_url }}" alt="acq_rel: nothing may cross a read-modify-write in either direction" style="width:100%; max-width:760px;" />

### Small example: a reference count

```cpp
struct Node {
  std::atomic<int> refs{1};
  int value = 0;
};

void release_ref(Node* n) {
  if (n->refs.fetch_sub(1, std::memory_order_acq_rel) == 1)  // last owner?
    delete n;
}
```

Several threads share a `Node`. Each one may write to it, then drops its reference. Whoever drops
the last reference deletes it. The `fetch_sub` needs both halves:

- **release**: my writes to the node must be visible before my decrement, so they can't still be
  in flight when another thread deletes the node.
- **acquire**: if I'm the last owner, I must see every other owner's writes (and their
  decrements) before I run the destructor.

A read-modify-write like `fetch_sub` reads and writes in one step, so `acq_rel` gives both. Change
it to `relaxed` and ThreadSanitizer reports a data race between one thread's write to `value` and
the other thread's `delete`, in 5 runs out of 5. This is the pattern `std::shared_ptr` uses
internally.

### In part 2

Part 2 doesn't use `acq_rel`, and it's worth seeing why. The obvious candidate is the CAS that
claims a position, (c). But that CAS doesn't hand over any data: the element is published by the
release store on `seq` *after* the CAS, and read only after the matching acquire load. Making the
CAS `acq_rel` would cost nothing on x86 (every `lock cmpxchg` is a full barrier there) but would
add ordering the algorithm never relies on, and it would hide which operation actually does the
publishing.

## `consume`: don't use it

<img src="{{ '/assets/img/content/memory-order/consume.svg' | relative_url }}" alt="consume: only reads that depend on the loaded pointer are kept after the load; independent reads may still move above it" style="width:100%; max-width:760px;" />

```cpp
Node* p = head.load(std::memory_order_consume);
int x = p->data;     // depends on p: ordered after the load
int y = counter;     // doesn't depend on p: not ordered
```

`consume` was meant to be a cheaper `acquire` for linked data structures. Only reads that
**depend** on the loaded value, like `p->data`, are ordered after the load. On ARM and POWER the
hardware already orders a dependent read, so no fence instruction is needed. The idea was sound,
but tracking dependencies through an optimizing compiler turned out to be impractical. Every major
compiler simply treats `consume` as `acquire`, and C++26 deprecates it. Write `acquire`.

Part 2 doesn't use it.

## `seq_cst`: one order for everyone

### Small example: store buffering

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

<img src="{{ '/assets/img/content/memory-order/seq-cst.svg' | relative_url }}" alt="seq_cst: the operations of threads A and B are interleaved into one global order that both threads agree on" style="width:100%; max-width:760px;" />

With `seq_cst`, all four operations fall into one total order that both threads agree on. One of
the two stores is first in that order, so the load in the other thread, which comes after its own
store, must see it. "Both read 0" becomes impossible, and the program checks that it never
happens.

This guarantee isn't free. On x86, `seq_cst` loads, relaxed stores and release stores are all a
plain `mov`, but a `seq_cst` **store** becomes an `xchg`, which drains the store buffer. In a
tight single-thread loop on the same VM, a release store took about 0.7 ns and a `seq_cst` store
about 6.5 ns ([how it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }})). Read-modify-write operations like `fetch_add` were about 6.5 ns in every order,
because on x86 they always use a `lock` prefix. On ARM the gaps are different, but `seq_cst` is
never cheaper.

### In part 2

```cpp
// submit()
epoch_.fetch_add(1, std::memory_order_seq_cst);       // (g) write epoch_
if (sleepers_.load(std::memory_order_seq_cst) > 0)    // (h) read sleepers_
  epoch_.notify_one();

// worker_loop()
sleepers_.fetch_add(1, std::memory_order_seq_cst);    // (i) write sleepers_
const auto e = epoch_.load(std::memory_order_seq_cst);  // (j) read epoch_
if (queue_.try_pop(task)) { /* ... */ }
epoch_.wait(e, std::memory_order_seq_cst);
```

Look at the shape of (g)–(j): the producer **writes `epoch_`, then reads `sleepers_`**; the worker
**writes `sleepers_`, then reads `epoch_`**. That's the store buffering example with the
variables renamed: `epoch_` is `x`, `sleepers_` is `y`.

With release/acquire, both reads could see the old values, just as both loads read 0 in the
experiment. The producer would skip the notify because it sees no sleepers, and the worker would
go to sleep because it sees the old epoch. That's a lost wake-up: a task sitting in the queue with
every worker asleep. With `seq_cst`, at least one of the two reads must see the other side's
write, so either the producer notifies or the worker's re-check finds the task. These four
operations, and only these, need `seq_cst`.

## Summary: every atomic in the part 2 pool

| Operation | Order | Section |
|---|---|---|
| `seq` init in the constructor | `relaxed` | relaxed: before sharing |
| (a) read `enqueue_pos_` / `dequeue_pos_` | `relaxed` | relaxed: a guess |
| (c) CAS on the position | `relaxed` | relaxed: ownership only |
| (d) producer stores `seq = pos + 1` | `release` | release/acquire: publish element |
| (e) consumer loads `seq` | `acquire` | release/acquire: pairs with (d) |
| (f) consumer stores `seq = pos + capacity` | `release` | release/acquire: hand cell back |
| (b) producer loads `seq` | `acquire` | release/acquire: pairs with (f) |
| (g)–(j) `epoch_` / `sleepers_` handshake | `seq_cst` | seq_cst: store buffering |
| (k) `sleepers_.fetch_sub` | `relaxed` | relaxed: a hint |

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

## Quick review

**What does `memory_order_relaxed` guarantee?** Atomicity of that one operation, and a single
order of modifications for that variable. Nothing about other memory around it. Good for counters
and statistics; wrong for "the data is ready" flags.

**When do you need acquire/release?** To publish data: write the data, then `store(release)` a
flag; the reader `load(acquire)`s the flag and then reads the data. Everything written before the
release is visible after an acquire that sees it. Both sides must use the same atomic variable.

**When is acquire/release not enough?** When two threads each write one variable and then read
the other's (Dekker, store-buffer pattern). Release/acquire allows both to see the old values;
the experiment here saw thousands of such outcomes per million rounds. `seq_cst` forbids it.

**Is `volatile` enough for thread communication in C++?** No. `volatile` stops the compiler from
removing accesses but gives no atomicity and no ordering between threads. A data race on a
`volatile` is still undefined behavior.

**Tests pass on x86. Why might the code still be wrong?** x86 is strongly ordered, so many
`relaxed` mistakes never show up there, but ARM (phones, Apple M-series, Graviton) reorders more.
The compiler can also reorder. Use ThreadSanitizer and argue from the memory model.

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

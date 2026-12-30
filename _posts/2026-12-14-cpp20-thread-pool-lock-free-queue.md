---
layout: post
topic: concurrency
order: 2
title: "C++20 thread pool, part 2: a lock-free MPMC queue"
nav_title: "Part 2: a lock-free MPMC queue"
date: 2026-12-14 20:00:00 +0900
blurb: "Replacing the mutex-protected queue with a lock-free ring buffer, piece by piece: the queue, push and pop, the producer and consumer sides of the pool, shutdown, and what the benchmarks say."
permalink: /blog/cpp-topics/thread-pool/lock-free-queue
redirect_from:
  - /blog/cpp20-thread-pool/lock-free-queue
  - /cpp-topics/thread-pool/lock-free-queue
---

<img src="{{ '/assets/img/content/mpmc/mpmc-overview.svg' | relative_url }}" alt="Producers push tasks into a bounded queue, consumers pop them" style="width:100%; max-width:720px;" />

In [part 1](/blog/cpp-topics/thread-pool/baseline), the baseline pool spent about 16 µs per task
on scheduling when the tasks themselves did nothing. This part replaces its mutex-protected queue
with a lock-free one, walks through the code one piece at a time, and measures what actually
changed.

Full code: [`mpmc_queue.hpp`](https://github.com/SungjaeJung1031/cpp-thread-pool/blob/main/include/tp/mpmc_queue.hpp)
and [`lock_free_thread_pool.hpp`](https://github.com/SungjaeJung1031/cpp-thread-pool/blob/main/include/tp/lock_free_thread_pool.hpp).

## The big picture

A thread pool is the producer-consumer pattern:

- **Producers** are any threads that call `submit()`. They create tasks.
- **The queue** holds tasks that haven't run yet. Here it's an **MPMC** queue: multi-producer,
  multi-consumer, because any number of threads may push and any number of workers may pop at the
  same time.
- **Consumers** are the worker threads. Each one loops: pop a task, run it, repeat.

The queue in the middle must deliver every task **exactly once**, never let a consumer see a
**half-written** task, let consumers **wait** when there's nothing to do, **shut down** cleanly,
and keep memory **bounded**. [Part 1](/blog/cpp-topics/thread-pool/baseline) met all of these with one mutex. This part keeps the same
guarantees without a lock.

## Compare-and-swap in one minute

Lock-free code is built on one hardware primitive,
[compare-and-swap (CAS)](https://en.wikipedia.org/wiki/Compare-and-swap): *"if the value is still
what I expect, replace it and report success; otherwise change nothing and tell me the current
value"*, done as one indivisible step.

```cpp
int expected = counter.load();
while (!counter.compare_exchange_weak(expected, expected + 1)) {
  // another thread changed counter first; `expected` now holds the new value, so retry
}
```

<img src="{{ '/assets/img/content/mpmc/cas.svg' | relative_url }}" alt="Top: CAS compares counter with expected; if equal it writes desired and returns true, otherwise it copies counter into expected and returns false. Bottom: threads A and B both load 5, A's CAS writes 6, B's CAS fails and gets 6, B retries and writes 7." style="width:100%; max-width:760px;" />

When two threads race, exactly one CAS succeeds and the other retries. Nobody waits on a lock. On
x86 this is a single `lock cmpxchg` instruction. `compare_exchange_weak` may fail spuriously on
some CPUs, which is harmless inside a retry loop, so loops use `weak`.

## The queue: `MpmcQueue`

The queue is Dmitry Vyukov's bounded MPMC queue: a fixed-size ring buffer where every cell carries
a sequence number.

### Members

```cpp
template <class T, bool PadIndices = true>
class MpmcQueue {
  struct Cell {
    std::atomic<std::size_t> seq;
    alignas(T) std::byte storage[sizeof(T)];
    T* ptr();                         // storage, seen as a T
  };

  const std::size_t mask_;            // capacity - 1 (capacity is a power of two)
  std::unique_ptr<Cell[]> cells_;     // the ring buffer
  Index enqueue_pos_;                 // next position a producer will claim
  Index dequeue_pos_;                 // next position a consumer will claim
};
```

Here is the object in memory, in the middle of a run (two items pushed, none popped yet):

<img src="{{ '/assets/img/content/mpmc/mpmc-members.svg' | relative_url }}" alt="MpmcQueue members: mask_, cells_ pointer, enqueue_pos_ and dequeue_pos_ on separate cache lines, pointing into a ring of 4 cells" style="width:100%; max-width:760px;" />

- `cells_`: the ring. Position `p` lives in cell `p & mask_`, which is `p % capacity` without a
  division, because the capacity is rounded up to a power of two.
- `Cell::seq`: the heart of the design. It says whether the cell is ready to be written or read,
  **and for which lap** around the ring.
- `Cell::storage`: raw bytes for one `T`. The element is constructed in place on push and destroyed
  on pop, so `T` doesn't need a default constructor.
- `enqueue_pos_` / `dequeue_pos_`: counters that only ever increase. Producers fight only over the
  first, consumers only over the second. `Index` wraps each in a struct aligned to 64 bytes so the
  two counters sit on different cache lines. Why that matters is covered in
  [alignas and false sharing](/blog/cpp-topics/alignas-false-sharing).

#### Why `p & mask_` is the same as `p % capacity`

The constructor rounds the capacity up to a power of two and stores `capacity - 1` as the mask:

```cpp
explicit MpmcQueue(std::size_t capacity)
    : mask_(std::bit_ceil(capacity < 2 ? std::size_t{2} : capacity) - 1),
      cells_(std::make_unique<Cell[]>(mask_ + 1)) {
  for (std::size_t i = 0; i <= mask_; ++i)
    cells_[i].seq.store(i, std::memory_order_relaxed);
}
```

`std::bit_ceil` (C++20, `<bit>`) returns the smallest power of two that is `>=` its argument, so
asking for 1000 slots gives 1024. A power of two has exactly one bit set, and subtracting 1 turns
every bit below it on. For capacity 8:

| | binary | decimal |
|---|---|---:|
| capacity | `1000` | 8 |
| `mask_ = capacity - 1` | `0111` | 7 |
| position `p` | `1101` | 13 |
| `p & mask_` | `0101` | 5 |
| `p % 8` | | 5 |

`p % 8` is the remainder after removing all multiples of 8, and the multiples of 8 are exactly the
bits at position 3 and above. `& 0111` clears those bits and keeps the low three, so it computes the
same remainder. The difference is cost: an AND is a single cycle, while an integer division is
tens of cycles on x86, and this runs on every push and pop. That is also why the positions can grow
forever: the mask folds any `p` back into `[0, capacity)`, and after wraparound at 2<sup>64</sup>
the low bits still line up because 2<sup>64</sup> is a multiple of the capacity.

#### The `Index` wrapper

```cpp
inline constexpr std::size_t kCacheLine = 64;

struct alignas(PadIndices ? kCacheLine : alignof(std::atomic<std::size_t>)) Index {
  std::atomic<std::size_t> value{0};
};
```

`Index` is just one atomic counter, but `alignas(64)` changes its layout: the struct must start on a
64-byte boundary, and its size is rounded up to 64 so the next member starts on a new boundary too.
So `enqueue_pos_` and `dequeue_pos_` each get a whole cache line:

| Member | Offset (padded) | Offset (`PadIndices = false`) |
|---|---:|---:|
| `mask_`, `cells_` | 0, 8 | 0, 8 |
| `enqueue_pos_` | 64 | 16 |
| `dequeue_pos_` | 128 | 24 |
| `sizeof(MpmcQueue<int>)` | 192 | 32 |

Without padding the two counters share one 64-byte line. Every producer CAS on `enqueue_pos_` then
invalidates that line in the consumers' caches, even though they only touch `dequeue_pos_`. With
padding, producers and consumers contend only among themselves. The `PadIndices` template
parameter exists only so the benchmark can measure both layouts; in the queue microbenchmark below,
padding is worth 15 to 25%. The full story, with a measurement, is in
[alignas and false sharing](/blog/cpp-topics/alignas-false-sharing).

### What the sequence number means

At construction, cell `i` gets `seq = i`. Then, for a thread working at position `pos`:

| Who | Ready when | Too early (`seq` smaller) | Too late (`seq` bigger) |
|---|---|---|---|
| Producer | `seq == pos`: free for this lap, write here | last lap's item not read yet: **full** | another producer took `pos`: reload and retry |
| Consumer | `seq == pos + 1`: written, read here | not written yet: **empty** | another consumer took `pos`: reload and retry |

Here's a short run with capacity 4. Each row shows the four cells after that step; the red
outline marks the cell the step touched.

<img src="{{ '/assets/img/content/mpmc/mpmc-sequence.svg' | relative_url }}" alt="Five steps on a capacity-4 queue: two pushes, two pops, then a pop that finds the queue empty, with each cell's seq value" style="width:100%; max-width:760px;" />

After step 3, cell 0 has `seq = 4`: it now waits for the producer on the **next lap** (position 4).
If that producer arrived while cell 0 still held an unread item, it would see `seq = 1 < 4` and
report full. One number answers both "is it ready?" and "is this the right lap?".

### `try_push`

```cpp
Cell* cell;
std::size_t pos = enqueue_pos_.value.load(std::memory_order_relaxed);
while (true) {
  cell = &cells_[pos & mask_];
  const std::size_t seq = cell->seq.load(std::memory_order_acquire);   // (1)
  const auto diff = (intptr_t)seq - (intptr_t)pos;
  if (diff == 0) {
    if (enqueue_pos_.value.compare_exchange_weak(pos, pos + 1,           // (2)
                                                 std::memory_order_relaxed))
      break;
  } else if (diff < 0) {
    return false;                                                      // (3)
  } else {
    pos = enqueue_pos_.value.load(std::memory_order_relaxed);          // (4)
  }
}
std::construct_at(cell->ptr(), std::forward<U>(value));               // (5)
cell->seq.store(pos + 1, std::memory_order_release);                  // (6)
return true;
```

<img src="{{ '/assets/img/content/mpmc/try-push-flow.svg' | relative_url }}" alt="Flowchart of try_push: load seq, compare with pos; full returns false, free cell is claimed with CAS, too late reloads pos; the winner constructs the element and publishes seq = pos + 1" style="width:100%; max-width:760px;" />

1. Read the cell's sequence number for our candidate position.
2. If the cell is free (`diff == 0`), try to **claim the position** with CAS. If another producer
   claimed it first, the CAS fails, reloads `pos`, and we loop.
3. If `seq` is behind (`diff < 0`), the cell still holds last lap's item: the queue is **full**.
   Return immediately and let the caller decide what to do.
4. If `seq` is ahead, another producer already used this position. Reload and try the next one.
5. We own the cell now, so no one else can touch it. Construct the element in place.
   [`std::forward`](/blog/cpp-topics/cpp-techniques/value-categories#forwarding-references) moves `value` if the caller
   passed a temporary or a `std::move`d object, and copies it otherwise.
6. **Publish**: set `seq = pos + 1`, telling consumers "this cell is ready".

The memory orderings matter. The CAS in step 2 is `relaxed` because it only decides *who* owns a
position; it doesn't publish data. The `release` store in step 6 pairs with the consumer's
`acquire` load, and that pair is what guarantees a consumer never sees a half-written element.
(What each ordering option means is covered in part 3,
[C++ atomic memory ordering options](/blog/cpp-topics/thread-pool/memory-ordering).)

### `try_pop`

```cpp
Cell* cell;
std::size_t pos = dequeue_pos_.value.load(std::memory_order_relaxed);
while (true) {
  cell = &cells_[pos & mask_];
  const std::size_t seq = cell->seq.load(std::memory_order_acquire);   // (1)
  const auto diff = (intptr_t)seq - (intptr_t)(pos + 1);
  if (diff == 0) {
    if (dequeue_pos_.value.compare_exchange_weak(pos, pos + 1,           // (2)
                                                 std::memory_order_relaxed))
      break;
  } else if (diff < 0) {
    return false;                                                      // (3)
  } else {
    pos = dequeue_pos_.value.load(std::memory_order_relaxed);
  }
}
out = std::move(*cell->ptr());                                         // (4)
std::destroy_at(cell->ptr());
cell->seq.store(pos + mask_ + 1, std::memory_order_release);          // (5)
return true;
```

<img src="{{ '/assets/img/content/mpmc/try-pop-flow.svg' | relative_url }}" alt="Flowchart of try_pop: load seq, compare with pos + 1; empty returns false, ready cell is claimed with CAS, too late reloads pos; the winner moves the element out and sets seq = pos + capacity" style="width:100%; max-width:760px;" />

It's the mirror image of push:

1. The `acquire` load pairs with the producer's `release` store, so if we see `seq == pos + 1`,
   we also see the fully constructed element.
2. Claim the position with CAS, exactly like push.
3. If the producer hasn't published this position yet, the queue is **empty**.
4. Move the element out and destroy the original in the cell.
5. Hand the cell to the **next lap**: `seq = pos + capacity` is exactly the value a producer at
   position `pos + capacity` is waiting for.

## The pool: `LockFreeThreadPool`

### Members

```cpp
class LockFreeThreadPool {
  using Task = std::function<void()>;
  static constexpr int kSpinTries = 64;

  MpmcQueue<Task> queue_;
  alignas(kCacheLine) std::atomic<std::uint32_t> epoch_{0};
  alignas(kCacheLine) std::atomic<int> sleepers_{0};
  std::vector<std::jthread> workers_;   // last: joined before the rest is destroyed
};
```

- `queue_`: the lock-free queue from above, holding `std::function<void()>` tasks.
- `epoch_`: a counter that producers bump on every submit. Sleeping workers wait on it with
  C++20 `std::atomic::wait`, which replaces the condition variable from [part 1](/blog/cpp-topics/thread-pool/baseline#members).
- `sleepers_`: how many workers are asleep, so producers can skip the wake-up call when nobody
  needs it.
- `workers_`: the consumer threads, declared last for the same reason as in [part 1](/blog/cpp-topics/thread-pool/baseline#members).

### `std::atomic::wait` and the epoch counter

Before reading `submit()` and `worker_loop()`, two pieces need explaining: the C++20 waiting API
and the `epoch_` counter it waits on.

```cpp
std::atomic<std::uint32_t> x{0};
x.wait(0);        // sleep while x == 0; returns at once if x != 0
x.notify_one();   // wake one thread sleeping on x
```

`x.wait(old)` first compares the current value with `old`. If they already differ, it returns
immediately without sleeping. If they are equal, the thread sleeps in the kernel until another
thread calls `notify_one()` or `notify_all()`. After waking it compares again and goes back to
sleep if the value still equals `old`. It does the job of part 1's `condition_variable` and mutex
with a single atomic; on Linux it is built on a futex.

`wait` can only watch one atomic variable, and the queue has no single variable that means "not
empty". So the pool keeps a separate counter, `epoch_`, purely to wait on. It doesn't count tasks.
Every successful `submit()` bumps it by one, and the only question that matters is *has it changed
since I last read it?*

An analogy helps. The queue is a mailbox with a number board above it and a doorbell beside it.
The producer and the worker are separate threads, so both columns run **at the same time**. The
usual order is that the worker finds the mailbox empty and goes through (a) to (d) first, then the
producer does (1) to (3) and the bell wakes the sleeping worker. The bell doesn't start step (a).
Other interleavings are possible, and the box at the bottom shows why none of them loses a task:

<img src="{{ '/assets/img/content/mpmc/mailbox.svg' | relative_url }}" alt="Mailbox analogy: the producer drops a letter, turns the number up and rings the bell only if the sleeping sign is out; the worker hangs the sign, remembers the number, checks the mailbox once more, then sleeps until the number changes" style="width:100%; max-width:760px;" />

| Analogy | Code |
|---|---|
| mailbox | the queue (`try_push` / `try_pop`) |
| number board | `epoch_` |
| "sleeping" sign | `sleepers_` |
| doorbell | `epoch_.notify_one()` |
| "sleep until the number changes from 7" | `epoch_.wait(7)` |

A full run, starting with `epoch_ = 7` and an empty queue:

1. The worker's fast path and its 64 spins all find the queue empty.
2. The worker sets `sleepers_` to 1, reads `e = 7`, checks the queue once more (still empty) and
   calls `epoch_.wait(7)`, which puts it to sleep.
3. The producer pushes a task, sets `epoch_` to 8, sees `sleepers_ == 1`, and calls `notify_one()`.
4. The worker wakes, sees 8 != 7, and returns from `wait`. It sets `sleepers_` back to 0, loops
   around, and `try_pop` gets the task.

If the task had arrived between step 2's read of `epoch_` and the call to `wait`, `epoch_` would
already be 8, so `wait(7)` would return at once: the wake-up can't be lost. When the pool is busy,
none of this runs. Workers take tasks on the fast path and never touch `epoch_`, `sleepers_` or the
kernel.

### `submit()`: the producer side

```cpp
auto task = std::make_shared<std::packaged_task<R()>>(/* f and args */);
std::future<R> result = task->get_future();
Task wrapped = [task = std::move(task)] { (*task)(); };

while (!queue_.try_push(std::move(wrapped))) {
  std::this_thread::yield();                      // full: backpressure
}
epoch_.fetch_add(1, std::memory_order_seq_cst);   // "something changed"
if (sleepers_.load(std::memory_order_seq_cst) > 0) {
  epoch_.notify_one();                            // only if someone is asleep
}
return result;
```

<img src="{{ '/assets/img/content/mpmc/submit-flow.svg' | relative_url }}" alt="Flowchart of submit: try_push with yield on full, then epoch_++, then notify_one only if sleepers_ > 0" style="width:100%; max-width:760px;" />

Wrapping the callable in a `packaged_task` is unchanged from [part 1](/blog/cpp-topics/thread-pool/baseline#submit-the-producer-side). What's new:

- If the queue is full, `submit()` **yields and retries**. That's the backpressure policy: a fast
  producer slows down instead of growing memory without bound.
- `notify_one()` is a system call when a thread is actually waiting, so it's **skipped when no
  worker is asleep**. [Part 1](/blog/cpp-topics/thread-pool/baseline#submit-the-producer-side) paid for a notify on every submit.

### `worker_loop()`: the consumer side

```cpp
while (true) {
  if (queue_.try_pop(task)) { task(); continue; }          // 1. fast path

  bool got = false;                                       // 2. spin briefly
  for (int i = 0; i < kSpinTries && !got; ++i) {
    std::this_thread::yield();
    got = queue_.try_pop(task);
  }
  if (got) { task(); continue; }

  if (st.stop_requested()) return;                        // drained and stopping

  sleepers_.fetch_add(1, std::memory_order_seq_cst);      // 3. sleep
  const auto e = epoch_.load(std::memory_order_seq_cst);
  if (queue_.try_pop(task)) {
    sleepers_.fetch_sub(1, std::memory_order_relaxed);
    task(); continue;
  }
  if (!st.stop_requested()) epoch_.wait(e, std::memory_order_seq_cst);
  sleepers_.fetch_sub(1, std::memory_order_relaxed);
}
```

<img src="{{ '/assets/img/content/mpmc/worker-loop.svg' | relative_url }}" alt="worker_loop in three stages: fast-path try_pop, spin with yield, then sleepers_++, read epoch, re-check, epoch_.wait, sleepers_--" style="width:100%; max-width:760px;" />

A worker goes through three stages, from cheapest to most expensive:

1. **Fast path**: pop and run. When the pool is busy, workers never leave this line.
2. **Spin**: retry 64 times with `yield()`. If a task arrives within a few hundred nanoseconds,
   the worker avoids falling asleep and being woken through the kernel.
3. **Sleep**: register as a sleeper, re-check the queue once more, then `epoch_.wait(e)`, which
   sleeps until `epoch_` changes from `e`.

The order of operations in step 3 is what makes skipping `notify_one()` safe. Line up the two
sides:

```text
worker:    sleepers++   ->  e = epoch    ->  try_pop  ->  wait(e)
producer:  push         ->  epoch++      ->  if (sleepers > 0) notify
```

<img src="{{ '/assets/img/content/mpmc/handshake.svg' | relative_url }}" alt="Two possible global orders: either the producer sees the sleeper and notifies, or the worker sees the new epoch and finds the task on its re-check" style="width:100%; max-width:760px;" />

With `seq_cst`, all of these operations fall into one global order, so one of two things must be
true. Either the producer's `sleepers` load sees the worker, and it notifies. Or the worker's
`epoch` load sees the producer's increment, which happened after the push, so the re-check finds
the task (or `wait(e)` returns immediately because the value already changed). There's no
interleaving where the worker sleeps next to a non-empty queue. This is the classic Dekker pattern, and
one of the few places where `seq_cst` is genuinely required.

### Shutdown: the destructor

```cpp
~LockFreeThreadPool() {
  for (auto& w : workers_) w.request_stop();
  wake_all();          // epoch_++ and notify_all()
  workers_.clear();    // join, before queue_ is destroyed
}
```

Stop is requested first, then every sleeper is woken. A worker exits only when stop was requested
**and** its last `try_pop` failed, so queued tasks are still drained, the same guarantee as in
[part 1](/blog/cpp-topics/thread-pool/baseline#shutdown-the-destructor).

## Using it

```cpp
#include <tp/lock_free_thread_pool.hpp>

tp::LockFreeThreadPool pool;                     // one worker per hardware thread
std::vector<std::future<int>> results;
for (int i = 0; i < 1000; ++i) {
  results.push_back(pool.submit([](int x) { return x * x; }, i));
}
for (auto& r : results) std::cout << r.get() << '\n';
```

The interface is identical to the [part 1](/blog/cpp-topics/thread-pool/baseline#using-it) pool, so the two are drop-in replacements for each other.

## Testing it

The same test suite runs against both pools with GoogleTest typed tests. The queue has its own
tests, the most important being a stress test: 4 producers and 4 consumers push and pop 200,000
distinct values through a 64-slot queue (small on purpose, so the full and empty paths run
constantly), and the test checks **every value was popped exactly once**. CI runs everything under
ThreadSanitizer, which understands `std::atomic` orderings and flags missing synchronization.

## Results

Pool benchmark, 1,000 tasks per batch on a 4-vCPU VM (median of 3). `N` is how much work each
task does: `N` iterations of a small xorshift loop, the same as in
[part 1](/blog/cpp-topics/thread-pool/baseline#results). `N = 0` is an empty task, so the time is
pure scheduling overhead; `N = 100` is about 0.2 µs of work; `N = 10,000` is about 21 µs. The times are for the whole
batch, so lower is better ([how it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }})):

| Work per task (N) | Mutex pool | Lock-free pool | Lock-free, no spinning |
|---:|---:|---:|---:|
| 0 | 16,165 µs | 783 µs | 6,753 µs |
| 100 | 14,253 µs | 802 µs | 6,340 µs |
| 10,000 | 6,627 µs | 6,422 µs | 6,294 µs |

The third column is the honest one. With spinning turned off, the lock-free pool is about
**2.4x** faster than the mutex pool. Spinning brings it to about **20x**. So most of the 16 µs per
task in [part 1](/blog/cpp-topics/thread-pool/baseline#results) wasn't the lock, it was **workers falling asleep and being woken through the
kernel**. Spinning trades CPU time for latency, which is the right call for a throughput pool and
the wrong one on a laptop battery. For large tasks the designs are equal, because busy workers never
sleep.

A queue-only microbenchmark (each thread does push + pop pairs on one shared queue, ns per pair)
shows the other surprise:

| Threads | Mutex queue | Lock-free, padded | Lock-free, unpadded |
|---:|---:|---:|---:|
| 1 | 44 | 16 | 18 |
| 2 | 541 | 343 | 361 |
| 4 | 584 | 995 | 1,195 |
| 8 | 986 | 3,126 | 4,220 |

**Lock-free is not automatically faster.** With one or two threads it wins clearly. At four and
eight threads all hammering one queue, it's slower than the mutex: every thread fights over the
same two index cache lines, failed CASes retry, and the lines bounce between cores. A mutex, by
contrast, puts losers to sleep, so fewer threads contend at once. Lock-free guarantees *progress*
(no thread can block everyone else), not speed.

**Padding helps.** Putting `enqueue_pos_` and `dequeue_pos_` on separate 64-byte cache lines
with [`alignas(64)`](/blog/cpp-topics/alignas-false-sharing) cuts the time by 15 to 25% at 4 and 8
threads, because producers and consumers stop invalidating each other's cache line, a problem
known as [false sharing](/blog/cpp-topics/alignas-false-sharing).

## Quick review

**Is lock-free always faster than a mutex?** No. Lock-free guarantees *progress* (a stalled
thread can't block the others), not speed. Measured here, the lock-free queue won with one or two
threads and lost at four and eight, where every thread fought over the same index cache lines.

**What's the difference between lock-free and wait-free?** Lock-free: some thread always makes
progress, but one thread can retry a failed CAS forever. Wait-free: every thread finishes in a
bounded number of steps. This queue is lock-free.

**How does a bounded MPMC ring buffer know a cell is ready?** Each cell has a sequence number.
A producer claims a position with CAS, writes the value, then publishes it by storing the next
sequence number with `release`. A consumer `acquire`-loads that number before reading the value.

**Where did the speed-up actually come from?** From not putting workers to sleep. With spinning
off, the lock-free pool was 2.4x faster than the mutex pool; with spinning, 20x. Sleep and
wake-up through the kernel was most of the original 16 µs per task.

**Why pad the head and tail indices?** Producers write one and consumers the other. On the same
cache line every write invalidates the other side's copy (false sharing). Padding saved 15 to 25%
at four and eight threads.

## Key points

- The queue's only real synchronization is one **release/acquire pair** on each cell's sequence
  number. The CAS on the counters is `relaxed`; it only decides ownership.
- Per-cell **sequence numbers** tell a thread both whether a cell is ready and whether it belongs
  to the current lap, without any lock.
- The queue never blocks. The **pool** decides how to wait: fast path, spin, then sleep on
  `std::atomic::wait`.
- Skipping unnecessary wake-ups is safe only because of a `seq_cst` **Dekker handshake** between
  `submit()` and the worker.
- Measured, the big win came from **avoiding sleep/wake round trips**, and lock-free can **lose**
  under heavy contention. Measure before and after.

## What's next

Both results point the same way: the remaining cost is many threads sharing **one** queue.
Per-worker queues with work stealing (part 4) attack that directly. Before that, part 3, [C++ atomic memory ordering options](/blog/cpp-topics/thread-pool/memory-ordering), looks at
memory ordering itself: what `relaxed`, `acquire`, `release` and `seq_cst` each guarantee, where
`relaxed` is safe in this code, and where it would silently break it.

---
layout: post
topic: concurrency
order: 1
title: "C++20 thread pool, part 1: the baseline"
nav_title: "Part 1: the baseline"
date: 2026-12-13 10:30:00 +0900
blurb: "A mutex-based thread pool with std::jthread and std::stop_token, piece by piece: the members, submit, the worker loop, shutdown, the tests, and the first benchmark numbers."
permalink: /blog/cpp-topics/thread-pool/baseline
redirect_from:
  - /blog/cpp20-thread-pool/baseline
  - /cpp-topics/thread-pool/baseline
---

<img src="{{ '/assets/img/content/mpmc/mpmc-overview.svg' | relative_url }}" alt="Producers push tasks into a queue, worker threads pop and run them" style="width:100%; max-width:720px;" />

The first version of [cpp-thread-pool](https://github.com/SungjaeJung1031/cpp-thread-pool) is
deliberately simple: one shared queue protected by one mutex. Every later optimization is measured
against it, so it has to be correct and easy to reason about. This page walks through the code one
piece at a time.

Full code: [`thread_pool.hpp`](https://github.com/SungjaeJung1031/cpp-thread-pool/blob/main/include/tp/thread_pool.hpp).

## The big picture

A thread pool is the producer-consumer pattern:

- **Producers** are any threads that call `submit()`. They package a function into a task and
  put it in the queue.
- **The queue** holds tasks that haven't run yet. Several threads may push and several workers
  may pop at the same time.
- **Consumers** are the worker threads, created once and reused. Each one loops: wait for a task,
  take it, run it.

Reusing threads is the whole point. Creating a thread costs tens of microseconds; handing a task to
an existing one should cost much less. The queue in the middle has to deliver every task **exactly
once**, let workers **sleep** when there's nothing to do, and **shut down** without losing work.

## Members

```cpp
class ThreadPool {
  std::mutex mutex_;
  std::condition_variable_any cv_;
  std::queue<std::function<void()>> tasks_;
  std::vector<std::jthread> workers_;  // must stay last
};
```

- `tasks_`: the pending tasks. `std::queue` is **not** thread-safe, so every access goes through
  the mutex.
- `mutex_`: protects `tasks_`. Only one thread at a time may push or pop.
- `cv_`: lets idle workers sleep until a task arrives. It's `condition_variable_any` rather than
  `condition_variable` because only the `_any` version can also wake up on a C++20 `stop_token`.
- `workers_`: the worker threads. `std::jthread` (C++20) joins automatically in its destructor and
  carries a `stop_token` for cooperative shutdown.

**The declaration order is part of the design.** C++ destroys members in reverse order, so
`workers_` is destroyed first. Each `jthread` requests stop and joins, which means every worker has
finished before the queue, condition variable, and mutex it uses are destroyed. Declare
`workers_` first and the threads would touch a destroyed mutex during shutdown.

## The constructor

```cpp
explicit ThreadPool(std::size_t thread_count = default_thread_count()) {
  if (thread_count == 0) thread_count = 1;
  workers_.reserve(thread_count);
  for (std::size_t i = 0; i < thread_count; ++i) {
    workers_.emplace_back([this](std::stop_token st) { worker_loop(st); });
  }
}
```

The default is one worker per hardware thread. When the lambda's first parameter is a
`std::stop_token`, `std::jthread` passes in its own token automatically, so each worker can be told
to stop without any extra flag.

## `submit()`: the producer side

```cpp
template <class F, class... Args>
  requires std::invocable<F, Args...>                                     // (1)
auto submit(F&& f, Args&&... args) -> std::future<std::invoke_result_t<F, Args...>> {
  using R = std::invoke_result_t<F, Args...>;
  auto task = std::make_shared<std::packaged_task<R()>>(                  // (2)
      [fn = std::forward<F>(f), ... a = std::forward<Args>(args)]() mutable -> R {   // (3)
        return std::invoke(std::move(fn), std::move(a)...);
      });
  std::future<R> result = task->get_future();                            // (4)
  {
    std::lock_guard lock(mutex_);                                         // (5)
    tasks_.emplace([task = std::move(task)] { (*task)(); });
  }
  cv_.notify_one();                                                       // (6)
  return result;
}
```

1. **`requires std::invocable<F, Args...>`** (C++20 concepts) rejects a call that can't work with
   a one-line error at the call site, instead of pages of template errors from inside the pool.
2. **`std::packaged_task<R()>`** wraps the work and connects it to a `std::future`. If the task
   throws, the exception is stored and rethrown by `future.get()` on the caller's thread.
3. **Pack expansion in a lambda capture** (`... a = std::forward<Args>(args)`) is new in C++20.
   [`std::forward`](/blog/cpp-topics/cpp-techniques/value-categories#forwarding-references) moves temporaries and
   `std::move`d arguments into the task and copies the rest, so move-only arguments such as
   `std::unique_ptr` work.
4. The caller gets the `future` before the task is even queued, so there's no race on it.
5. **Push under the lock.** The `{ }` block keeps the lock as short as possible: just the push.
   The `shared_ptr` is there only because `std::function` requires a copyable callable and
   `packaged_task` is move-only. That costs extra heap allocations per task; C++23's
   `std::move_only_function` removes the need.
6. **Notify after unlocking**, so the woken worker doesn't immediately block on the mutex the
   producer still holds. And the state change (the push) always comes **before** the notify, so a
   woken worker is guaranteed to find the task.

## `worker_loop()`: the consumer side

```cpp
void worker_loop(std::stop_token st) {
  while (true) {
    std::function<void()> task;
    {
      std::unique_lock lock(mutex_);                                      // (1)
      if (!cv_.wait(lock, st, [this] { return !tasks_.empty(); })) {      // (2)
        return;                                                           // (3)
      }
      task = std::move(tasks_.front());                                   // (4)
      tasks_.pop();
    }
    task();                                                               // (5)
  }
}
```

1. Take the lock to look at the queue.
2. **`cv_.wait(lock, stop_token, predicate)`** (C++20): if the queue is empty, release the lock
   and sleep until either a producer notifies **or** stop is requested. On waking it re-acquires
   the lock and re-checks the predicate, which also handles spurious wake-ups. It returns the
   predicate's value.
3. It returns `false` only when stop was requested **and** the queue is empty. So when the pool is
   destroyed with tasks still queued, workers keep draining them first. No submitted work is ever
   silently dropped.
4. Move the task out of the queue while still holding the lock.
5. **Run the task outside the lock.** The closing `}` released it. Holding the mutex while running
   the task would let only one task run at a time across the whole pool.

## Shutdown: the destructor

```cpp
~ThreadPool() = default;
```

That's the whole destructor, and it's correct because of the member order above: `workers_` is
destroyed first, each `jthread` calls `request_stop()` (which wakes `cv_.wait` through the
`stop_token`) and then `join()`. Workers drain the queue, exit, and only then are `tasks_`, `cv_`
and `mutex_` destroyed. Before C++20, this needed a `bool stopping_` flag, a `notify_all()`, and a
manual join loop.

## Using it

```cpp
#include <tp/thread_pool.hpp>

tp::ThreadPool pool;                                        // one worker per hardware thread
auto sum = pool.submit([](int a, int b) { return a + b; }, 2, 3);
std::cout << sum.get() << '\n';                             // 5

auto bad = pool.submit([]() -> int { throw std::runtime_error("boom"); });
try { bad.get(); } catch (const std::exception& e) { /* "boom", on the caller's thread */ }
```

## Testing it

The GoogleTest suite checks each promise made above:

- Results and exceptions come back through the `future`.
- Move-only arguments work.
- Destroying the pool runs 1,000 tasks nobody waited on (draining).
- Eight threads can `submit()` at the same time.
- Tasks really run **in parallel**:

```cpp
std::latch all_started(kThreads);
for (std::size_t i = 0; i < kThreads; ++i) {
  futures.push_back(pool.submit([&] { all_started.arrive_and_wait(); }));
}
```

Each task blocks until all of them have started. If the pool ran fewer than `kThreads` tasks at
once, this would never finish, so the test waits with a timeout and fails instead of hanging. CI
runs the whole suite with GCC and Clang under Release, AddressSanitizer, and ThreadSanitizer.

## Results

1,000 tasks per batch, each doing `N` iterations of a small xorshift loop, on a 4-vCPU cloud VM
(median of 3). The times are for the whole batch, so lower is better
([how it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }})):

| Work per task (N) | Serial | Baseline pool | `std::async` |
|---:|---:|---:|---:|
| 0 | 0.2 µs | 16,165 µs | 42,470 µs |
| 100 | 178 µs | 14,253 µs | 40,507 µs |
| 10,000 | 21,233 µs | 6,627 µs | 48,464 µs |

How to read it:

- **`N = 0` measures pure overhead.** With no work, the pool still needs about 16 µs per task.
- **`N = 10,000` shows the benefit.** Each task takes about 21 µs of real work, and the pool is
  about **3.2x** faster than serial on 4 cores.
- **`std::async` is slow everywhere**, because `std::launch::async` starts a new thread per task.
  Reusing threads is already a 2.6x to 7x win.

Where do those 16 µs go? Allocating and wrapping the task, taking the mutex, and above all
**waking sleeping workers** (and the waiting caller) through the kernel. When tasks are large,
workers stay busy and never fall asleep, which is why the overhead disappears at `N = 10,000`.

## Quick review

**Why use a thread pool instead of `std::async` or a thread per task?** Creating a thread costs
tens of microseconds and a stack. A pool creates threads once and reuses them. Measured here,
`std::async` with `launch::async` was 2.6x to 7x slower than even this simple pool.

**What does the queue need to be safe, and what's the simplest version?** `std::queue` isn't
thread-safe, so every push and pop must hold one `std::mutex`. Workers wait on a
`condition_variable` with a predicate, which also handles spurious wake-ups.

**Why run the task outside the lock?** A task can take milliseconds. Holding the mutex while it
runs would serialize every worker and block `submit()`. Pop under the lock, unlock, then run.

**How do you shut a pool down cleanly?** Signal stop, wake every worker, let them drain (or drop)
the queue, then join. With `std::jthread` and a `stop_token`-aware wait, the destructor does it.
Declare the workers **last** so they are joined before the queue and mutex are destroyed.

**Why is a pool slow for tiny tasks?** Each task pays for an allocation, a lock, and often a
kernel wake-up: about 16 µs here, against 0.2 µs of work. Batch small tasks or make them bigger.

## Key points

- A thread pool is the producer-consumer pattern: `submit()` produces, workers consume, a queue sits
  in between.
- `std::queue` isn't thread-safe; one `std::mutex` around it is the simplest correct solution.
- C++20 makes shutdown almost free: `std::jthread` joins itself, and
  `condition_variable_any::wait` with a `stop_token` wakes on stop and still drains the queue.
- **Member order** decides destruction order: workers must be declared last.
- Push before notify, notify after unlock, and **run tasks outside the lock**.
- For tiny tasks, scheduling costs far more than the work. Task granularity matters.

## What's next

[Part 2](/blog/cpp-topics/thread-pool/lock-free-queue) replaces the mutex-protected queue with a
lock-free one and measures which of these costs actually matters.

---
layout: post
title: "C++20 thread pool, part 1: the baseline"
date: 2026-12-13 10:30:00 +0900
blurb: "A mutex-based thread pool with std::jthread and std::stop_token: the key code, the tests, and the first benchmark numbers."
permalink: /blog/cpp-topics/thread-pool/baseline
redirect_from:
  - /blog/cpp20-thread-pool/baseline
  - /cpp-topics/thread-pool/baseline
---

The first version of [cpp-thread-pool](https://github.com/SungjaeJung1031/cpp-thread-pool) is
deliberately simple: one shared FIFO queue protected by a mutex. Every later optimization will be
measured against it, so it has to be correct and easy to reason about. This page walks through the
parts of the code that matter. (Series overview: [C++20 thread pool](/blog/cpp-topics/thread-pool/).)

## The shape of the class

```cpp
class ThreadPool {
  // ...
 private:
  std::mutex mutex_;
  std::condition_variable_any cv_;
  std::queue<std::function<void()>> tasks_;
  std::vector<std::jthread> workers_;  // must stay last
};
```

Four members, and their **order is part of the design**. C++ destroys members in reverse
declaration order, so `workers_` is destroyed first. A `std::jthread`'s destructor requests stop
and then joins, which means every worker has finished before the queue, condition variable, and
mutex it uses are destroyed. The destructor itself can be `= default`. Put `workers_` first and
the threads would be touching a destroyed mutex during shutdown.

## Shutdown with `std::stop_token`

```cpp
void worker_loop(std::stop_token st) {
  while (true) {
    std::function<void()> task;
    {
      std::unique_lock lock(mutex_);
      if (!cv_.wait(lock, st, [this] { return !tasks_.empty(); })) {
        return;  // stop requested and nothing left to do
      }
      task = std::move(tasks_.front());
      tasks_.pop();
    }
    task();  // run outside the lock
  }
}
```

Before C++20, a pool needed its own `bool stopping_` flag and a careful `notify_all()` in the
destructor. Here, `std::condition_variable_any::wait` takes the `stop_token` directly: it wakes up
when the predicate becomes true *or* when stop is requested, and returns the predicate's value.

That return value gives a useful guarantee for free. If stop is requested while tasks are still
queued, the predicate is still true, so the worker keeps draining the queue. It returns `false`
only when stop was requested **and** the queue is empty. So destroying the pool never silently
drops submitted work.

Note also that `task()` runs **after** the lock is released. Holding the mutex while running a task
would serialize the whole pool.

## Submitting work and getting results back

```cpp
template <class F, class... Args>
  requires std::invocable<F, Args...>
auto submit(F&& f, Args&&... args) -> std::future<std::invoke_result_t<F, Args...>> {
  using R = std::invoke_result_t<F, Args...>;
  auto task = std::make_shared<std::packaged_task<R()>>(
      [fn = std::forward<F>(f), ... a = std::forward<Args>(args)]() mutable -> R {
        return std::invoke(std::move(fn), std::move(a)...);
      });
  std::future<R> result = task->get_future();
  {
    std::lock_guard lock(mutex_);
    tasks_.emplace([task = std::move(task)] { (*task)(); });
  }
  cv_.notify_one();
  return result;
}
```

A few C++20 details here:

- **`requires std::invocable<F, Args...>`** turns a misuse into a one-line error at the call site
  instead of pages of template errors from inside the pool.
- **Pack expansion in a lambda capture** (`... a = std::forward<Args>(args)`) is new in C++20. It
  moves arguments into the task, so move-only arguments like `std::unique_ptr` work.
- **`std::packaged_task`** connects the task to a `std::future`. If the task throws, the exception
  is stored and rethrown by `future.get()` on the caller's thread.
- **`notify_one()` after unlocking**, so the woken worker doesn't immediately block on the mutex we
  still hold.

The `shared_ptr<packaged_task>` exists only because `std::function` requires a copyable callable
and `packaged_task` is move-only. It costs two heap allocations per task. C++23's
`std::move_only_function` removes the need for it, and that's on the roadmap.

## Tests that prove the guarantees

The GoogleTest suite checks each promise above: results and exceptions come back through the
future, move-only arguments work, destruction drains 1,000 un-awaited tasks, and many producer
threads can submit at once. The most interesting one checks that tasks really run in parallel:

```cpp
std::latch all_started(kThreads);
for (std::size_t i = 0; i < kThreads; ++i) {
  futures.push_back(pool.submit([&] { all_started.arrive_and_wait(); }));
}
```

Each task blocks until all of them have started. If the pool ran fewer than `kThreads` tasks at
the same time, this would never finish, and the test fails with a timeout instead of hanging. CI
runs the whole suite with GCC and Clang under Release, AddressSanitizer, and ThreadSanitizer.

## First numbers

1,000 tasks per batch, each doing `N` iterations of a small xorshift loop, on a 4-vCPU cloud VM:

| Work per task (N) | Serial | Baseline pool | `std::async` |
|---:|---:|---:|---:|
| 0 | 0.14 µs | 14,957 µs | 35,430 µs |
| 100 | 141 µs | 13,411 µs | 30,754 µs |
| 10,000 | 15,698 µs | 5,330 µs | 35,796 µs |

Two takeaways:

1. **Reusing threads already pays off.** `std::async` with `std::launch::async` starts a thread
   per task and is 2 to 6 times slower across the board.
2. **For small tasks, scheduling costs far more than the work.** About 13 to 15 µs per task goes
   into allocating the task, taking the mutex, and above all waking sleeping workers (and the
   waiting caller) through the kernel. When tasks are large, workers stay busy and never sleep,
   which is why that cost disappears at `N = 10,000`.

[Part 2](/blog/cpp-topics/thread-pool/lock-free-queue) replaces the mutex-protected queue with a
lock-free one and measures which of these costs actually matters.

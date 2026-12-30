---
layout: post
topic: modern-cpp
std: "C++20"
order: 11
title: "C++20 coroutines: building a lazy Generator<T> by hand"
nav_title: "Coroutines"
date: 2026-12-17 19:55:00 +0900
blurb: "What co_yield turns a function into, the promise_type, handle and frame behind it, a 70-line Generator<T> that works with std::views, the dangling reference parameter trap, and what it costs on GCC and Clang."
permalink: /blog/cpp-topics/modern-cpp/coroutines
---

The [`std::views` post](/blog/cpp-topics/modern-cpp/views) showed lazy sequences that the library
builds for you. Coroutines let you write your own lazy sequence as a plain loop with `co_yield` in
it. C++20 ships only the **language hooks**, not a ready-made generator type (that comes in
C++23), so this post builds one. Seeing the parts is the best way to answer the usual interview
questions: what is the coroutine frame, who owns it, and when does the body actually run?

The example is in [cpp-std-examples](https://github.com/SungjaeJung1031/cpp-std-examples) under
`cpp20/coroutines/`.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## A function that can stop in the middle

A normal function runs from the first line to `return`, and its locals live on the stack for
exactly that long. A **coroutine** can suspend in the middle, hand control back to its caller, and
continue later from the same point with its locals intact. Because the locals must outlive the
call, they can't live on the caller's stack. They live in a **coroutine frame**, which is usually
heap-allocated.

<img src="{{ '/assets/img/content/coroutines/function-vs-coroutine.svg' | relative_url }}" alt="A normal function runs to the end and its stack frame is popped. A coroutine suspends at co_yield, returns to the caller, and resumes later; its locals live in a heap-allocated coroutine frame between resumes" style="width:100%; max-width:760px;" />

Any function whose body contains `co_yield`, `co_await` or `co_return` is a coroutine. Nothing in
the signature says so:

```cpp
Generator<int> count_to(int n) {
  for (int i = 1; i <= n; ++i) co_yield i;
}

for (int x : count_to(4)) std::cout << x;  // 1234
```

## The pieces the compiler needs

The return type decides what the coroutine does. The compiler looks for a nested
`Generator<int>::promise_type` and generates code that calls its member functions at fixed points.

<img src="{{ '/assets/img/content/coroutines/pieces.svg' | relative_url }}" alt="The compiler allocates a coroutine frame holding the promise object, the parameters, the locals and the resume point. get_return_object creates the Generator that holds a coroutine_handle to the frame. initial_suspend returning suspend_always makes it lazy" style="width:100%; max-width:760px;" />

- **coroutine frame**: parameters (copied or bound), locals, the promise, and where to resume.
- **`promise_type`**: lives inside the frame. It is how you customize the coroutine: whether it
  starts eagerly or lazily, what `co_yield x` does, and where exceptions go.
- **`std::coroutine_handle<promise_type>`**: a raw, non-owning pointer to the frame, with
  `resume()`, `done()`, `destroy()` and `promise()`.
- **the return object** (`Generator<T>`): what the caller gets. It owns the handle and destroys
  the frame in its destructor.

Here is the whole `Generator<T>`, about 70 lines:

```cpp
template <class T>
class Generator : public std::ranges::view_base {
 public:
  struct promise_type {
    const T* current = nullptr;
    std::exception_ptr error;

    Generator get_return_object() {
      return Generator{std::coroutine_handle<promise_type>::from_promise(*this)};
    }
    std::suspend_always initial_suspend() noexcept { return {}; }  // lazy: don't run yet
    std::suspend_always final_suspend() noexcept { return {}; }    // keep the frame for done()
    std::suspend_always yield_value(const T& value) noexcept {     // co_yield value;
      current = std::addressof(value);
      return {};
    }
    void return_void() noexcept {}
    void unhandled_exception() { error = std::current_exception(); }
  };

  using handle = std::coroutine_handle<promise_type>;

  struct iterator {
    using value_type = T;
    using difference_type = std::ptrdiff_t;
    handle h;
    const T& operator*() const { return *h.promise().current; }
    iterator& operator++() {
      h.resume();  // run until the next co_yield (or the end)
      if (h.done() && h.promise().error) std::rethrow_exception(h.promise().error);
      return *this;
    }
    void operator++(int) { ++*this; }
    bool operator==(std::default_sentinel_t) const { return h.done(); }
  };

  explicit Generator(handle h) : h_(h) {}
  Generator(Generator&& o) noexcept : h_(std::exchange(o.h_, {})) {}
  Generator& operator=(Generator&& o) noexcept { /* destroy ours, take theirs */ }
  Generator(const Generator&) = delete;
  ~Generator() { if (h_) h_.destroy(); }  // frees the coroutine frame

  iterator begin() {
    h_.resume();  // run the body up to the first co_yield
    if (h_.done() && h_.promise().error) std::rethrow_exception(h_.promise().error);
    return iterator{h_};
  }
  std::default_sentinel_t end() const noexcept { return {}; }

 private:
  handle h_;
};
```

A few choices worth explaining:

- `yield_value` stores a **pointer** to the yielded value, not a copy. That's safe because the
  coroutine is suspended while the caller reads `*it`, so the value is still alive in the frame.
- `final_suspend` returns `suspend_always`, so the frame stays alive after the body ends. If it
  didn't suspend, the frame would destroy itself and `h.done()` would read freed memory.
- The class is move-only. Two owners of one handle would mean a double `destroy()`.
- Deriving from `view_base`, plus `begin()`/`end()`, makes it a `std::ranges::view`.

## Who runs when

<img src="{{ '/assets/img/content/coroutines/control-flow.svg' | relative_url }}" alt="Sequence of a for loop over count_to(2): the call allocates the frame and suspends before the body. begin() resumes it, the body sets i to 1 and yields. The loop uses x equals 1, then ++it resumes, the body yields 2, and so on until the body falls off the end, done() is true, and the Generator destructor destroys the frame" style="width:100%; max-width:760px;" />

The test checks this order directly with a coroutine that writes into a trace:

```cpp
std::vector<std::string> trace;
Generator<int> traced() {
  trace.push_back("body starts");
  co_yield 1;
  trace.push_back("after 1");
  co_yield 2;
  trace.push_back("body ends");
}

auto g = traced();
CHECK(trace.empty());                          // creating it ran nothing
auto it = g.begin();
CHECK(trace.size() == 1 && *it == 1);          // "body starts": up to the first co_yield
++it;
CHECK(trace.size() == 2 && *it == 2);          // one step per ++
++it;
CHECK(trace.size() == 3 && it == std::default_sentinel);
```

## Generators compose with views

Because `Generator` is a view, it plugs into the adaptors from the views post. An infinite
sequence is no problem when the caller pulls only what it needs:

```cpp
Generator<std::uint64_t> fibonacci() {
  std::uint64_t a = 0, b = 1;
  for (;;) {
    co_yield a;
    a = std::exchange(b, a + b);
  }
}

auto is_even = [](std::uint64_t x) { return x % 2 == 0; };

for (auto x : fibonacci() | views::take(10)) ...                 // 0 1 1 2 3 5 8 13 21 34
for (auto x : fibonacci() | views::filter(is_even) | views::take(4)) ...  // 0 2 8 34
```

Where coroutines really pay off is state that would otherwise need a hand-written iterator class.
A preorder tree walk is three lines instead of an iterator with an explicit stack:

```cpp
struct Node { int value; std::vector<Node> children; };

Generator<int> preorder(const Node& n) {
  co_yield n.value;
  for (const Node& c : n.children)
    for (int v : preorder(c)) co_yield v;
}
```

Each level of recursion is its own coroutine frame, so a tree of depth *d* costs *d* resumes per
element. For deep trees, C++23 `std::generator` supports `co_yield std::ranges::elements_of(...)`,
which hands the nested generator over without that chain.

Exceptions thrown in the body are stored by `unhandled_exception()` and rethrown from `++it`, so
the caller sees them where it advanced the loop. The test `fails_after(3)` yields 0, 1, 2 and then
throws, and the caller's `try`/`catch` around the `for` catches it.

## The trap: reference parameters

<img src="{{ '/assets/img/content/coroutines/dangling-param.svg' | relative_url }}" alt="letters(const std::string&) called with a temporary: the frame stores a reference to the temporary, initial_suspend stops before the body runs, the temporary is destroyed at the end of the statement, and when the for loop runs the body it reads a dangling reference" style="width:100%; max-width:760px;" />

```cpp
Generator<char> letters(const std::string& word) {
  for (char c : word) co_yield c;
}

auto g = letters(std::string(40, 'x'));  // temporary destroyed at the ';'
for (char c : g) ...                     // body runs now, reads word: dangling
```

The frame copies **parameters**, but a reference parameter copies only the reference. In a normal
function that's fine, because the temporary lives until the call returns. A lazy coroutine runs
its body *after* the call has returned. `traps/dangling_param.cpp` shows AddressSanitizer reporting
**stack-use-after-scope** for exactly this code.

The fix is to take parameters **by value** (`std::string word`) so the frame owns a copy. The same
goes for `std::string_view`, `std::span` and raw pointers: they are the dangling views and spans
from the first group again, just hidden in a coroutine signature. Member-function coroutines have
the same problem with `this`.

## What it costs

<img src="{{ '/assets/img/content/coroutines/bench.svg' | relative_url }}" alt="Summing 1M int64 values: Clang 18 loop about 0.3 ns and Generator about 0.3 ns per element; GCC 13 loop about 0.23 ns and Generator about 1.7 ns per element" style="width:100%; max-width:760px;" />

`bench_generator.cpp` sums a million random `int64_t` values through a plain loop and through
`Generator`. With Clang 18 at `-O2` the generator is as fast as the loop: Clang inlined the
coroutine and removed the heap allocation (**HALO**, heap allocation elision). GCC 13 kept the
frame and a `resume()` call per element, about 1.7 ns per element against 0.23 ns for the loop.
([How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).)

So a generator is a good fit for code where each element does real work, such as a parser, a tree
walk, or a paged reader. For the innermost loop of numeric code, measure on your compiler first.

## Pitfalls

1. **Reference parameters**: take them by value unless the caller is guaranteed to outlive the
   whole iteration.
2. **Lifetime of the return object**: destroying the `Generator` destroys the frame. Never keep an
   iterator after the generator is gone.
3. **`final_suspend` must suspend** if anyone will call `done()` or `destroy()` afterwards.
4. **Single pass**: a generator is an input range. Iterating it twice continues from where it
   stopped, it doesn't start over.
5. **Allocation**: assume one heap allocation per call unless you have measured that your compiler
   elides it.

## Quick review

**What makes a function a coroutine?** Using `co_await`, `co_yield` or `co_return` in its body.
Its locals and parameters then live in a coroutine frame (usually on the heap) that survives
suspension.

**What are `promise_type` and `coroutine_handle`?** The `promise_type` (found through the
return type) customizes behavior: whether it starts suspended, what `co_yield` does, where
exceptions go. A `coroutine_handle` is a non-owning pointer to the frame used to resume or
destroy it; the return object (e.g. `Generator`) owns it.

**Why is a reference parameter dangerous in a coroutine?** The frame stores the reference, not
a copy. A lazy coroutine runs after the call expression ends, when a temporary argument is
already gone. Take parameters by value.

**Coroutines vs threads?** A coroutine is a resumable function on the same thread; switching is a
function call, not a context switch, and there's no parallelism by itself. Threads run in
parallel and are scheduled by the OS.

**Does a coroutine always allocate?** The frame is heap-allocated unless the compiler can prove
it doesn't escape (HALO) and inline it. You can also give `promise_type` its own
`operator new`.

## Key points

- A coroutine is a function with `co_yield`, `co_await` or `co_return`; its state lives in a
  frame that survives suspension.
- The return type's `promise_type` controls behavior; `coroutine_handle` is a non-owning pointer
  to the frame; the return object owns it.
- `suspend_always` in `initial_suspend` makes it lazy, which is also what makes reference
  parameters dangerous.
- C++23 adds `std::generator`; use it when available instead of your own.

Next is the wrap-up group: a list of **small C++20 improvements** that come up in code reviews and
interviews.

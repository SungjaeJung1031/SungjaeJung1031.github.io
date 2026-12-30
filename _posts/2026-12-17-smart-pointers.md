---
layout: post
topic: memory-allocation
order: 4
title: "Smart pointers and what they cost"
nav_title: "Smart pointers and their cost"
date: 2026-12-17 22:30:00 +0900
blurb: "unique_ptr is free, shared_ptr is two pointers and an atomic counter: control blocks, make_shared, a 12x jump in copy cost once a thread starts, 400 ns copies under contention, and the cycles that leak without a new in sight."
permalink: /blog/cpp-topics/memory/smart-pointers
---

The fourth post of the **memory management** series. Smart pointers are the everyday way C++
manages heap memory. They look simple, but a few details decide what they cost and how safe they are:
*what's inside a `shared_ptr`, why `make_shared`, what does the reference count cost, and how do you
leak memory with no raw `new` anywhere?*

The examples are in [cpp-under-the-hood](https://github.com/SungjaeJung1031/cpp-under-the-hood)
under `memory/smart_pointers/`. As in the previous post, the test replaces the global
`operator new` and `operator delete` with counting versions, so it can check how many allocations
each pointer makes.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## What they're made of

<img src="{{ '/assets/img/content/smart-pointers/layout.svg' | relative_url }}" alt="unique_ptr is one 8-byte pointer to the Widget. shared_ptr created from new Widget is two pointers, 16 bytes, to the Widget and to a separately allocated control block holding the strong count, weak count and deleter: two allocations. make_shared puts the control block and the Widget in one allocation" style="width:100%; max-width:760px;" />

`Widget` stands for any class here. In the test it holds a few integers and counts its live objects in
`Widget::alive`:

```cpp
auto lambda = [](Widget* w) { delete w; };

// default deleter: 8 bytes
static_assert(sizeof(std::unique_ptr<Widget>) == sizeof(Widget*));
// stateless lambda deleter: still 8
static_assert(sizeof(std::unique_ptr<Widget, decltype(lambda)>) == 8);
// function-pointer deleter: 16, the pointer must be stored
static_assert(sizeof(std::unique_ptr<Widget, void (*)(Widget*)>) == 16);
// shared_ptr: object pointer + control block pointer
static_assert(sizeof(std::shared_ptr<Widget>) == 16);
```

**`unique_ptr` is free.** With the default deleter, or any stateless one such as a lambda without
captures, it's exactly a raw pointer, and its destructor is the `delete` you'd have written. A
function-pointer deleter has to be stored, so it doubles the size. Prefer a lambda or a small
struct.

**`shared_ptr` is two pointers.** One points to the object, the other to a **control block** that
holds the strong count (owners), the weak count (observers), and the deleter. Copying a
`shared_ptr` increments the strong count; destroying one decrements it, and the last owner
destroys the object.

## make_shared: one allocation instead of two

```cpp
auto a = std::make_shared<Widget>();       // 1 allocation: control block + Widget together
std::shared_ptr<Widget> b(new Widget);     // 2 allocations: Widget, then the control block
```

The test counts them: one and two. `make_shared` saves an allocation (about 8 ns each, from the
[stack and heap post](/blog/cpp-topics/memory/stack-and-heap)), saves a chunk header, and puts the
count next to the object, so touching both is one cache miss instead of two.

It has one catch. The object and the control block share **one** block of memory, and the control
block must live as long as any `weak_ptr` does. So (`g_deletes` counts calls to `operator delete`):

```cpp
const long frees_before = g_deletes;
std::weak_ptr<Widget> w;
{
  auto a = std::make_shared<Widget>();
  w = a;
}
CHECK(Widget::alive == 0);            // the destructor ran when the last owner left
CHECK(g_deletes == frees_before);     // ...but no memory was freed
w.reset();
CHECK(g_deletes == frees_before + 1); // freed with the last weak_ptr
```

For a large object observed by a long-lived `weak_ptr` (a cache, for instance), that's the
object's whole size held hostage. Use `shared_ptr(new T)` there, so the object's memory goes back as
soon as the last owner leaves.

## The reference count is atomic, and that's the cost

<img src="{{ '/assets/img/content/smart-pointers/bench.svg' | relative_url }}" alt="Log-scale chart: passing const Widget& 0.35 ns, const shared_ptr& 0.52 ns, a shared_ptr copy before any thread was started 1.3 ns, a copy with atomic counting 16 ns, 4 threads copying their own pointers 16 ns, 2 threads copying the same pointer 180 ns, 4 threads 400 ns" style="width:100%; max-width:760px;" />

`bench_shared_ptr.cpp` calls a function that takes the pointer in different ways:

*Time per call. The first row is the cost of the call itself, so the rest is the pointer. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

| how `f` takes it | GCC 13 | Clang 18 |
|---|---|---|
| `f(const Widget&)` | 0.35 ns | 0.29 ns |
| `f(const std::shared_ptr<Widget>&)` | 0.52 ns | 0.33 ns |
| `f(std::shared_ptr<Widget>)`, a copy | **16 ns** | **14 ns** |

A copy is an atomic increment on entry and an atomic decrement on exit (`lock add` / `lock xadd`
on x86). Those are 30 to 40 times more expensive than reading through a reference.

Two surprises from the same benchmark:

- **Before the program starts its first thread, a copy costs 1.3 ns.** libstdc++ checks whether the
  process has ever been multithreaded and uses plain increments until then. The moment any
  `std::thread` starts, copies jump to 16 ns, even in code that never shares the pointer. A
  single-threaded microbenchmark can mislead you by 12x.
- **Contention multiplies it.** When several threads copy the *same* `shared_ptr`, they all write the
  same counter, and its cache line bounces between cores: 180 ns per copy with 2 threads, 400 ns
  with 4. Four threads copying *their own* pointers stay at 16 ns. This is the same effect as
  [false sharing](/blog/cpp-topics/alignas-false-sharing), except the sharing is real.

How to pass a smart pointer, then:

- **Use `T&` or `T*`** when the function just uses the object. It doesn't care who owns it.
- **Use `const std::shared_ptr<T>&`** only if the function might *take* a copy conditionally.
- **Use `std::shared_ptr<T>` by value** when the function stores it (it's going to copy anyway), and
  `std::move` it into place.
- **Use `std::unique_ptr<T>` by value** to transfer ownership. A move is two pointer writes, no
  atomics.

## Cycles: leaking with no new in sight

<img src="{{ '/assets/img/content/smart-pointers/cycles.svg' | relative_url }}" alt="Node A and Node B hold shared_ptrs to each other, so after the local variables go out of scope each still has use_count 1 and neither is destroyed. With the back edge as a weak_ptr, A's count reaches zero, A is freed and then B. The same cycle appears when a callback stored in an object captures a shared_ptr to that object" style="width:100%; max-width:760px;" />

Reference counting can't free a cycle. If A owns B and B owns A, each count stays at 1 after
every outside owner is gone:

```cpp
struct Node {
  static inline int alive = 0;           // live objects
  std::shared_ptr<Node> strong_peer;
  Node() { ++alive; }
  ~Node() { --alive; }
};

auto a = std::make_shared<Node>();
auto b = std::make_shared<Node>();
a->strong_peer = b;
b->strong_peer = a;
// after a and b go out of scope: both still alive, unreachable
CHECK(Node::alive == 2);
```

Step by step, with the strong counts:

| step | A's count | B's count |
|---|---|---|
| `a` and `b` created | 1 (`a`) | 1 (`b`) |
| `a->strong_peer = b; b->strong_peer = a;` | 2 (`a`, B's member) | 2 (`b`, A's member) |
| `a` goes out of scope | 1 (B's member) | 2 |
| `b` goes out of scope | 1 | 1 (A's member) |

Neither count reaches 0, so neither destructor runs, so neither member is released. The two
objects keep each other alive forever, and nothing in the program can reach them any more. This
is a real leak even though there isn't a single `new` or `delete` in the code. Garbage-collected
languages find such islands by tracing from the roots; reference counting never looks at the
graph, only at the counts. The test checks each row of this table with `use_count()`.

The fix is to decide who owns whom, and make the other direction a `weak_ptr`:

| relationship | owning (`shared_ptr` / `unique_ptr`) | back edge (`weak_ptr` or raw) |
|---|---|---|
| tree | parent → children | child → parent |
| doubly linked list | `next` | `prev` |
| observer pattern | whoever owns the observer | subject → observers |
| cache | the users of a value | cache → value |
| object with a callback | the object → callback | callback → object |

With the back edge weak, A's count drops to 0 when `a` goes out of scope; A is destroyed, which
releases its `shared_ptr` to B, and then B goes too. When the owner is guaranteed to outlive the
child (a tree that is torn down from the root), a plain raw pointer for the back edge is also
fine and costs nothing; `weak_ptr` is for when you can't guarantee that. A `weak_ptr` doesn't keep the object alive, and
`lock()` gives you a temporary owner, or `nullptr` if it's already gone.

The same cycle hides in callbacks. An object stores a callback, and the callback captures a
`shared_ptr` to the object:

```cpp
struct Button { std::function<void()> on_click; };
auto button = std::make_shared<Button>();

button->on_click = [button] { /* ... */ };       // leak: the callback owns its owner

std::weak_ptr<Button> weak = button;              // fix
button->on_click = [weak] {
  if (auto b = weak.lock()) { /* use *b */ }
};
```

The test shows both leaks with a live-object counter, then cleans them up by breaking one edge,
which is also how you'd break a cycle by hand in a real teardown path.

## shared_from_this

An object that needs a `shared_ptr` to itself (to hand to a callback, for instance) derives from
`std::enable_shared_from_this<T>` and calls `shared_from_this()`. That works only if a `shared_ptr`
already owns the object:

```cpp
struct Session : std::enable_shared_from_this<Session> {
  std::shared_ptr<Session> self() { return shared_from_this(); }
};

auto s = std::make_shared<Session>();
auto again = s->self();            // fine: a second owner of the same object

Session on_stack;
on_stack.self();                   // throws std::bad_weak_ptr (since C++17)
```

Two more traps: calling `shared_from_this()` **in the constructor** throws too, because the
`shared_ptr` hasn't been created yet. And never write `std::shared_ptr<T>(this)`: that creates a
second, independent control block, and the object is deleted twice.

## Pitfalls when using `shared_ptr`

Cycles are the best-known trap, but not the only one. Where it says so, an item is checked in the
test or shown in a trap file.

**1. Two owners from one raw pointer.** Each `shared_ptr` constructed from a raw pointer creates
its own control block with a count of 1, so both delete the object:

```cpp
Widget* raw = new Widget;
std::shared_ptr<Widget> a(raw);
std::shared_ptr<Widget> b(raw);   // second control block: double delete
```

`traps/double_owner.cpp` does exactly this, and AddressSanitizer reports *attempting
double-free*. The same bug is `std::shared_ptr<T>(this)` inside a member function. Copy an
existing `shared_ptr` instead, use `make_shared` so a raw pointer never exists, and use
`shared_from_this()` for `this`.

**2. Passing `shared_ptr` by value everywhere.** Every copy is an atomic increment and decrement:
16 ns instead of 0.35 ns for a reference, and hundreds of nanoseconds when threads share it (the
table above). Pass `T&` or `const T&` when the function only uses the object, and take a
`shared_ptr` by value only when the function keeps a copy.

**3. Thinking the object is thread-safe.** Only the counts are atomic. Two threads modifying
`*p` need their own lock, and two threads assigning to the *same* `shared_ptr` variable is a data
race; use `std::atomic<std::shared_ptr<T>>` (C++20) for that.

**4. The destructor runs wherever the last owner lets go.** That may be a different thread from
the one that created the object, inside a callback, or while a lock is held. The test checks it:
the last `reset()` happens on a worker thread, and the destructor runs there. Destructors that
take locks, touch thread-local state or take a long time (closing files, joining threads) can
deadlock or stall an unexpected thread.

**5. Hidden lifetime extension.** A `shared_ptr` captured in a lambda, stored in a cache or a
global, or held by a queued task keeps the object alive long after you expected it to die. If
something only needs to *observe* the object, give it a `weak_ptr` or a reference.

**6. Holding a raw pointer from `get()` after the owners are gone.** `p.get()` doesn't extend the
lifetime. If the last `shared_ptr` is released, the raw pointer dangles. Don't store it; don't
`delete` it.

**7. Arrays.** `std::shared_ptr<T>(new T[n])` deletes with `delete`, not `delete[]`: undefined
behavior. Use `std::shared_ptr<T[]>` (C++17), which the test checks destroys every element, or
better, a `std::vector`.

**8. Deep chains destroyed recursively.** In a linked list of `shared_ptr`s, destroying the head
destroys the next node from inside its destructor, and so on: one stack frame per node, so a
long enough list overflows the stack. Unlink iteratively in the destructor:

```cpp
while (head) head = std::move(head->next);   // each node dies with an empty next
```

**9. Using `shared_ptr` when ownership isn't shared.** Most objects have one owner. `unique_ptr`
says so, costs nothing, and converts to `shared_ptr` later if sharing becomes real. A design where
everything is a `shared_ptr` usually means nobody decided who owns what, which is also how cycles
appear.

## Quick review

**What's the overhead of `unique_ptr`?** None in size or speed with a stateless deleter. It's a
pointer with a destructor.

**What's inside a `shared_ptr`?** Two pointers: to the object and to a control block holding the
strong count, weak count and deleter (and the allocator, if custom).

**Why prefer `make_shared`?** One allocation instead of two, and the count sits next to the object.
Also exception safety in pre-C++17 argument evaluation. The downside: the object's memory lives as
long as any `weak_ptr`.

**Is `shared_ptr` thread-safe?** The *control block* is: copies and destructions from different
threads are safe because the counts are atomic. The *object* isn't protected at all, and neither is
one `shared_ptr` variable being assigned from two threads (that needs `std::atomic<std::shared_ptr>`
in C++20).

**What is a circular reference, and why does `shared_ptr` leak it?** Two (or more) objects own
each other through `shared_ptr`s. When the outside owners go away, each object's count is still 1
because the other holds it, so no destructor ever runs. Reference counting only looks at counts,
not at whether the objects are reachable.

**How does `weak_ptr` break the cycle?** A `weak_ptr` increments only the *weak* count, which
doesn't keep the object alive. Make the non-owning direction (child to parent, observer to
subject) weak. To use it, call `lock()`: it returns a `shared_ptr` if the object still exists, or
an empty one if it doesn't.

**Why `lock()` instead of `if (!w.expired()) use(*w.lock())`?** Between `expired()` and the use,
another thread can drop the last owner. `lock()` checks and takes ownership in one atomic step;
test the `shared_ptr` it returns.

**Does a `weak_ptr` keep any memory alive?** The control block, until the weak count reaches 0.
With `make_shared` the object and the control block are one allocation, so the object's *memory*
(not the object, which is already destroyed) stays until the last `weak_ptr` is gone.

**What happens if you create two `shared_ptr`s from the same raw pointer?** Two control blocks,
each with count 1, so the object is deleted twice. Copy the first `shared_ptr` instead, or use
`make_shared` and `shared_from_this()`.

**Which thread runs the destructor of a shared object?** The one that drops the last owner, which
can be any thread. Keep such destructors short and lock-free, or hand the cleanup to a known
thread.

**How do you find `shared_ptr` cycles?** LeakSanitizer reports them as indirect leaks at exit (the
test's ASan build did exactly that until it cleaned up). In design, give every relationship one
owning direction.

## Key points

- `unique_ptr`: free. Use it by default.
- `shared_ptr`: 16 bytes, a control block, and an atomic count. A copy costs ~15 ns, and ~400 ns
  when four threads copy the same one.
- `make_shared`: one allocation, but memory is held until the last `weak_ptr` is gone.
- Pass `T&` unless you need ownership; pass `shared_ptr` by value only to store it.
- Never make two owners from one raw pointer. The last owner's thread runs the destructor.
- Circular references leak: counts never reach zero. Give every relationship one owning
  direction and make the back edge `weak_ptr` (or raw, if the owner outlives it), including in
  lambda captures.

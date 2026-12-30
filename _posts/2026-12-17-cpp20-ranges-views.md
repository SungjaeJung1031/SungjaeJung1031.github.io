---
layout: post
topic: modern-cpp
std: "C++20"
order: 2
title: "C++20 std::views: lazy range pipelines and their dangling-view traps"
nav_title: "std::views and dangling views"
date: 2026-12-17 18:00:00 +0900
blurb: "How a view pipeline pulls one element at a time, why that makes infinite ranges and early exits cheap, and the four ways a view can quietly point at memory that's gone."
permalink: /blog/cpp-topics/modern-cpp/views
---

This is the second post in the **non-owning views** group. The
[`std::span` post](/blog/cpp-topics/modern-cpp/span) covered a view as a window over memory. A
range view goes one step further: it's a lazy computation over a range.

C++20's `<ranges>` lets you build a pipeline over a container and loop over the result:

```cpp
#include <ranges>
#include <vector>

namespace views = std::views;

std::vector<int> v{1, 2, 3, 4, 5, 6, 7, 8, 9, 10};

auto even_squares = v | views::filter([](int x) { return x % 2 == 0; })  // 2 4 6 8 10
                      | views::transform([](int x) { return x * x; });   // squares

for (int y : even_squares) { /* 4, 16, 36, 64, 100 */ }
```

`filter` and `transform` are **range adaptors**, and `|` is an overloaded operator that applies an
adaptor to the range on its left (nothing to do with bitwise OR). So `v | filter(f) | transform(g)`
means `transform(filter(v, f), g)`, written left to right in the order the steps happen, like a
shell pipeline (`cat log | grep error | wc -l`). It's also **lazy**: nothing is copied and nothing
runs until the loop asks for the next element.

This post shows how that works, then covers the part that bites people:
a view **refers to** data and never owns it, so it's easy to keep a view alive longer than the
thing it points at.

All the examples are in the
[cpp-std-examples](https://github.com/SungjaeJung1031/cpp-std-examples) repository under
`cpp20/ranges_views/`. Each claim on this page is a `CHECK` or `static_assert` there, and CI runs
them with GCC and Clang, with and without AddressSanitizer.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## The big picture: eager vs lazy

With the same `v`, here's the classic eager way to get the squares of the even numbers:

```cpp
std::vector<int> evens;
std::ranges::copy_if(v, std::back_inserter(evens), [](int x) { return x % 2 == 0; });
std::vector<int> squares;
std::ranges::transform(evens, std::back_inserter(squares), [](int x) { return x * x; });
```

The view pipeline at the top of this post computes the same values without either temporary
vector:

<img src="{{ '/assets/img/content/views/eager-vs-lazy.svg' | relative_url }}" alt="Eager: copy_if makes a temporary vector, then transform makes a result vector. Lazy: filter_view and transform_view sit between the source vector and the loop; each stage asks the one before it for the next element" style="width:100%; max-width:760px;" />

`even_squares` is not a container. It's a small object that holds a reference to `v` and the two
lambdas. When the `for` loop asks for the next element, `transform_view` asks `filter_view`, which
reads from `v` until it finds an even number. One element goes all the way through before the next
one is read.

## Pulling one element at a time

Because the consumer pulls, a view pipeline can start from an **infinite** range and still finish:

```cpp
auto first3 = views::iota(1)                                  // 1, 2, 3, ... forever
            | views::filter([](int x) { return x % 2 == 0; })
            | views::transform([](int x) { return x * x; })
            | views::take(3);                                 // 4, 16, 36
```

<img src="{{ '/assets/img/content/views/pull-trace.svg' | relative_url }}" alt="Trace of iota(1) through filter, transform and take(3): odd numbers are dropped by the filter, 2, 4 and 6 become 4, 16 and 36, and after the third result take stops, so 7 and beyond are never generated" style="width:100%; max-width:760px;" />

The repository checks this directly: a `transform` lambda that counts its calls, followed by
`take(2)`, runs **exactly twice** no matter how long the input is.

```cpp
int calls = 0;
auto counted = v | views::transform([&calls](int x) { ++calls; return x; }) | views::take(2);
for (int x : counted) (void)x;
CHECK(calls == 2);
```

## The adaptors you'll use most

| Adaptor | What it does |
|---|---|
| `filter(pred)` | Keeps elements where `pred` is true |
| `transform(f)` | Applies `f` to each element |
| `take(n)` / `drop(n)` | First `n` / all but the first `n` |
| `take_while(p)` / `drop_while(p)` | Same, but by predicate |
| `reverse` | Iterates backwards (needs a bidirectional range) |
| `iota(a)` / `iota(a, b)` | Infinite / half-open integer sequence |
| `keys` / `values` / `elements<N>` | Pick members of pair- or tuple-like elements |
| `split(delim)` | Splits into subranges without allocating |
| `join` | Flattens a range of ranges |

A few of them in action:

{% raw %}
```cpp
// An index loop with no off-by-one risk
for (int i : views::iota(0, 5)) { /* 0..4 */ }

// Keys and values of a map
const std::map<std::string, int> ages{{"ann", 31}, {"bob", 27}};
for (const auto& name : ages | views::keys) { /* "ann", "bob" */ }

// Split a string without allocating a std::string per piece
std::string_view csv = "a,bb,ccc";
for (auto part : csv | views::split(',')) {
  std::string_view s(part.begin(), part.end());   // "a", "bb", "ccc"
}
```
{% endraw %}

## Trap 1: a view of a local container

This compiles without a warning:

```cpp
auto evens() {
  std::vector<int> v{1, 2, 3, 4, 5, 6};
  return v | std::views::filter([](int x) { return x % 2 == 0; });  // refers to v
}

for (int x : evens()) { ... }   // v is already destroyed
```

<img src="{{ '/assets/img/content/views/view-dangling.svg' | relative_url }}" alt="Inside evens(), the filter_view's ref_view points at vector v on the stack. After evens() returns, v and its heap buffer are destroyed, but the returned view still points there. The fix moves v into an owning_view under the filter" style="width:100%; max-width:760px;" />

`v | filter(...)` wraps an [lvalue](/blog/cpp-topics/cpp-techniques/value-categories) `v` (a named object) in a `ref_view`, which is just a pointer to `v`. When
`evens()` returns, `v` is destroyed and the view points into a dead stack frame. The repository
has this exact code in `traps/dangling_view.cpp` (built only with `-DCSE_BUILD_TRAPS=ON`).
AddressSanitizer stops it on the first read:

```text
==ERROR: AddressSanitizer: stack-use-after-return on address 0x7ff081700068
READ of size 8 at 0x7ff081700068 thread T0
    #1 in std::vector<int, std::allocator<int> >::end()
```

Without a sanitizer it may print the right answer, which is the dangerous part.

**The fix** is one `std::move`. An rvalue container (a temporary, or one passed through `std::move`) piped into an adaptor is moved into an
`owning_view`, so the pipeline carries the vector with it:

```cpp
auto make_evens() {
  std::vector<int> local{1, 2, 3, 4, 5, 6};
  return std::move(local) | views::filter([](int x) { return x % 2 == 0; });  // owns the vector
}
CHECK(std::ranges::equal(make_evens(), std::vector{2, 4, 6}));
```

`owning_view` was added to C++20 as a defect report (P2415), so current GCC and Clang standard
libraries support it in `-std=c++20` mode. The repository checks it with GCC 13 and Clang 18.

### The safety net: `std::ranges::dangling`

The standard does catch one common form of this. If you call an algorithm that returns an
iterator on a **temporary** range, you get a `std::ranges::dangling` instead of an iterator, and
using it doesn't compile:

```cpp
std::vector<int> make_vector() { return {1, 2, 3}; }

auto it = std::ranges::find(make_vector(), 3);
static_assert(std::is_same_v<decltype(it), std::ranges::dangling>);
// *it;   // compile error: std::ranges::dangling can't be dereferenced
```

This only works because the compiler can see the argument is a temporary. Returning a view of a
local, as in `evens()`, isn't caught.

## Trap 2: a lambda that captures a local by reference

Same problem, different place. The view itself may own its data, but the lambda inside it doesn't:

```cpp
auto above(const std::vector<int>& v, int limit) {
  return v | views::filter([&](int x) { return x > limit; });   // captures 'limit' by reference
}
```

`limit` is a parameter, so it's gone when `above` returns, and every call to the predicate reads a
dead stack slot. Capture by value: `[limit](int x) { return x > limit; }`. The rule of thumb is that
**a lambda stored in a view that leaves the function must not capture anything by reference**.

## Trap 3: `filter_view` caches `begin()`

The standard requires `begin()` to be amortized O(1). For `filter_view`, finding the first match
means scanning, so it does that once and **caches** the result. The repository measures it with a
predicate that counts its calls:

```cpp
calls = 0;
auto big = v | views::filter([&calls](int x) { ++calls; return x > 4; });   // v = 1..10
for (int x : big) (void)x;
CHECK(calls == 10);   // first pass tests every element
calls = 0;
for (int x : big) (void)x;
CHECK(calls == 5);    // begin() is cached at 5, so only 6..10 are tested
```

<img src="{{ '/assets/img/content/views/filter-cache.svg' | relative_url }}" alt="First pass: the predicate x > 4 runs on all 10 elements and begin() caches the position of 5. Second pass: begin() returns the cached position, so only 6 to 10 are tested. Trap: if element 5 is changed to 0, the view still starts there and yields 0" style="width:100%; max-width:760px;" />

That's an optimization until you modify the underlying data. If you change the cached element so
it no longer matches and iterate again, the view still starts at the old position. The standard
calls it undefined behavior; in practice, with GCC and Clang, the stale element comes out of the
view (`0`, which fails `x > 4`). **Don't mutate what a filter view sits on between passes.**
Build a new view instead.

## Trap 4: views you can't iterate through `const&`

That cache also means iterating a `filter_view` modifies it, so a `const filter_view` isn't a
range:

```cpp
static_assert(!std::ranges::range<const decltype(big)>);       // filter: not const-iterable
auto doubled = v | views::transform([](int x) { return 2 * x; });
static_assert(std::ranges::range<const decltype(doubled)>);    // transform: fine
```

So this generic function fails to compile as soon as someone passes it a filter:

```cpp
void print_all(const auto& r) { for (const auto& x : r) std::cout << x; }   // breaks on filter
void print_all(auto&& r)      { for (const auto& x : r) std::cout << x; }   // works for all views
```

`filter`, `drop_while`, `split` and `chunk_by` (C++23) all behave this way. Take views by
[forwarding reference](/blog/cpp-topics/cpp-techniques/value-categories#forwarding-references) (`auto&&`, which accepts
both named views and temporaries) or by value. Views are cheap to copy.

## Quick review

**What does "lazy" mean for a view?** Building `v | filter(f) | transform(g)` does no work. It
creates an object that remembers the source and the steps. Elements are computed one at a time
while you iterate, so `take(5)` on an infinite `iota` stops after five.

**What's the difference between a view and a container?** A container owns its elements. A view
refers to a source (or generates values) and is cheap to copy. Copying a view never copies the
elements.

**How can a view dangle?** Returning a view of a local container, or a view whose lambda captures
a local by reference. Fix: `std::move` the container into the pipeline (it becomes an
`owning_view`) and capture by value.

**Why can't some views be iterated through `const&`?** `filter_view` and `drop_while_view` cache
`begin()` on first use, which changes their state. Take views as `auto&&` or by value.

**Is a view pipeline slower than a hand-written loop?** Usually not with optimization on; it
inlines into the same loop. Debug builds are much slower, and some views (filter) re-check
elements when you iterate twice.

## Key points

- A view is a **recipe**, not a container: a reference to the source plus the operations. Nothing
  runs until you iterate, and then one element at a time.
- That makes `iota(...) | ... | take(n)` and early exits cheap, and avoids temporaries.
- A view never owns an **lvalue** source. Don't return a view of a local; `std::move` the
  container into the pipeline to get an `owning_view`.
- Lambdas in a returned view must capture by value.
- `filter_view` caches `begin()`. Don't modify the elements under it between passes.
- Pass views as `auto&&`, not `const auto&`.
- To turn a view back into a container, C++23 has `std::ranges::to<std::vector>()`. In C++20, use
  `std::vector(r.begin(), r.end())` on a `common_view`.

Next: the ranges library is specified in terms of **concepts** (`std::ranges::range`,
`std::ranges::view`, `std::ranges::input_range`), which is where the generic-code group of these
notes starts.

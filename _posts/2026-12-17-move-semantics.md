---
layout: post
topic: performance
order: 3
title: "Move semantics: what std::move really does"
nav_title: "Move semantics"
date: 2026-12-17 22:45:00 +0900
blurb: "std::move is a cast, a move steals a buffer in 0.02 us where a copy takes 14 ms, a missing noexcept makes vector growth 2.5x slower, and the return std::move and destructor mistakes that quietly turn moves back into copies."
permalink: /blog/cpp-topics/performance/move-semantics
---

The third post of the **performance fundamentals** series. Move semantics, added in
C++11, raises three practical questions: *what does `std::move` do, why should a move
constructor be `noexcept`, and when does returning a local copy it?* The short answers are
surprising enough that it's worth counting every copy and move to check them. If *lvalue* and
*rvalue* are new words, [Value categories](/blog/cpp-topics/cpp-techniques/value-categories) explains them step by step.

The examples are in [cpp-under-the-hood](https://github.com/SungjaeJung1031/cpp-under-the-hood)
under `performance/move_semantics/`. The test uses a `Tracer` type that counts its own copies and
moves (`T` in the snippets below), so each claim is checked on
those counts. Timings are GCC 13 and Clang 18 at -O2.

## Copy vs move

A `std::vector` or `std::string` is a small handle (pointer, size, capacity) to a buffer on the
heap. Copying it must allocate a new buffer and copy every element. Moving it only takes the
pointer and leaves the source empty.

<img src="{{ '/assets/img/content/move-semantics/copy-vs-move.svg' | relative_url }}" alt="Copying a vector of strings allocates a new buffer and copies every string: 14 ms for a million 48-character strings. Moving it copies the three pointers of the handle into the new vector and sets the old one to null and zero: 0.02 microseconds" style="width:100%; max-width:760px;" />

*Time for one copy or one move of the whole vector. Note the units: ms against us. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

| a `vector` of 1M strings (48 chars) | GCC | Clang |
|---|---|---|
| copy | 14.3 ms | 13.7 ms |
| move | 0.024 us | 0.028 us |

That's the whole point of moves: a factor of about 600,000 here, and the gap grows with the size.
The moved-from object is still a valid object in an **unspecified** state. You may destroy it or
assign to it; don't read it and expect anything.

## `std::move` doesn't move

`std::move(x)` is only a cast to an rvalue reference, `static_cast<T&&>(x)`. It tells overload
resolution "you may steal from this". The actual move happens in the move constructor or move
assignment that receives it, if there is one.

```cpp
T a;
T&& r = std::move(a);   // nothing happens; a is untouched
T b = std::move(a);     // now T's move constructor runs

const T c;
T d = std::move(c);     // const T&& can't bind to T&&: the copy constructor runs
```

The last case is a classic bug: `std::move` on a `const` object compiles without a warning and
silently copies. The test checks it (`copies == 1, moves == 0`).

An expression's **category** says whether it can be moved from. An **lvalue** refers to an object that
can be used again, usually by name. A **prvalue** is a temporary value. An **xvalue** is an existing
object marked as no longer needed. Prvalues and xvalues together are **rvalues**, and `T&&`, an
**rvalue reference**, accepts only those ([more in Value categories](/blog/cpp-topics/cpp-techniques/value-categories)):

| expression | category | binds to |
|---|---|---|
| `x` (a named variable, even of type `T&&`) | lvalue | `T&`, `const T&` |
| `T{}`, `f()` returning `T` | prvalue | `T&&`, `const T&` |
| `std::move(x)` | xvalue | `T&&`, `const T&` |

A named rvalue reference is itself an lvalue. Inside `void f(T&& t)`, you must write
`std::move(t)` again to pass it on as an rvalue (or `std::forward<U>(t)` in a template taking
`U&&`, which [keeps the category the caller passed](/blog/cpp-topics/cpp-techniques/value-categories#forwarding-references)).

## Why the move constructor must be `noexcept`

When a `vector` runs out of capacity, it allocates a bigger buffer and transfers the old elements.
If a move threw halfway through, some old elements would already be gutted and `push_back` could
not restore them. To keep its **strong exception guarantee**, `vector` uses
`std::move_if_noexcept`: it moves only if the move constructor is `noexcept` (or the type can't be
copied), and copies otherwise.

<img src="{{ '/assets/img/content/move-semantics/vector-growth.svg' | relative_url }}" alt="When a full vector grows it allocates twice the space and transfers the old elements. With a noexcept move constructor it moves them; without noexcept it copies them so that the old buffer stays intact if something throws. Pushing a million 48-character strings: 27.4 ms with a noexcept move, 69.0 ms when the move isn't noexcept, 25.2 ms with reserve first" style="width:100%; max-width:760px;" />

```cpp
template <bool kNoexcept>
struct Str {
  std::string s;
  Str(Str&& o) noexcept(kNoexcept) : s(std::move(o.s)) {}   // the only difference
};
```

*Time to push all one million strings. Compare the rows. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

| push 1M 48-char strings | GCC | Clang |
|---|---|---|
| `noexcept` move | 27.4 ms | 27.6 ms |
| move not `noexcept` (copies on every growth) | 69.0 ms | 65.2 ms |
| `reserve()` first (no growth at all) | 25.2 ms | 21.9 ms |

Forgetting one keyword made it **2.5x slower**, with no warning. Defaulted and implicit move
constructors are `noexcept` automatically when the members' are, which is one more reason for the
rule of zero below. When you write one by hand, add `noexcept`, and check it with
`static_assert(std::is_nothrow_move_constructible_v<T>)`.

## Returning objects: elision, NRVO, and `return std::move`

```cpp
T make_prvalue() { return T{}; }             // 0 copies, 0 moves: guaranteed (C++17)
T make_named()   { T t; ...; return t; }     // 0 on GCC and Clang (NRVO), at most 1 move
T make_moved()   { T t; ...; return std::move(t); }   // always 1 move
```

- Returning a **prvalue** constructs the object directly in the caller's storage. Since C++17
  this is guaranteed, and works even for types that can't be copied or moved.
- Returning a **named local** allows the compiler to build it in the caller's storage too (named
  return value optimization). If it can't, the return is treated as an rvalue and *moved*
  automatically (copied only if the type has no usable move constructor).
- `return std::move(t);` changes the expression from a name to an xvalue, which disables NRVO.
  The result is one move that didn't need to happen. GCC and Clang both warn about it with
  `-Wpessimizing-move` (in `-Wall`).

The rule: **return locals by name, never with `std::move`.**

## Taking parameters you keep: pass by value, then move

```cpp
struct Widget {
  T name;
  void set(T n) { name = std::move(n); }
};

w.set(name);   // lvalue: 1 copy (into n) + 1 move (into name)
w.set(T{});    // rvalue: 1 move  (the prvalue becomes n directly)
```

One function handles both cases at the cost of one extra move. The alternative is two overloads,
`set(const T&)` and `set(T&&)`, which save that move but double the code (and grow as 2ⁿ with
more parameters). Pass-by-value-and-move is the usual choice for constructors and setters that
store their argument. For parameters a function only reads, keep `const T&`.

## The rule of zero, and how a destructor removes your moves

A class with only well-behaved members (`std::string`, `std::vector`, `std::unique_ptr`) gets
correct, `noexcept` copy and move operations for free. Writing none of the five special members is
the **rule of zero**.

The trap is that **declaring a destructor**, even an empty one, suppresses the implicit move
constructor and move assignment. The copy operations are still generated, so code that "moves"
the object silently copies it:

```cpp
struct RuleOfZero    { T member; };
struct WithDestructor { T member; ~WithDestructor() {} };

RuleOfZero b = std::move(a);       // 1 move
WithDestructor d = std::move(c);   // 1 copy!
```

If a class needs a destructor (for logging, or a `virtual ~Base()`), add
`Widget(Widget&&) = default;` and the other special members explicitly (the rule of five).

## Quick review

**What does `std::move` do?** Nothing at run time. It casts its argument to an rvalue reference
so that overload resolution picks the move constructor or move assignment, which do the actual
work.

**Why should a move constructor be `noexcept`?** Containers like `vector` use
`std::move_if_noexcept` when they reallocate. Without `noexcept` they copy instead, to keep the
strong exception guarantee. Measured: 2.5x slower growth.

**Should I write `return std::move(local);`?** No. It disables NRVO and forces a move. Returning
the name already moves if the copy can't be elided. The compiler warns (`-Wpessimizing-move`).

**What state is a moved-from object in?** Valid but unspecified for standard types: you can
destroy it or assign to it. Your own types should at least keep that guarantee.

**What's the difference between `std::move` and `std::forward`?** `std::move` always casts to an
rvalue. `std::forward<T>` casts to an rvalue only if the original argument was an rvalue; it's for
forwarding references (`template <class T> void f(T&& x)`).

**When does the compiler not generate a move constructor?** When the class declares a copy
constructor, copy assignment, move assignment or destructor. Moves then fall back to copies.

## Key points

- A move takes the buffer instead of copying it: 14 ms vs 0.02 us for a vector of 1M strings.
- `std::move` is a cast. `std::move` on a `const` object copies.
- Make move constructors `noexcept`, or `vector` copies on every reallocation (2.5x slower here).
- Return locals by name. `return std::move(x)` prevents elision.
- Sink parameters: take by value and `std::move` into place.
- Prefer the rule of zero. A user-declared destructor silently turns moves into copies.

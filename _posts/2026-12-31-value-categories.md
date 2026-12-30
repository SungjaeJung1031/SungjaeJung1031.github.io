---
layout: post
topic: cpp-techniques
order: 1
title: "Value categories: lvalues, rvalues and forwarding"
nav_title: "Value categories"
date: 2026-12-31 01:00:00 +0900
blurb: "What lvalue, xvalue and prvalue mean, how to ask the compiler, why a T&& variable is an lvalue, and what std::forward does, with every claim checked by a test."
permalink: /blog/cpp-topics/cpp-techniques/value-categories
---

The words *lvalue* and *rvalue* appear in compiler errors, in the documentation of `std::move`, and
in most template code. They answer one practical question: **may this code take the object's
contents, or will someone still use it?** This post defines the terms, shows how to make the
compiler tell you which one you have, and ends with `std::forward` and three traps.

The example is in [cpp-tricks](https://github.com/SungjaeJung1031/cpp-tricks) under
`tricks/value_categories/`. In the snippets, `static_assert(x)` is checked by the compiler, and
`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.
Everything passes on GCC 13 and Clang 18 in C++20 mode.

## Two questions about an expression

A value category belongs to an **expression**, not to an object or a type. The same string can be
named by an lvalue expression on one line and an rvalue expression on the next. Two questions
decide the category:

1. **Does it have identity?** Does the expression refer to an object that exists on its own, so
   that another expression could refer to the same one?
2. **Can it be moved from?** May the code receiving it take its contents, because nobody is
   expected to need them afterwards?

<img src="{{ '/assets/img/content/value-categories/categories.svg' | relative_url }}" alt="Three categories by two questions. An lvalue such as s has identity and can't be moved from. An xvalue such as std::move(s) has identity and can be moved from. A prvalue such as 42 or make() has no identity and can be moved from. lvalue and xvalue together are glvalues; xvalue and prvalue together are rvalues" style="width:100%; max-width:760px;" />

- **lvalue**: has identity, can't be moved from. A variable's name (`s`), or something that leads to
  an existing object (`v[0]`, `*p`).
- **prvalue** ("pure rvalue"): no identity yet, only a value. `42`, `i + 1`, a call to a function
  that returns by value.
- **xvalue** ("expiring value"): has identity, but its owner has said it's no longer needed.
  `std::move(s)` is the usual one.
- **rvalue** means "prvalue or xvalue": the ones you may move from. **glvalue** means "lvalue or
  xvalue": the ones with identity.

The names come from C, where an lvalue could stand on the **l**eft of `=`. That's no longer a
reliable test: a `const int` is an lvalue you can't assign to, and `make() = "x"` compiles even
though `make()`, a function returning a `std::string`, is a prvalue.

## Ask the compiler

You don't have to memorize a list. `decltype((e))`, with **two** pairs of parentheses, gives a
type that encodes the category of `e`: `T&` for an lvalue, `T&&` for an xvalue, and plain `T` for a
prvalue. Three versions of one variable template turn that into a word:

```cpp
template <class T> constexpr std::string_view category      = "prvalue";   // plain T
template <class T> constexpr std::string_view category<T&>  = "lvalue";
template <class T> constexpr std::string_view category<T&&> = "xvalue";

#define CATEGORY(e) category<decltype((e))>
```

It's a macro because a function parameter would give the argument a name, and that changes the
category. Now ask about some expressions:

```cpp
std::string make() { return "made"; }
struct Point { int x = 0; };

std::string s = "hello";
std::string&& r = std::move(s);
int i = 0;

static_assert(CATEGORY(s)            == "lvalue");
static_assert(CATEGORY(++i)          == "lvalue");    // (1)
static_assert(CATEGORY("text")       == "lvalue");    // (2)
static_assert(CATEGORY(r)            == "lvalue");    // (3)

static_assert(CATEGORY(42)           == "prvalue");
static_assert(CATEGORY(i++)          == "prvalue");   // (1)
static_assert(CATEGORY(make())       == "prvalue");

static_assert(CATEGORY(std::move(s)) == "xvalue");
static_assert(CATEGORY(Point{}.x)    == "xvalue");    // (4)
```

1. `++i` returns `i` itself. `i++` returns the old value, which isn't stored in any variable.
2. A string literal is an array in the program's memory, with an address, so it's an lvalue. It's
   the only kind of literal that is.
3. `r` is declared `std::string&&`, but the expression `r` is a variable's name, so it's an lvalue. This is the
   most confusing rule of all, and it gets [its own section](#a-named-t-is-an-lvalue) below.
4. A member of a temporary expires together with the temporary.

With **one** pair of parentheses, `decltype(r)` answers a different question: how was `r`
declared? That's `std::string&&`. `decltype((r))` is `std::string&`.

## What binds to what

A **reference** is another name for an existing object. The category matters because it decides
which kind of reference accepts the expression, and so which overload runs. Three overloads that
report which one was chosen show it:

```cpp
std::string_view which(std::string&)       { return "string&"; }
std::string_view which(const std::string&) { return "const string&"; }
std::string_view which(std::string&&)      { return "string&&"; }

std::string s = "a";
const std::string c = "b";
CHECK(which(s)            == "string&");
CHECK(which(c)            == "const string&");
CHECK(which(make())       == "string&&");
CHECK(which(std::move(s)) == "string&&");
CHECK(which(std::move(c)) == "const string&");   // const: can't be moved from
```

| parameter | lvalue | `const` lvalue | rvalue | meaning |
|---|---|---|---|---|
| `T&` | yes | no | no | "I may change your object" |
| `const T&` | yes | yes | yes | "I only read it" |
| `T&&` (rvalue reference) | no | no | yes | "I may take its contents" |

`const T&` accepts everything, which is why it's the normal choice for a parameter that is only
read. When both `const T&` and `T&&` accept an rvalue, `T&&` wins. That single preference is how
moving works: a class has a copy constructor taking `const T&` and a move constructor taking `T&&`,
and the category of the argument picks one. `std::move(s)` moves nothing itself. It's a cast that
turns the lvalue `s` into an xvalue, so that the `T&&` overload is chosen. What that saves is measured
in [Move semantics](/blog/cpp-topics/performance/move-semantics).

## A named `T&&` is an lvalue

Inside a function that takes `std::string&&`, what's the category of the parameter?

```cpp
std::string_view pass_name(std::string&& s)  { return which(s); }
std::string_view pass_moved(std::string&& s) { return which(std::move(s)); }

CHECK(pass_name(make())  == "string&");
CHECK(pass_moved(make()) == "string&&");
```

`pass_name` received an rvalue and passed on an lvalue. The `&&` in the parameter's type says what
the **caller** may pass. Inside the function, `s` is a name, and a name can be used again on the
next line.

The rule protects you. If `s` were an rvalue here, the first function it was passed to could
empty it, and every later line would see an empty string. Instead, you write
`std::move(s)` at the **last** use, where you know it's safe.

## Forwarding references

Now a function template that stores whatever it gets. It should copy an lvalue and move an rvalue.
To watch it, `Tracer` counts how it was constructed and marks an object that was moved from:

```cpp
struct Tracer {
  static inline int copies = 0;
  static inline int moves = 0;
  bool emptied = false;

  Tracer() = default;
  Tracer(const Tracer&) { ++copies; }
  Tracer(Tracer&& other) noexcept { ++moves; other.emptied = true; }
};

template <class T>
void store_name(std::vector<Tracer>& out, T&& x) {
  out.push_back(x);
}
template <class T>
void store_move(std::vector<Tracer>& out, T&& x) {
  out.push_back(std::move(x));
}
template <class T>
void store_forward(std::vector<Tracer>& out, T&& x) {
  out.push_back(std::forward<T>(x));
}
```

When `T` is deduced from the argument, `T&&` is not an rvalue reference but a **forwarding
reference**: it accepts lvalues and rvalues. The three bodies differ only in how they pass `x` on.
Each is called twice with a `Tracer` named `t`: once passing `t`, once passing `std::move(t)`:

*Constructor calls for one stored object (counts, not times), and whether the caller's `t` was moved from.*

| body | called with an lvalue `t` | called with `std::move(t)` |
|---|---|---|
| `push_back(x)` | 1 copy | **1 copy**: the move was lost |
| `push_back(std::move(x))` | **1 move: the caller's `t` was emptied** | 1 move |
| `push_back(std::forward<T>(x))` | 1 copy | 1 move |

The first row is only slow. The second is a bug: the caller wrote `store_move(out, t)`, with no
`std::move` in sight, and lost its object. Only `std::forward` does what the caller asked for in both
columns.

## How `std::forward` knows

By the time `x` has a name, it's an lvalue in both cases. The information about the original
argument survives in one place: the deduced type `T`.

<img src="{{ '/assets/img/content/value-categories/forward.svg' | relative_url }}" alt="Two calls to store(T&& x). Passing the lvalue t deduces T as Tracer&, so T&& collapses to Tracer& and forward gives an lvalue: copy. Passing std::move(t) deduces T as Tracer, so T&& is Tracer&& and forward gives an xvalue: move" style="width:100%; max-width:760px;" />

Two rules produce this:

- **Deduction.** For a forwarding reference, an lvalue argument of type `Tracer` deduces `T` as
  `Tracer&`. An rvalue deduces plain `Tracer`.
- **Reference collapsing.** C++ has no reference to a reference, so when substitution would produce
  one, the two collapse. The result is `&&` only if both are `&&`:

```cpp
template <class T> using AddRR = T&&;
static_assert(std::is_same_v<AddRR<int>,   int&&>);
static_assert(std::is_same_v<AddRR<int&>,  int&>);    // & wins
static_assert(std::is_same_v<AddRR<int&&>, int&&>);
```

`std::forward<T>(x)` is then just a cast to `T&&`. This is its core, and it works the same in the
tests:

```cpp
template <class T>
constexpr T&& my_forward(std::remove_reference_t<T>& x) noexcept {
  return static_cast<T&&>(x);
}
```

`std::remove_reference_t<T>` turns `Tracer&` back into `Tracer`. It also stops the compiler from
deducing `T` from `x`, which is always an lvalue here. That's why you must write the `<T>` in
`std::forward<T>(x)`: it carries the information. So `std::move` casts to an rvalue always, and
`std::forward<T>` only if an rvalue came in.

**Not every `T&&` is a forwarding reference.** It must be exactly `T&&`, with `T` deduced by this
very call:

```cpp
template <class T> void take_vector(std::vector<T>&&);   // (1) no
template <class T> void take_const(const T&&);           // (2) no
template <class T> struct Box { void put(T&&); };        // (3) no
void take_any(auto&&);                                   // (4) yes
```

1. The parameter is a `std::vector<T>&&`, not exactly `T&&`. It accepts only rvalue vectors.
2. The `const` rules it out.
3. `T` was fixed when you wrote `Box<std::string>`, so `put` takes a plain `std::string&&`.
4. `auto&&` is the C++20 shorthand for a template parameter with `T&&`.

With `auto&&` there's no `T` to name, so you forward with `std::forward<decltype(x)>(x)`.

## Three traps

**1. `std::move` on a `const` object copies.** The result is a `const` rvalue, which `Tracer&&`
can't accept and `const Tracer&` can. It compiles with no error:

```cpp
const Tracer c;
Tracer d = std::move(c);   // 1 copy, 0 moves
```

Don't make an object `const` if you plan to move from it.

**2. A reference to a temporary, through a function.** Binding a reference directly to a prvalue
keeps the temporary alive as long as the reference. Passing it through a function that returns a
reference doesn't:

```cpp
const std::string& longer(const std::string& a, const std::string& b) {
  return a.size() < b.size() ? b : a;
}

// The temporary lives as long as ok.
const std::string& ok = make() + "!";

// Dangles: both temporaries are gone after this line.
const std::string& bad = longer(make(), std::string("a longer string"));

// Fine: the string is copied before the temporaries go away.
std::string fine = longer(make(), std::string("a longer string"));
```

The compiler sees only that `longer` returns a reference, not where it points. Both temporaries are
destroyed at the end of the full statement. Reading `bad` afterwards is stopped by
AddressSanitizer (`-fsanitize=address`) with `stack-use-after-scope`. GCC 13 also warns at compile
time with `-Wdangling-reference` (in its `-Wall`); Clang 18 says nothing. `std::max` and `std::min`
have the same shape and the same trap.

**3. Moving or forwarding the same object twice.** After the first `std::move(x)` or
`std::forward<T>(x)`, the contents may be gone. In a loop, that means from the second round on:

```cpp
template <class T>
void store_twice(std::vector<Tracer>& out, T&& x) {
  out.push_back(x);                    // copy while x is still needed
  out.push_back(std::forward<T>(x));   // give it away at the last use
}
```

A fourth one, `return std::move(local);`, is covered in
[Move semantics](/blog/cpp-topics/performance/move-semantics#returning-objects-elision-nrvo-and-return-stdmove).

## Which one to write

| you are writing | parameter | pass it on with |
|---|---|---|
| a function that only reads | `const T&` (or by value for small types) | the name |
| a function that keeps its argument | `T` by value | `std::move(x)` |
| a move constructor or move assignment | `T&&` | `std::move(x)` |
| a template that hands arguments to something else | `T&&` with `T` deduced | `std::forward<T>(x)` |

Most code needs only the first two rows. Forwarding is for wrappers such as `emplace_back`,
`std::make_unique`, or the thread pool's [`submit()`](/blog/cpp-topics/thread-pool/baseline).

## Quick review

**What's the difference between an lvalue and an rvalue?** An lvalue refers to an object that can be
used again, usually by name. An rvalue is a temporary value, or an object marked as no longer needed,
so its contents may be taken.

**What's the difference between a prvalue and an xvalue?** Both are rvalues. A prvalue is a value with
no identity yet (`42`, `make()`). An xvalue refers to an existing object that is about to expire
(`std::move(s)`).

**Given `std::string&& r`, is `r` an lvalue or an rvalue?** The expression `r` is an lvalue, because
it names a variable. Its declared type is an rvalue reference. Type and category are separate things.

**What's the difference between `std::move` and `std::forward`?** Both are casts. `std::move` always
gives an rvalue. `std::forward<T>` gives an rvalue only if the original argument was one.

**When is `T&&` a forwarding reference?** When it's exactly `T&&` and `T` is deduced by that call, or
when it's `auto&&`. `std::vector<T>&&`, `const T&&` and a class template's `T&&` are rvalue
references.

**What is reference collapsing?** The rule for a reference to a reference: the result is `&&` only if
both are `&&`, otherwise `&`. It's what lets one `T&&` parameter accept both categories.

## Key points

- Category belongs to the expression: identity and "may I move from it?" decide it.
- `decltype((e))` tells you: `T&` is an lvalue, `T&&` an xvalue, `T` a prvalue.
- A variable's name is an lvalue, even when its type is `T&&`. Write `std::move` at the last use.
- `const T&` accepts everything; `T&&` wins for rvalues. That preference is what makes moves happen.
- In a template taking `T&&`, use `std::forward<T>(x)`. `std::move(x)` would empty the caller's object.
- `std::move` on a `const` object copies, and a reference returned through a function doesn't keep a
  temporary alive.

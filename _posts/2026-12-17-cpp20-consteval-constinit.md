---
layout: post
topic: modern-cpp
std: "C++20"
order: 5
title: "C++20 consteval, constinit and constexpr containers: deciding when code runs"
nav_title: "consteval, constinit, constexpr"
date: 2026-12-17 19:15:00 +0900
blurb: "constexpr may run at compile time, consteval must, and constinit fixes the static initialization order problem without making anything const. Plus std::vector and std::sort inside the compiler, and how constant evaluation catches undefined behavior."
permalink: /blog/cpp-topics/modern-cpp/consteval-constinit
---

The last post in the **generic code and compile time** group. Concepts and `<=>` were about what
a type can do; this one is about **when** code runs. C++20 adds two keywords next to `constexpr`
and lets the standard containers work at compile time. Together they answer three practical
questions: how to force a computation into the compiler, how to avoid the static initialization
order bug, and how to build lookup tables with ordinary code.

The examples are in [cpp-std-examples](https://github.com/SungjaeJung1031/cpp-std-examples) under
`cpp20/consteval_constinit/`. Every compile error quoted here was checked with GCC 13 and Clang 18.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## The four keywords at a glance

| Keyword | Guarantees | Variable still mutable? |
|---|---|---|
| `constexpr` function | *May* run at compile time | n/a |
| `consteval` function | *Must* run at compile time | n/a |
| `constexpr` variable | Initialized at compile time | No, it's `const` |
| `constinit` variable | Initialized at compile time | **Yes** |

<img src="{{ '/assets/img/content/consteval/when.svg' | relative_url }}" alt="A table of when code runs: a constexpr function runs at compile time in a static_assert and at run time with a runtime argument; a consteval function only at compile time; a constexpr table is built by the compiler and only read at run time; a constinit variable gets its initial value from the compiler and is changed at run time; ordinary code runs at run time" style="width:100%; max-width:760px;" />

## `constexpr`: may run at compile time

A `constexpr` function runs in the compiler when the result is needed as a constant, and as
normal code otherwise. Same function, both worlds:

```cpp
constexpr int square(int x) { return x * x; }
int runtime_value();              // returns 3, but the compiler can't see that

static_assert(square(4) == 16);   // evaluated by the compiler
const int x = runtime_value();
CHECK(square(x) == 9);            // ordinary call at run time
```

That flexibility is also its weakness: if you **meant** something to be computed at compile time
and an argument turns out not to be constant, the compiler quietly makes it a runtime call.

## `consteval`: must run at compile time

A `consteval` ("immediate") function can only be called with constant arguments, and every call
is evaluated by the compiler. The classic use is hashing string literals so they can be `switch`
labels:

```cpp
consteval std::uint32_t fnv1a(std::string_view s) {
  std::uint32_t h = 2166136261u;
  for (char c : s) {
    h ^= static_cast<unsigned char>(c);
    h *= 16777619u;
  }
  return h;
}

// hash_of_input: the same hash of the user's input, computed at run time
switch (hash_of_input) {
  case fnv1a("start"): ...   // case labels must be constants: consteval guarantees it
  case fnv1a("stop"):  ...
}
```

Pass it something that isn't constant and you get an error instead of a silent runtime call:

```text
error: the value of 'y' is not usable in a constant expression
```

(For the runtime side, use a separate `constexpr` hash with the same algorithm, so both sides of
the `switch` agree.)

## `constexpr` containers: `std::vector` inside the compiler

C++20 allows `new` and `delete` during constant evaluation. That makes `std::vector`,
`std::string` and most algorithms usable in `constexpr` functions:

```cpp
constexpr int sum_of_top3() {
  std::vector<int> v{5, 1, 4, 2, 3};
  std::sort(v.begin(), v.end());       // std::sort is constexpr in C++20
  return v[4] + v[3] + v[2];
}
static_assert(sum_of_top3() == 12);

constexpr std::size_t greeting_length() {
  std::string s = "hello";
  s += ", world";
  return s.size();
}
static_assert(greeting_length() == 12);
```

<img src="{{ '/assets/img/content/consteval/transient.svg' | relative_url }}" alt="Inside the compiler, sum_of_top3 creates a vector, sorts it, computes 12, and destroys the vector; only the value 12 leaves the evaluation. A constexpr vector variable is an error because its heap block would have to exist at run time" style="width:100%; max-width:760px;" />

The rule is that the allocation is **transient**: it must be freed before the evaluation ends.
Only values leave. So this doesn't compile:

```cpp
constexpr std::vector<int> v{1, 2, 3};
// Clang: pointer to subobject of heap-allocated object is not a constant expression
```

If you need the data at run time, copy it into a `std::array` at the end of the `constexpr`
function. That's how compile-time lookup tables are written now, with ordinary loops:

```cpp
constexpr std::array<std::uint8_t, 256> make_popcount_table() {
  std::array<std::uint8_t, 256> t{};
  for (int i = 0; i < 256; ++i) t[i] = (i & 1) + t[i / 2];
  return t;
}
constexpr auto kPopcount = make_popcount_table();   // in read-only data, zero startup cost
static_assert(kPopcount[0xFF] == 8);
```

(For this particular table, [`std::popcount` from `<bit>`](/blog/cpp-topics/modern-cpp/bit) is
a single instruction. The pattern is what matters: CRC tables, character classes, parser tables.)

## `constinit`: the static initialization order fix

Globals in different `.cpp` files are initialized in an unspecified order. If one global's
initializer reads another, it may read it before it's constructed:

<img src="{{ '/assets/img/content/consteval/init-order.svg' | relative_url }}" alt="Before main, phase 1 is constant initialization of constinit, constexpr and zero-initialized variables, baked into the binary so order doesn't matter. Phase 2 is dynamic initialization, whose order across files is unspecified; if g_level is initialized before g_log, it reads an unconstructed Logger" style="width:100%; max-width:760px;" />

Variables with a **constant initializer** skip that problem entirely: their values are written
into the binary, so they're ready before any code runs. `constinit` makes that a requirement the
compiler checks:

```cpp
constinit int g_counter = square(4);   // OK: computed at compile time
++g_counter;                           // and still mutable

constinit int g_bad = runtime_value();
// error: 'constinit' variable 'g_bad' does not have a constant initializer
```

The difference from `constexpr` is the last line of the table above: a `constinit` variable can
change. It's for counters, configuration defaults, and especially `thread_local` variables, where
`constinit` also lets the compiler skip the "is it initialized yet?" check on every access.

## Bonus: the compiler as an undefined behavior checker

Constant evaluation isn't allowed to have undefined behavior. So the same function that silently
reads past an array at run time is a compile error inside a `static_assert`:

```cpp
constexpr int f(int i) { int a[3]{1, 2, 3}; return a[i]; }
static_assert(f(3) == 0);
// GCC:   array subscript value '3' is outside the bounds of array 'a' of type 'int [3]'
// Clang: read of dereferenced one-past-the-end pointer is not allowed in a constant expression
```

<img src="{{ '/assets/img/content/consteval/ub.svg' | relative_url }}" alt="At run time, f(3) reads past the array with no error. In a static_assert, the compiler rejects f(3) with an out-of-bounds error" style="width:100%; max-width:760px;" />

Signed overflow works the same way (`overflow in constant expression`). A few `static_assert`s on
a `constexpr` function are a cheap sanitizer for the inputs they cover.

## `std::is_constant_evaluated()`

Sometimes a function wants a different implementation in each world, for example a compiler
intrinsic at run time and a plain loop in the compiler:

```cpp
constexpr int where() { return std::is_constant_evaluated() ? 1 : 2; }

constexpr int a = where();   // 1
int b = where();             // 2
```

C++23 replaces this with the clearer `if consteval { ... }`.

## Quick review

**`constexpr` vs `consteval`?** A `constexpr` function *can* run at compile time when its
arguments are constants, and otherwise runs at run time. A `consteval` function *must* produce a
constant; calling it with run-time values is an error.

**What is the static initialization order fiasco, and how does `constinit` help?** Globals in
different translation units are initialized in an unspecified order, so one can read another
before it's initialized. `constinit` requires compile-time (constant) initialization, which
happens before any dynamic initialization, so the problem can't arise for that variable.

**Is a `constinit` variable `const`?** No. It's initialized at compile time but can be modified
later. `constexpr` implies `const`; `constinit` doesn't.

**Can you use `std::vector` in a `constexpr` function?** Since C++20, yes, as long as every
allocation is freed before constant evaluation ends. You can't keep a `constexpr std::vector`
global; copy the result into a `std::array`.

**Why is `static_assert` a UB detector?** Undefined behavior (overflow, out-of-bounds, use after
free) isn't allowed in a constant expression, so the compiler rejects it instead of miscompiling.

## Key points

- `constexpr` functions **may** run at compile time; `consteval` functions **must**.
- `std::vector`, `std::string` and `std::sort` work inside constant evaluation, but the memory
  must be freed before it ends. Return values or `std::array`s.
- `constinit` guarantees compile-time initialization without making the variable `const`, which
  removes the static initialization order problem for that variable.
- Undefined behavior inside constant evaluation is a compile error, so `static_assert` doubles as
  a UB check.

This ends the generic code group. Next comes [`<bit>`](/blog/cpp-topics/modern-cpp/bit), whose
functions are all `constexpr`, and then the **concurrency tools** group.

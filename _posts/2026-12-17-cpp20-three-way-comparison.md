---
layout: post
topic: modern-cpp
std: "C++20"
order: 4
title: "C++20 three-way comparison: one line for six operators, and why == stays separate"
nav_title: "Three-way comparison (<=>)"
date: 2026-12-17 19:00:00 +0900
blurb: "Defaulted operator<=>, how the compiler rewrites a < b and even 3 < id, strong vs weak vs partial ordering, and a 500 microsecond reason why a hand-written <=> doesn't give you ==."
permalink: /blog/cpp-topics/modern-cpp/three-way-comparison
---

The [concepts post](/blog/cpp-topics/modern-cpp/concepts) ended with `std::totally_ordered`: a
type that has all of `<`, `<=`, `>`, `>=`, `==` and `!=`. Before C++20, earning that meant
writing six operators by hand (twelve, if you also compare against another type), and keeping
them consistent. C++20's **three-way comparison** operator, `<=>` (the "spaceship"), does it in
one line.

The examples are in [cpp-std-examples](https://github.com/SungjaeJung1031/cpp-std-examples) under
`cpp20/three_way/`.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## One defaulted line

```cpp
struct Version {
  int major, minor, patch;
  auto operator<=>(const Version&) const = default;
};

static_assert(Version{1, 2, 3} < Version{1, 10, 0});
static_assert(Version{1, 2, 3} == Version{1, 2, 3});
static_assert(Version{2, 0, 0} >= Version{1, 99, 99});
static_assert(std::totally_ordered<Version>);
```

<img src="{{ '/assets/img/content/three-way/defaulted.svg' | relative_url }}" alt="Comparing Version 1.2.3 with 1.10.0 member by member: major 1 equals 1, so it moves on; minor 2 is less than 10, so the result is less and patch is never compared. One defaulted line gives <, <=, >, >= from <=> and == and != from an implicitly defaulted operator==" style="width:100%; max-width:760px;" />

A defaulted `<=>` compares the members **in declaration order** and returns at the first one
that differs, like comparing strings letter by letter. Note that `Version{1, 2, 3} < Version{1,
10, 0}` is true, which is exactly what you want for version numbers and exactly what a string
comparison of `"1.2.3"` and `"1.10.0"` gets wrong.

Declaring `<=>` as defaulted also declares a defaulted `operator==`, so you get all six operators.
The flip side: if you reorder the members, the ordering changes.

## What `a <=> b` returns

`a <=> b` returns an object that compares against `0`: less than zero if `a < b`, equal if they're
equal, greater than zero if `a > b`. The interesting part is its **type**, which says how strong
the ordering is:

<img src="{{ '/assets/img/content/three-way/categories.svg' | relative_url }}" alt="Three categories: strong_ordering where equal means interchangeable (int, std::string), weak_ordering where values can be equivalent but different (case-insensitive strings), and partial_ordering where some pairs are unordered (double with NaN). Each converts implicitly to the weaker one" style="width:100%; max-width:760px;" />

- `std::strong_ordering`: equal values are interchangeable. `int`, pointers, `std::string`.
- `std::weak_ordering`: values can be **equivalent** without being identical. A case-insensitive
  string: `"Apple"` and `"aPPLE"` sort the same but aren't the same string.
- `std::partial_ordering`: some pairs are **unordered**. `double`, because of `NaN`.

A defaulted `<=>` returns the weakest category among the members, so one `double` makes the whole
type partially ordered:

```cpp
struct Meters {
  double value;
  auto operator<=>(const Meters&) const = default;
};
static_assert(std::is_same_v<decltype(Meters{} <=> Meters{}), std::partial_ordering>);
CHECK((Meters{NAN} <=> Meters{1.0}) == std::partial_ordering::unordered);
CHECK(!(Meters{NAN} < Meters{1.0}) && !(Meters{NAN} >= Meters{1.0}));
```

And yet `std::totally_ordered<Meters>` is `true`. The concept checks that the operators exist, not
that they behave; that's trap 2 from the concepts post again.

## How the compiler uses `<=>`: rewritten expressions

You don't call `<=>` directly very often. Instead, when you write `a < b` and there's no
`operator<`, the compiler **rewrites** it as `(a <=> b) < 0`. It also tries the arguments in the
**reversed** order. That's what makes mixed-type comparisons cheap to write:

```cpp
struct Id {
  int v;
  auto operator<=>(int o) const { return v <=> o; }
  bool operator==(int o) const { return v == o; }
};

Id id{5};
CHECK(id < 7);    // (id <=> 7) < 0
CHECK(3 < id);    // 0 < (id <=> 3)   reversed: no operator<(int, Id) needed
CHECK(5 == id);   // id == 5          reversed
CHECK(4 != id);   // !(id == 4)       != comes from ==
```

<img src="{{ '/assets/img/content/three-way/rewriting.svg' | relative_url }}" alt="id < 7 becomes (id <=> 7) < 0; 3 < id becomes 0 < (id <=> 3); 5 == id becomes id == 5; 4 != id becomes !(id == 4)" style="width:100%; max-width:760px;" />

Two functions cover what used to take twelve.

## Writing `<=>` by hand

When member-by-member isn't the right comparison, write it yourself and pick the category:

```cpp
struct CaseInsensitive {
  std::string s;
  std::weak_ordering operator<=>(const CaseInsensitive& o) const {
    const auto n = std::min(s.size(), o.s.size());
    for (std::size_t i = 0; i < n; ++i) {
      const int a = std::tolower(static_cast<unsigned char>(s[i]));
      const int b = std::tolower(static_cast<unsigned char>(o.s[i]));
      if (a != b) return a <=> b;     // int <=> int is strong, converts to weak
    }
    return s.size() <=> o.s.size();
  }
  bool operator==(const CaseInsensitive& o) const { return (*this <=> o) == 0; }
};

CHECK(CaseInsensitive{"Apple"} == CaseInsensitive{"aPPLE"});
CHECK(CaseInsensitive{"apple"} < CaseInsensitive{"Banana"});
```

Notice the separate `operator==`. That's not optional.

## Trap 1: a hand-written `<=>` doesn't give you `==`

Only a **defaulted** `<=>` brings a defaulted `==` with it. Write `<=>` yourself and leave out
`==`, and `a == b` doesn't compile:

```text
error: no match for 'operator==' (operand types are 'CaseInsensitive' and 'CaseInsensitive')
```

That looks like an oversight, but it's deliberate, and the reason is performance. Equality can
often be decided much faster than ordering. For two vectors of different sizes, `==` returns
immediately, while `<=>` has to find the first differing element:

```cpp
const std::vector<int> a(1'000'000, 7), b(1'000'001, 7);
a == b;            // compares sizes: done
(a <=> b) == 0;    // scans 1,000,000 equal elements, then compares sizes
```

<img src="{{ '/assets/img/content/three-way/eq-cost.svg' | relative_url }}" alt="Bar chart: a == b takes about 0 microseconds because the sizes differ; (a <=> b) == 0 takes about 510 microseconds because it scans a million equal elements" style="width:100%; max-width:760px;" />

[Measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}) with GCC 13 `-O2`, averaged over 200 calls: under 0.1 µs vs about 510 µs. If the
compiler built `==` out of your `<=>`, every type containing a vector or string would silently pay
the second cost. So: **write `<=>` by hand, then write or default `==` too.**

## Trap 2: old `operator==` becomes ambiguous

The reversed candidates can break code that compiled for years. A **non-const** member
`operator==`:

```cpp
struct S {
  int v;
  bool operator==(const S& o) { return v == o.v; }   // forgot const
};
S a{1}, b{1};
a == b;
```

In C++20, `a == b` has two candidates: `a.operator==(b)` and the reversed `b.operator==(a)`.
Because `operator==` isn't `const`, neither is a better match, and GCC 13 warns:

```text
warning: C++20 says that these are ambiguous, even though the second is reversed
```

Clang 18 says the same under `-Wambiguous-reversed-operator`. The fix is the one you should have
had anyway: make it `const`, or define `==` as a non-member or `= default`.

## Quick review

**What does `operator<=>` return?** An ordering category: `strong_ordering` (equal means
interchangeable), `weak_ordering` (equivalent but distinguishable, e.g. case-insensitive strings)
or `partial_ordering` (some values unordered, like NaN). `= default` picks the weakest among the
members.

**If I write `<=>` by hand, do I get `==`?** No. Only a *defaulted* `<=>` also declares `==`. That
is deliberate: `==` can stop at the first difference (e.g. different sizes) while `<=>` must find
the order. Write both.

**How does `3 < id` work with only a member `<=>`?** C++20 rewrites `a < b` as
`(a <=> b) < 0` and also tries the reversed form `(b <=> a) > 0`, so one operator serves both
argument orders.

**Why can old comparison code become ambiguous in C++20?** A non-`const` member `operator==`
and its reversed candidate can be equally good matches. Make comparison operators `const` (or
hidden friends).

## Key points

- `auto operator<=>(const T&) const = default;` gives all six operators, comparing members in
  declaration order.
- The return type is the ordering's strength: strong, weak or partial (`double` makes it
  partial).
- The compiler rewrites `a < b` to use `<=>`, and tries reversed arguments, so mixed-type
  comparisons need one `<=>` and one `==`.
- A hand-written `<=>` does not create `==`, because `==` can be much cheaper. Write both.
- Mark comparison operators `const`, or C++20's reversed candidates make them ambiguous.

Next in this group: **`consteval`, `constinit` and constexpr containers**, the compile-time end of
generic code.

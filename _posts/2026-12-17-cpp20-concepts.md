---
layout: post
topic: modern-cpp
std: "C++20"
order: 3
title: "C++20 concepts: named requirements, better errors, and overloading by constraint"
nav_title: "Concepts"
date: 2026-12-17 18:45:00 +0900
blurb: "Four ways to constrain a template, how to write your own concept with a requires expression, why the error moves to your own line, and the subsumption rule that makes the more constrained overload win (and the case where it doesn't)."
permalink: /blog/cpp-topics/modern-cpp/concepts
---

This post opens the **generic code** group. The [previous post](/blog/cpp-topics/modern-cpp/views)
used things like `std::ranges::range<const decltype(big)>` in `static_assert`s. Those are
**concepts**: named, compile-time predicates on types. Concepts replace most uses of SFINAE and
`std::enable_if`, give much better error messages, and let you overload templates by what a type
can do.

The examples are in [cpp-std-examples](https://github.com/SungjaeJung1031/cpp-std-examples) under
`cpp20/concepts/`.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## Before concepts

To say "this template only accepts integers" in C++17, you wrote:

```cpp
template <class T, std::enable_if_t<std::is_integral_v<T>, int> = 0>
T twice(T x) { return 2 * x; }
```

It works, but the intent is buried in a default template argument, and calling it with a
`std::string` gives GCC's

```text
error: no type named 'type' in 'struct std::enable_if<false, int>'
```

which tells you **how** it failed, not **why**.

## Four ways to write a constraint

All four are the same function as far as the compiler is concerned. The repository checks that
each returns 42 for 21:

```cpp
template <class T>
  requires std::integral<T>
T twice_a(T x) { return 2 * x; }                    // requires clause

template <std::integral T>
T twice_b(T x) { return 2 * x; }                    // constrained template parameter

std::integral auto twice_c(std::integral auto x) { return 2 * x; }  // abbreviated template

template <class T>
T twice_d(T x) requires std::integral<T> { return 2 * x; }          // trailing requires
```

The constrained parameter (`twice_b`) is the most common. The abbreviated form is handy for short
functions, but note that each `auto` parameter becomes its **own** template parameter, so
`f(std::integral auto a, std::integral auto b)` accepts an `int` and a `long`.

With the constraint, the same bad call now says:

```text
error: no matching function for call to 'twice(std::string)'
note: the expression 'is_integral_v<_Tp> [with _Tp = std::string]' evaluated to 'false'
```

## The error moves to your line

The difference gets bigger with real library code. Sorting a `std::list` is a classic mistake,
because sort needs random access iterators:

```cpp
std::list<int> l{3, 1, 2};
std::sort(l.begin(), l.end());   // unconstrained (pre-C++20 algorithm)
std::ranges::sort(l);            // constrained (C++20 ranges algorithm)
```

<img src="{{ '/assets/img/content/concepts/error-site.svg' | relative_url }}" alt="std::sort accepts the call and fails deep inside stl_algo.h at line 1948 with no match for operator- on list iterators. std::ranges::sort rejects the call itself because random_access_range of list is not satisfied" style="width:100%; max-width:760px;" />

With GCC 13, `std::sort` fails at `stl_algo.h:1948` with "no match for `operator-`", three
template levels below your code. `std::ranges::sort` fails at **your** call and explains that
`random_access_range<std::list<int>&>` isn't satisfied, because a list iterator is only
bidirectional.

## Writing your own concept

A concept is a `bool` that the compiler evaluates at compile time. The usual way to define one is
a **requires expression**, which lists code that must compile for the type:

```cpp
template <class C>
concept SizedContainer = requires(const C& c) {
  typename C::value_type;                                // type requirement
  c.begin();                                             // simple requirement
  c.end();
  { c.size() } -> std::same_as<typename C::size_type>;  // compound requirement
  requires std::default_initializable<C>;                // nested requirement
};

static_assert(SizedContainer<std::vector<int>>);
static_assert(!SizedContainer<int[3]>);   // no value_type, no member size()
```

<img src="{{ '/assets/img/content/concepts/anatomy.svg' | relative_url }}" alt="The SizedContainer concept line by line: typename C::value_type is a type requirement, c.begin() and c.end() are simple requirements, the braced c.size() with an arrow is a compound requirement whose result must satisfy same_as, and requires default_initializable is a nested requirement" style="width:100%; max-width:760px;" />

Nothing in the braces runs. `const C& c` is a pretend parameter, and the compiler only checks
that each line would compile. A smaller example, used later in the series:

```cpp
template <class T>
concept Hashable = requires(const T& t) {
  { std::hash<T>{}(t) } -> std::convertible_to<std::size_t>;
};
struct NoHash {};                          // no std::hash for it
static_assert(Hashable<std::string>);
static_assert(!Hashable<NoHash>);
```

Before writing your own, check `<concepts>`, `<iterator>` and `<ranges>`. The standard already has
`integral`, `floating_point`, `same_as`, `convertible_to`, `derived_from`, `invocable`,
`regular`, `totally_ordered`, `input_iterator`, `random_access_range`, `view` and many more.

## Concepts are just compile-time bools

So they work anywhere a constant expression does, including `if constexpr`:

```cpp
template <class T>
std::string_view describe(const T&) {
  if constexpr (std::ranges::random_access_range<T>) return "random access";
  else if constexpr (std::ranges::bidirectional_range<T>) return "bidirectional";
  else return "other";
}
CHECK(describe(std::vector<int>{}) == "random access");
CHECK(describe(std::list<int>{}) == "bidirectional");
```

## Overloading by constraint

Two overloads can differ only in their constraints, and the **more constrained** one wins:

```cpp
template <std::integral T>        std::string_view kind(T) { return "integral"; }
template <std::signed_integral T> std::string_view kind(T) { return "signed integral"; }

CHECK(kind(1)  == "signed integral");   // both match; the signed one is more constrained
CHECK(kind(1u) == "integral");          // only the first matches
```

This works because the standard defines `signed_integral<T>` as `integral<T> &&
is_signed_v<T>`. The compiler sees that every type satisfying the second also satisfies the
first, so the second **subsumes** it. Before concepts, the same thing took tag dispatch or careful
`enable_if` conditions that excluded each other.

## Trap 1: subsumption only sees named concepts

Here's the version that looks equivalent but isn't:

```cpp
template <class T> requires std::is_integral_v<T>
void f(T);
template <class T> requires (std::is_integral_v<T> && std::is_signed_v<T>)
void f(T);

f(1);   // error: call of overloaded 'f(int)' is ambiguous   (GCC 13 and Clang 18)
```

<img src="{{ '/assets/img/content/concepts/subsumption.svg' | relative_url }}" alt="Left: signed_integral is built from the named concept integral, so the compiler sees it contains integral and picks it. Right: the expression is_integral_v is written twice, the compiler sees no relation between the two, and the call is ambiguous" style="width:100%; max-width:760px;" />

The compiler breaks constraints into **atoms** and compares them. Two atoms are the same only if
they're literally the same expression from the same place in the source, which is what a named
concept gives you. `std::is_integral_v<T>` written twice is two different atoms, so neither
overload is more constrained. The fix is to name the pieces as concepts, as the standard does.

## Trap 2: concepts check syntax, not meaning

```cpp
static_assert(std::totally_ordered<double>);
```

`double` has `<`, `<=`, `==` and friends, so it satisfies `totally_ordered`, even though `NaN`
compares false with everything and a sort with `NaN`s in it can misbehave. A concept can only check
that operations **exist** with the right types. The meaning ("this `<` is a strict weak order")
is a promise in the documentation, and the standard calls that the **semantic requirements** of
the concept. You're responsible for them.

## Quick review

**What problem do concepts solve?** Unconstrained templates fail deep inside the library with
pages of errors. A concept states the requirement up front, so the error is at your call site
with the name of the requirement that failed.

**Concepts vs SFINAE/`enable_if`?** Same goal (remove a template from overload resolution), but
concepts are readable, compose with `&&` and `||`, and give ordering between overloads, which
`enable_if` can't.

**What's subsumption?** If overload A's constraints imply overload B's, A is more specialized and
wins. The compiler only sees implication between *named* concepts, not between two identical
expressions written out separately.

**Does `std::sortable<T>` mean `T` sorts correctly?** No. Concepts check syntax (the expressions
compile and have the right types). That `<` is a strict weak order is a semantic requirement the
compiler can't check.

**What can go inside a `requires` expression?** Simple requirements (an expression compiles), type
requirements (`typename T::value_type`), compound requirements (`{ x.size() } -> std::convertible_to<size_t>`)
and nested requirements (`requires sizeof(T) <= 8`). Nothing in it is executed.

## Key points

- A concept is a named compile-time predicate on types. Prefer
  `template <std::integral T>` to `enable_if`.
- Constrained templates fail at the call site, with the name of the failed requirement.
- Write your own with a `requires` expression: simple, type, compound and nested requirements.
  Nothing inside it runs.
- Overloads can differ by constraints; the more constrained one wins, **if** the constraints are
  built from the same named concepts.
- Concepts check syntax. The semantic part is still your job.

Next in this group: **three-way comparison (`<=>`)**, which is how a type earns
`std::totally_ordered` with one line of code.

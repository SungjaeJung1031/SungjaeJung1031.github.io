---
layout: post
topic: modern-cpp
std: "C++20"
order: 12
title: "Small C++20 improvements you'll use every day"
nav_title: "Small C++20 improvements"
date: 2026-12-17 19:57:00 +0900
blurb: "Designated initializers, contains, starts_with, std::erase, cmp_less and ssize, midpoint, to_array, using enum, no_unique_address, parenthesized aggregate init, template lambdas, likely/unlikely and [=, this]: what each replaces and where it bites."
permalink: /blog/cpp-topics/modern-cpp/small-improvements
---

The first post of the **wrap-up** group. The big C++20 features got their own posts. This one
collects the small ones: none of them needs a diagram of its own, but together they change how
everyday code reads, and several of them come up in code reviews as "why didn't you use ...?".

The example is in [cpp-std-examples](https://github.com/SungjaeJung1031/cpp-std-examples) under
`cpp20/small_improvements/`. Every snippet below is a `CHECK` or `static_assert` there.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

<img src="{{ '/assets/img/content/small-improvements/before-after.svg' | relative_url }}" alt="Before and after C++20: erase-remove becomes std::erase, find not equal end becomes contains, rfind at 0 becomes starts_with, make_unique of an aggregate needs no temporary, std::array with a spelled size becomes to_array, (a+b)/2 becomes midpoint, a hand-typed pi becomes std::numbers::pi" style="width:100%; max-width:760px;" />

## Containers and strings

**`contains()`** on `map`, `set` and the unordered containers says what you mean:

{% raw %}
```cpp
std::map<std::string, int> ages{{"ann", 31}, {"bob", 42}};
ages.contains("ann");   // true
```
{% endraw %}

**`starts_with` / `ends_with`** on `std::string` and `std::string_view`, taking a string or a char:

```cpp
std::string path = "/usr/include/c++/13/bit";
path.starts_with("/usr/") && path.ends_with("/bit") && !path.ends_with('/');
```

**`std::erase` and `std::erase_if`** replace the erase-remove idiom, return how many elements were
removed, and work on every standard container, including maps:

```cpp
std::vector<int> v{1, 2, 3, 4, 5, 6, 2};
std::erase(v, 2);                                    // returns 2; v == {1, 3, 4, 5, 6}
std::erase_if(v, [](int x) { return x % 2 == 0; });  // v == {1, 3, 5}
std::erase_if(ages, [](const auto& kv) { return kv.second > 40; });
```

The classic interview bug, calling `v.erase(std::remove(...))` without the second `end()`
argument, which erases only one element, can't happen any more.

**`std::to_array`** deduces both the element type and the size:

```cpp
constexpr auto primes = std::to_array({2, 3, 5, 7, 11});
static_assert(primes.size() == 5);
```

## Integers: comparisons that mean what they say

<img src="{{ '/assets/img/content/small-improvements/signed-unsigned.svg' | relative_url }}" alt="minus_one less than one is false because -1 is converted to unsigned 4294967295 first. std::cmp_less(minus_one, one) compares the mathematical values and returns true. A size_t loop counting down to 0 never ends; std::ssize returns a signed size" style="width:100%; max-width:760px;" />

Comparing a signed and an unsigned integer converts the signed one to unsigned, so `-1 < 1u` is
false. **`std::cmp_less`**, `cmp_equal`, `cmp_greater` and friends compare the mathematical values,
and **`std::in_range<T>(x)`** tells you whether a value fits in `T` before you cast:

```cpp
const int minus_one = -1;
const unsigned one = 1;
std::cmp_less(minus_one, one);           // true
std::in_range<std::uint8_t>(300);        // false
```

**`std::ssize(c)`** returns the size as a signed type, so a loop that counts down to zero ends:

```cpp
for (auto i = std::ssize(v) - 1; i >= 0; --i) ...
```

**`std::midpoint(a, b)`** computes the middle without overflow (`(a + b) / 2` overflows when both are
near `INT_MAX`, the bug that sat in binary searches for years), and **`<numbers>`** has `pi`, `e`,
`sqrt2`, `ln2` and others as `constexpr` values, in `double` and as variable templates
(`std::numbers::pi_v<float>`).

## Initialization

**Designated initializers** name the fields. Fields you skip keep their default member initializers:

```cpp
struct ServerConfig {
  std::string host = "localhost";
  int port = 80;
  bool tls = false;
  int timeout_ms = 1000;
};

ServerConfig c{.host = "example.org", .port = 443, .tls = true};  // timeout_ms == 1000
```

Unlike C, the designators must follow declaration order, and you can't mix them with positional
values. `{.port = 443, .host = "x"}` is ill-formed: GCC 13 rejects it, and Clang 18 accepts it with
a `-Wreorder-init-list` warning, so treat that warning as an error.

**Parenthesized aggregate initialization** means an aggregate can be built with `( )` as well as
`{ }`. That sounds minor, but it's what makes `make_unique`, `emplace_back` and friends work with
plain structs, which have no constructor to forward to:

```cpp
struct Point { int x, y; };
auto p = std::make_unique<Point>(1, 2);  // C++17: error, no matching constructor
std::vector<Point> pts;
pts.emplace_back(3, 4);
```

**Range-for with an init statement** keeps a temporary scoped to the loop:

```cpp
for (auto snapshot = v; int x : snapshot) count += x;
```

This is also the safe fix for iterating a member of a temporary:
`for (auto t = make(); int x : t.items())` keeps `t` alive, where `for (int x : make().items())`
dangles (C++23 extends the temporary's lifetime, C++20 doesn't).

## Enums and attributes

**`using enum`** brings the enumerators of a scoped enum into scope, which mostly matters in a
`switch`:

```cpp
enum class Color { red, green, blue };

switch (c) {   // c is a Color
  using enum Color;
  case red:   return "red";
  case green: return "green";
  case blue:  return "blue";
}
```

<img src="{{ '/assets/img/content/small-improvements/no-unique-address.svg' | relative_url }}" alt="struct WithEmpty with an int and an Empty member is 8 bytes: 4 for the int, 1 for the tag and 3 of padding. With [[no_unique_address]] on the Empty member it is 4 bytes, and the tag may share an address with the int" style="width:100%; max-width:760px;" />

**`[[no_unique_address]]`** lets an empty member (a stateless allocator, comparator, or policy)
take no space. Before C++20 you got this only by inheriting from the empty type (the empty base
optimization), which is why so much library code inherits from its allocator.

```cpp
struct Empty {};
struct WithEmpty   { Empty e; int value; };
struct WithNoUnique { [[no_unique_address]] Empty e; int value; };

static_assert(sizeof(WithEmpty) > sizeof(int));     // 8 on x86-64
static_assert(sizeof(WithNoUnique) == sizeof(int)); // 4
```

MSVC accepts the attribute but ignores it. It honors `[[msvc::no_unique_address]]` instead.

**`[[likely]]` / `[[unlikely]]`** replace `__builtin_expect`. They are hints for code layout, never
for behavior, and a wrong hint makes the hot path slower. Use them where a profile shows a branch
is mispredicted, not by instinct.

## Lambdas

**Template parameter lists** give a generic lambda a name for its type:

```cpp
constexpr auto sum_all = []<class T>(const std::vector<T>& v) {
  return std::accumulate(v.begin(), v.end(), T{});
};
```

With C++14's `auto` parameter you couldn't say "a vector of anything" or get `T` without
`std::decay_t<decltype(v)>::value_type`.

<img src="{{ '/assets/img/content/small-improvements/this-capture.svg' | relative_url }}" alt="[=, this] captures the this pointer, sees later changes and dangles if the object dies; [*this] copies the object, is a snapshot and is safe to run after the object is gone. After add(5), k.n is 5 but snap() is 0" style="width:100%; max-width:760px;" />

**`this` capture**: `[=]` capturing `this` implicitly is deprecated, because `[=]` looks like
"copy everything" but captures `this` by **pointer**. Both GCC and Clang warn. Write what you mean:

```cpp
struct Counter {
  int n = 0;
  auto adder()          { return [=, this](int k) { n += k; }; }  // refers to the object
  auto snapshot() const { return [*this] { return n; }; }         // copies it (C++17)
};

Counter k;
auto add = k.adder();
auto snap = k.snapshot();
add(5);   // k.n == 5, snap() == 0
```

A lambda that outlives its object, for example one handed to a thread pool or a callback list,
should capture `[*this]` or a `shared_ptr`, never a raw `this`.

## Quick review

**What's wrong with `v.erase(std::remove(v.begin(), v.end(), x))`?** It erases only one element:
the one-argument `erase` removes a single position. You need `erase(remove(...), v.end())`.
C++20's `std::erase(v, x)` does it in one call.

**Why does `-1 < v.size()` give `false`?** `-1` is converted to `size_t`, a huge value. Use
`std::cmp_less(-1, v.size())` or `std::ssize(v)` when signed and unsigned meet.

**Why is `[=]` in a member function a problem?** It captured `this` implicitly (deprecated in
C++20), so the lambda dangles if it outlives the object. Write `[=, this]` to make it visible, or
`[*this]` to copy the object.

**What does `[[no_unique_address]]` do?** Lets an empty member (stateless allocator, comparator)
take no space, replacing the empty base optimization trick. MSVC needs
`[[msvc::no_unique_address]]`.

**Designated initializers: what are the rules?** `Point{.x = 1, .y = 2}` works on aggregates,
fields must appear in declaration order, and you can't mix designated and positional ones.

## Key points

- Prefer `contains`, `starts_with`, `std::erase` and `to_array`: shorter, and they remove whole
  classes of bugs.
- Use `cmp_less` / `in_range` / `ssize` wherever signed and unsigned values meet.
- Designated initializers must be in declaration order.
- `[[no_unique_address]]` replaces the empty base trick (with the MSVC caveat).
- Write `[=, this]` or `[*this]`, never a bare `[=]` in a member function.

The last post of the series is **modules**, the C++20 feature with the biggest effect on how
projects are built.

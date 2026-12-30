---
layout: post
topic: modern-cpp
std: "C++20"
order: 10
title: "C++20 std::source_location: the caller's file and line, without macros"
nav_title: "std::source_location"
date: 2026-12-17 19:52:00 +0900
blurb: "Why a default argument captures the caller, why current() in the body doesn't, and how to combine source_location with a variadic, compile-time-checked std::format logger."
permalink: /blog/cpp-topics/modern-cpp/source-location
---

The last post in the **text, time and diagnostics** group, and a short one. Every logging and
assertion library wants to print **where** it was called from. Before C++20 that meant a macro,
because only a macro expands at the call site:

```cpp
#define LOG(msg) log_impl(__FILE__, __LINE__, __func__, msg)
```

`std::source_location` gets the same information through an ordinary function, and combined with
[`std::format`](/blog/cpp-topics/modern-cpp/format) it gives a logger with compile-time-checked
format strings and no macros at all.

The example is in [cpp-std-examples](https://github.com/SungjaeJung1031/cpp-std-examples) under
`cpp20/source_location/`.

## The trick: a default argument

```cpp
void log(std::string_view msg,
         std::source_location loc = std::source_location::current());

log("starting");   // loc.line() is THIS line, loc.function_name() is the caller
```

<img src="{{ '/assets/img/content/source-location/call-site.svg' | relative_url }}" alt="main.cpp line 42 calls log. The default argument source_location::current() in log's declaration is evaluated at the call site, so loc.line() is 42. A current() call inside log's body at line 13 reports 13 instead" style="width:100%; max-width:760px;" />

A default argument is evaluated **where the call is written**, not where the function is defined.
So `current()` in the default argument describes the caller. Called inside the body, it describes
the function itself, which is rarely what you want:

```cpp
unsigned caller_line(std::source_location loc = std::source_location::current()) {
  return loc.line();                                 // the caller's line
}
unsigned own_line() {
  return std::source_location::current().line();     // always this line
}
```

A `std::source_location` has four accessors: `file_name()`, `line()`, `column()` and
`function_name()`. In libstdc++ it's a single pointer to compiler-generated static data, so
passing it by value is free:

```cpp
static_assert(sizeof(std::source_location) == sizeof(void*));
```

## Combining it with `std::format`

The natural next step is a logger that takes a format string and arguments:

```cpp
template <class... Args>
void log(std::format_string<Args...> fmt, Args&&... args,
         std::source_location loc = std::source_location::current());   // doesn't work
```

That's not allowed: a function parameter pack must be last, so nothing can follow `args...`. The
well-known fix is to attach the location to the **format string** instead:

```cpp
// "/home/me/app/main.cpp" -> "main.cpp"
constexpr std::string_view basename(std::string_view path) {
  return path.substr(path.find_last_of("/\\") + 1);
}

template <class... Args>
struct FormatWithLocation {
  std::format_string<Args...> fmt;
  std::source_location loc;

  template <class S>
  consteval FormatWithLocation(const S& s,
                               std::source_location l = std::source_location::current())
      : fmt(s), loc(l) {}
};

template <class... Args>
std::string log_line(FormatWithLocation<std::type_identity_t<Args>...> f, Args&&... args) {
  return std::format("{}:{}: ", basename(f.loc.file_name()), f.loc.line()) +
         std::format(f.fmt, std::forward<Args>(args)...);
}

log_line("x={} y={}", 1, 2.5);   // "source_location.cpp:51: x=1 y=2.5"
```

<img src="{{ '/assets/img/content/source-location/pack.svg' | relative_url }}" alt="log with a string literal and two arguments: the literal converts to FormatWithLocation of int and double, whose consteval constructor stores a format_string checked at compile time and a source_location captured by its default argument at the call site" style="width:100%; max-width:760px;" />

Three pieces make it work:

1. The string literal converts implicitly to `FormatWithLocation`, and that constructor's default
   argument is evaluated at the call site: the same trick as before, one level down.
2. Storing a `std::format_string<Args...>` keeps the compile-time check:
   `log_line("x={:d}", "text")` is still a compile error.
3. `std::type_identity_t<Args>...` stops the compiler from trying to deduce `Args` from the first
   parameter. They're deduced from the actual arguments only, and the first parameter is then
   converted to match.

`Args&&... args` with [`std::forward`](/blog/cpp-topics/cpp-techniques/value-categories#forwarding-references) passes each
argument on the way the caller gave it, without extra copies.

This is the shape real logging libraries use when they support `source_location`.

## Pitfalls

1. `current()` in a function body reports that function, not its caller.
2. A default argument can't follow a parameter pack; carry the location in another parameter, as
   above.
3. `function_name()` is implementation-specific. For a lambda, GCC 13 prints
   `main()::<lambda()>` and Clang 18 prints `auto main()::(anonymous class)::operator()() const`.
   `column()` also differs (21 vs 22 for the same call). Don't parse them.
4. `file_name()` is whatever path the compiler was given, often absolute. Trim it before logging.

## Quick review

**How does `std::source_location::current()` capture the caller?** As a default argument, it's
evaluated at the call site, so it records the caller's file, line and function. Called inside the
body, it records the logging function itself.

**Why is it better than `__FILE__`/`__LINE__` macros?** It's an ordinary value: type-checked,
passable, storable, and usable without macros. It also gives the function name portably.

**How do you combine it with variadic arguments?** A default argument can't follow a parameter
pack. Wrap the format string and the `source_location` in a small struct with a `consteval`
constructor taking the format string; its default `source_location` argument captures the call
site.

**How should you pass it?** By value. It's small (one pointer in libstdc++) and trivially
copyable.

## Key points

- `std::source_location::current()` as a default argument captures the caller's file, line and
  function, with no macro.
- It's one pointer in size; pass it by value.
- To combine it with variadic arguments, put it next to the format string in a small struct with
  a `consteval` constructor.

That finishes the text, time and diagnostics group. Next is the **coroutines** group, which comes
back to lazy sequences from the [`std::views` post](/blog/cpp-topics/modern-cpp/views), built by
hand this time.

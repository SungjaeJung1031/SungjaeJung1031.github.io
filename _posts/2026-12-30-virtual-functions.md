---
layout: post
topic: performance
order: 4
title: "The cost of virtual functions"
nav_title: "Virtual functions"
date: 2026-12-30 22:00:00 +0900
blurb: "How a vtable works, a virtual call that costs about 1 ns, the lost inlining that costs up to 15x, a shuffled type order that costs 6x, and when final, CRTP or std::variant gets it back."
permalink: /blog/cpp-topics/performance/virtual-functions
---

The fourth post of the **performance fundamentals** series. "Virtual functions are slow" is
something most C++ programmers have heard and few have measured. The useful questions are: *what
does a virtual call do that a normal call doesn't, how much does that cost, and when does it matter?*
The indirect call that everyone talks about turns out to be
the smallest part of the answer.

The examples are in [cpp-under-the-hood](https://github.com/SungjaeJung1031/cpp-under-the-hood)
under `performance/virtual_functions/`. Numbers are from GCC 13 and Clang 18 at -O2 on a 2-vCPU
Xeon VM at 2.1 GHz.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## What a vtable is

```cpp
struct Op {
  virtual ~Op() = default;
  virtual int apply(int x) const = 0;
};
struct Add : Op {
  int k;
  explicit Add(int k) : k(k) {}
  int apply(int x) const override { return x + k; }
};
struct Mul : Op { /* the same, with x * k */ };
```

For every class with virtual functions, the compiler writes one table of function addresses, the
**vtable**. Every object of that class starts with a hidden pointer to it, the **vptr**.

<img src="{{ '/assets/img/content/virtual-functions/vtable.svg' | relative_url }}" alt="Objects a and b of class Add both hold a vptr to the single vtable for Add, whose apply entry points to the code return x + k. Object m of class Mul points to the vtable for Mul, whose apply entry points to return x * k" style="width:100%; max-width:760px;" />

The first thing to notice is the size. `PlainAdd` is the same class without the virtual function:

```cpp
struct PlainAdd {
  int k;
  int apply(int x) const { return x + k; }
};

static_assert(sizeof(PlainAdd) == 4);   // just the int
static_assert(sizeof(Add) == 16);       // 8-byte vptr + int + padding
```

<img src="{{ '/assets/img/content/virtual-functions/layout.svg' | relative_url }}" alt="PlainAdd is 4 bytes, just the int k. Add is 16 bytes: an 8-byte vptr at offset 0, the 4-byte int at offset 8 and 4 bytes of padding at offset 12. With 12-byte objects, the second vptr in an array would start at address 12, which isn't a multiple of 8. With 16-byte objects it starts at 16" style="width:100%; max-width:760px;" />

- **`PlainAdd` is 4 bytes: just the `int`.** Ordinary member functions take no space in the object.
  The code of `apply` exists once in the program, not once per object.
- **`Add` is 16 bytes**: an 8-byte vptr, the 4-byte `int`, and 4 bytes of **padding** that hold nothing.

The padding is there because of **alignment**. On x86-64 the compiler places an 8-byte pointer at an
address that is a multiple of 8. If `Add` were 12 bytes, the second object in an array would start at
byte 12, and so would its vptr. Rounding the size up to 16 keeps every vptr in the array aligned.

The other half of the picture is that the vtable is shared:

```cpp
const Add a(1), b(2);
const Mul m(3);
CHECK(vptr(a) == vptr(b));   // one vtable per class, shared by its objects
CHECK(vptr(a) != vptr(m));
```

(`vptr()` reads the first word of the object. The standard doesn't say how virtual functions are
implemented; this is the ABI that GCC and Clang use on Linux.)

So there's a cost in **size**: 8 bytes for the vptr, plus any padding it causes, however many virtual
functions the class has. For a large object that's nothing. For this one it's 4x: a million of them
take 16 MB instead of 4 MB, and a 64-byte
[cache line]({{ '/blog/cpp-topics/performance/cache-locality' | relative_url }}) holds 4 objects
instead of 16.

## What a virtual call does

<img src="{{ '/assets/img/content/virtual-functions/call.svg' | relative_url }}" alt="Calling op.apply(x) through an Op reference takes three steps: load the vptr from the object, load the function's entry from the vtable, and jump to that address, which is known only at that moment. The CPU can predict the target, but the compiler usually can't tell which body will run, so it can't inline it" style="width:100%; max-width:760px;" />

Here is a function that calls `apply` on every element of an array and adds up the results. The
benchmark below times this loop:

```cpp
int sum(const Op& op, const std::vector<int>& v) {
  int total = 0;
  for (int x : v) total += op.apply(x);   // one virtual call per element
  return total;
}
```

GCC compiles the loop body, `total += op.apply(x)`, to this:

```text
mov    0x0(%rbp),%rax      # 1. load the vptr from the object
mov    (%rbx),%esi         #    argument: x, the current element
mov    %rbp,%rdi           #    argument: this, the address of op
add    $0x4,%rbx           #    move on to the next element
call   *0x10(%rax)         # 2 + 3. load the entry from the vtable, and call it
add    %eax,%r12d          #    total += the result
```

Two extra loads, which almost always hit the L1 cache, and an indirect call. Modern CPUs predict
where an indirect call goes, so when it keeps going to the same place the wait is mostly hidden.

## Cost 1: the call itself is small, the lost inlining isn't

The benchmark (`bench_virtual.cpp`) runs that loop with five kinds of `op`. Each one computes the same
`x + k`; only the way `apply` is called changes:

1. **Plain class**: `PlainAdd`, no virtual function, so the compiler can inline `apply`.
2. **Direct call**: the same class with `[[gnu::noinline]]` on `apply`. This is an ordinary function call.
3. **Virtual, through `Op&`**: an `Add` object, but the loop only knows it's some `Op`.
4. **Virtual, through `Add&`**: the same object, and the loop knows it's an `Add` or something derived
   from it.
5. **`final` class**: like `Add`, but nothing can derive from it.

One measurement is 500 passes over an array of 4,096 `int`s, which fits in the L1 cache, so memory
speed doesn't matter. The time is divided by the 2,048,000 calls. The program keeps the fastest of 30
measurements, and the table shows the median of three runs of the program.
[Measuring performance]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}) explains why.

<img src="{{ '/assets/img/content/virtual-functions/one-object.svg' | relative_url }}" alt="Nanoseconds per element with GCC and Clang. Inlined plain class: 0.30 and 0.09. Direct call that is not inlined: 0.46 and 0.62. Virtual through Op reference: 1.24 and 1.33. Virtual through Add reference: 0.43 and 1.23. Final class: 0.31 and 0.09" style="width:100%; max-width:760px;" />

| how `apply` is called | GCC 13 | Clang 18 |
|---|---|---|
| plain class, inlined | 0.30 ns | 0.09 ns |
| direct call, inlining turned off | 0.46 ns | 0.62 ns |
| virtual, through `Op&` | 1.24 ns | 1.33 ns |
| virtual, through `Add&` | 0.43 ns | 1.23 ns |
| `final` class, through `FinalAdd&` | 0.31 ns | 0.09 ns |

- **A virtual call costs about 0.7 to 0.8 ns more than a direct call** (row 3 minus row 2). If the function does 50 ns
  of work, you won't be able to measure it.
- **Not inlining costs more** (row 3 divided by row 1). Compared with the inlined version, the virtual one is 4x slower with
  GCC and 15x slower with Clang. Once Clang can see that the body is `x + k`, it turns the loop
  into SIMD instructions that add eight elements per iteration. It can't do that through an
  unknown function.

So the cost depends on the size of the function. For a one-line `apply` called in a hot loop, the
virtual call *is* the run time. For `render()` or `parse_file()` it's noise.

## Cost 2: mispredicted targets

In the first benchmark, every call went to the same function. Real polymorphic code has a container
of different types. The second benchmark visits 65,536 heap-allocated objects of four classes,
in the order they were created. The only thing that changes is the order of the types:

```cpp
std::vector<std::unique_ptr<Op>> ops;           // Add, Mul, Xor, Sub: 16,384 of each
for (const auto& op : ops) total += op->apply(i++);
```

<img src="{{ '/assets/img/content/virtual-functions/mixed.svg' | relative_url }}" alt="Nanoseconds per object with GCC and Clang. Virtual grouped by type: 1.43 and 1.57. Virtual shuffled: 8.48 and 8.69. std::variant grouped: 0.53 and 0.57. std::variant shuffled: 5.77 and 7.24. One vector per type: 0.14 and 0.13" style="width:100%; max-width:760px;" />

*Time per object. Compare "grouped" with "shuffled": the calls are the same, only their order changes. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

| 65,536 objects, 4 types | GCC 13 | Clang 18 |
|---|---|---|
| virtual, grouped by type | 1.43 ns | 1.57 ns |
| virtual, shuffled | **8.48 ns** | **8.69 ns** |
| `std::variant`, grouped | 0.53 ns | 0.57 ns |
| `std::variant`, shuffled | 5.77 ns | 7.24 ns |
| one `vector` per type | **0.14 ns** | **0.13 ns** |

**The same calls in a random order are 6x slower.** With four types in random order, the CPU's guess
is wrong most of the time, and each wrong guess throws away the work it had started.

Two more things to read from this table:

- **`std::variant` isn't immune.** `std::visit` also has to branch on the type, so shuffling hurts it
  almost as much. It's faster overall because the objects sit inside the vector, with no pointer
  to follow and no vptr, and because the compiler can see all four bodies.
- **The best fix is to not mix types.** Keeping one `vector` per type removes the dispatch completely:
  each loop is inlined, and it's 60x faster than the shuffled virtual version. It's the same
  data-oriented idea as struct of arrays in the
  [cache locality post]({{ '/blog/cpp-topics/performance/cache-locality' | relative_url }}).

## Getting the call back: devirtualization

If the compiler can prove which function runs, it calls it directly, and can inline it. That's
**devirtualization**, and `final` is how you help:

```cpp
struct FinalAdd final : Op {              // nothing can derive from it
  int k;
  int apply(int x) const override { return x + k; }
};

int f(const Op& op, int x)       { return op.apply(x); }
int g(const FinalAdd& op, int x) { return op.apply(x); }
```

```text
f(Op const&, int):                 # Clang 18
        movq    (%rdi), %rax
        movq    (%rax), %rax
        jmpq    *%rax              # an indirect jump

g(FinalAdd const&, int):
        movl    %esi, %eax
        addl    8(%rdi), %eax      # just the addition
        retq
```

`final` works only when the **static type** is the final class. Through an `Op&`, the compiler
still doesn't know what it has, so marking the derived class `final` changes nothing there.

The `Add&` row in the first table shows the other kind. `Add` isn't `final`, so a class derived from
it could override `apply`, and Clang makes the full virtual call. GCC takes a guess:

```text
mov    0x10(%rax),%rax     # the entry from the vtable
cmp    %r14,%rax           # is it Add::apply?
je     ...                 # yes: run the inlined body
call   *%rax               # no: the normal virtual call
```

This is **speculative devirtualization**. It's why GCC's `Add&` row is 3x faster than Clang's in that
table. It keeps a compare per call, though, so the loop still can't be vectorized.

## Choosing the function at compile time: CRTP

When every type is known at compile time, you don't need a vtable at all. In the **curiously
recurring template pattern**, a class passes itself to its base as a template argument, so the base
can call the derived function directly:

```cpp
template <class Derived>
struct OpBase {
  int apply_twice(int x) const {
    const auto& self = static_cast<const Derived&>(*this);
    return self.apply(self.apply(x));      // a direct call, can be inlined
  }
};
struct CrtpAdd : OpBase<CrtpAdd> {
  int k;
  explicit CrtpAdd(int k) : k(k) {}
  int apply(int x) const { return x + k; }
};
static_assert(sizeof(CrtpAdd) == 4);       // no vptr
```

The catch is that `OpBase<CrtpAdd>` and `OpBase<CrtpMul>` are unrelated types. You can't put them in
one container or choose between them at run time. In C++20, if all you need is "any type with an
`apply`", a [concept](/blog/cpp-topics/modern-cpp/concepts) is simpler than CRTP:

```cpp
template <class T>
concept Applies = requires(const T& t, int x) {
  { t.apply(x) } -> std::same_as<int>;
};
constexpr int apply_twice(const Applies auto& op, int x) {
  return op.apply(op.apply(x));
}
```

| you need | use |
|---|---|
| new types added later, or by other code (plugins, interfaces) | `virtual` |
| a fixed set of types, mixed in one container | `std::variant` + `std::visit` |
| the type is known where the call is written | a template with a concept, or CRTP |
| a class that nobody should derive from | add `final` |
| millions of small objects in a hot loop | one `vector` per type |

## Pitfalls

**1. A base class without a virtual destructor.** Deleting a derived object through a `Base*` is
undefined behavior if `~Base()` isn't virtual. In practice the derived members are never destroyed.
`traps/non_virtual_destructor.cpp` does it: AddressSanitizer reports `new-delete-type-mismatch` with
GCC, and a leak of the 4,000-byte vector buffer with Clang. Both compilers warn under `-Wall`.

**2. Virtual calls in a constructor.** While `Base`'s constructor runs, the object is still a `Base`,
so the call doesn't reach the derived class:

```cpp
struct Base {
  std::string seen;
  Base() { seen = name(); }                         // always Base::name
  virtual std::string name() const { return "Base"; }
  virtual ~Base() = default;
};
const Derived d;            // overrides name() to return "Derived"
CHECK(d.seen == "Base");
CHECK(d.name() == "Derived");
```

**3. Slicing.** Passing a derived object **by value** to a function that takes a `Base` copies only the
base part. The copy is a real `Base`, with `Base`'s vptr, so its virtual calls go to `Base`. Pass
polymorphic objects by reference or pointer.

**4. Default arguments aren't virtual.** The body is chosen at run time, but the default argument
comes from the static type:

```cpp
struct Logger {
  virtual ~Logger() = default;
  virtual int level(int l = 1) const { return l; }
};
struct Verbose : Logger {
  int level(int l = 2) const override { return 10 * l; }
};

const Verbose v;
const Logger& l = v;
CHECK(v.level() == 20);
CHECK(l.level() == 10);     // Verbose's body with Logger's default
```

**5. Forgetting `override`.** Leave out a `const` and you've declared a new function that hides the
virtual one instead of overriding it. With `override`, that's a compile error.

## Quick review

**How does a virtual call work?** Each object holds a pointer to its class's vtable. The call loads
that pointer, loads the function's address from the table, and jumps to it.

**How much memory does it cost?** One pointer per object (8 bytes on x86-64) plus one table per
class. The number of virtual functions changes only the table. With multiple inheritance, there's
one vptr per polymorphic base.

**Why are virtual functions slower?** Mostly because the compiler can't inline them, which also stops
vectorization. The indirect call itself was under 1 ns here. If the target keeps changing
unpredictably, branch mispredictions add several more.

**What does `final` do for performance?** It tells the compiler nothing can override the function,
so a call through that type can be direct and inlined. It doesn't help calls through a base
reference.

**When would you use CRTP instead?** When the concrete type is known at compile time and the call is
hot. You lose run-time polymorphism: objects of different types have no common base.

**Is `std::variant` faster than virtual functions?** Often, because the values are stored inline and
the compiler sees every alternative. But it still branches on the type, so a random mix of types
hurts it too. It also fixes the set of types at compile time.

**Why does a base class need a virtual destructor?** So `delete` through a base pointer runs the
derived destructor. Without it, the behavior is undefined.

**Should you avoid virtual functions in performance-critical code?** Only in the innermost loops over
small functions. A good compromise is to move the virtual call outward: one virtual call that
processes a whole array, instead of one per element.

## Key points

- One vptr per object, one vtable per class. A 4-byte object grew to 16.
- The indirect call costs under 1 ns. Losing inlining cost 4x (GCC) to 15x (Clang) for a one-line
  function.
- Order matters: the same virtual calls were 6x slower with the types shuffled.
- `final` lets the compiler inline, but only when the static type is the final class.
- Known types: templates or CRTP. A closed set: `std::variant`. Hot loops: one `vector` per type.
- Give polymorphic base classes a virtual destructor, and always write `override`.

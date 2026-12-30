---
layout: post
topic: memory-allocation
order: 1
title: "Stack and heap: what allocation really costs"
nav_title: "Stack and heap"
date: 2026-12-17 22:15:00 +0900
blurb: "How a process's memory is laid out, why a stack frame costs one instruction, what malloc does behind a pointer, and measured costs from 8 ns to 3 µs."
permalink: /blog/cpp-topics/memory/stack-and-heap
---

The first post of the **memory management** series. "Stack is fast, heap is slow" is the usual
answer in an interview. The follow-up questions are where it gets interesting: *why* is the stack
fast, what exactly does `malloc` do, and how slow is slow? This post answers them with addresses
and timings from a real process.

The examples are in [cpp-under-the-hood](https://github.com/SungjaeJung1031/cpp-under-the-hood)
under `memory/stack_heap/`. Numbers are from Linux x86-64 with glibc 2.39, GCC 13 and Clang 18.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## Where things live

<img src="{{ '/assets/img/content/stack-heap/memory-layout.svg' | relative_url }}" alt="Linux process address space from high to low addresses: the stack near 0x7fff... growing down, an unmapped gap, the mmap region near 0x7f39... for large malloc blocks and shared libraries, another gap, the heap near 0x55f6... growing up, then .bss, .data and .text near 0x55f6..." style="width:100%; max-width:760px;" />

Printing a few addresses from one process shows the regions:

| what | example | address |
|---|---|---|
| code | `&main` | `0x55f6681d822b` |
| initialized global | `int g = 1;` | `0x55f6681db010` |
| zero-initialized global | `int g;` | `0x55f6681db018` |
| small heap block | `malloc(16)` | `0x55f6873772a0` |
| large heap block | `malloc(1 << 20)` | `0x7f39c0cff010` |
| local variable | `int local;` | `0x7fff40ec7c44` |

- **`.text`, `.rodata`, `.data`, `.bss`** are fixed when the program loads. Globals and `static`
  objects live here for the whole run.
- The **heap** starts just above them and grows up as `malloc` asks the kernel for more (`brk`).
- **Large blocks** don't come from the heap at all. They get their own `mmap` mapping, which is why
  the 1 MiB block's address looks nothing like the 16-byte one.
- The **stack** sits near the top and grows down. Each thread has its own; the main thread's is
  8 MiB by default on Linux (`ulimit -s`).

## The stack: one register

<img src="{{ '/assets/img/content/stack-heap/stack-frames.svg' | relative_url }}" alt="Three stacked frames for main, f and g, each holding a return address, a saved rbp and its locals; f holds double d and g holds int buf[4]. rsp points at the bottom of g's frame, at the lowest address" style="width:100%; max-width:760px;" />

A function call pushes the return address, and the callee reserves room for all of its locals at
once by subtracting from the stack pointer (`sub rsp, N`). Returning adds it back. That's the
whole allocator:

- **No search.** The compiler knows each frame's size when it compiles the function.
- **No lock.** Every thread has its own stack.
- **No bookkeeping.** Nothing records which bytes are in use; the stack pointer *is* the record.
- **Hot in cache.** The top of the stack was touched a moment ago by the previous call.

The example measures frame sizes directly with `__builtin_frame_address(0)`. Every frame of the
same function is the same size, and a deeper call chain is always at lower addresses:

```cpp
[[gnu::noinline]] std::ptrdiff_t depth_in_bytes(int depth, std::uintptr_t main_frame) {
  const auto here = reinterpret_cast<std::uintptr_t>(__builtin_frame_address(0));
  if (depth == 0) return static_cast<std::ptrdiff_t>(main_frame - here);
  volatile std::ptrdiff_t r = depth_in_bytes(depth - 1, main_frame);  // volatile: no tail call
  return r;
}

// in main, with main_frame = main's own frame address
const auto two    = depth_in_bytes(1, main_frame);    // 2 frames below main
const auto eleven = depth_in_bytes(10, main_frame);   // 11 frames below main
CHECK(eleven > two);                // deeper call chain -> lower addresses
CHECK((eleven - two) % 9 == 0);     // 9 more frames, all the same size
```

(The `volatile` matters. At `-O2` both compilers turn the recursion into a loop, a tail call, and
then every "frame" has the same address.)

The price of the stack is its **lifetime** and its **size**. A local dies when its scope ends, in
reverse order of construction, whether you wanted it to or not. And the stack is small:
`traps/stack_overflow.cpp` recurses with a 1 KiB buffer per frame and dies after about 8,000
calls (7,700 to 7,800 in practice), which AddressSanitizer reports as `stack-overflow`. Large arrays, deep recursion and
threads with small stacks (often 2 MiB or less) are the usual causes.

## The heap: a search, a lock (maybe), and bookkeeping

`malloc(n)` has to find `n` free bytes that nobody else is using, remember that they're in use,
and give them back when you call `free`. glibc's allocator (ptmalloc) does that with **chunks**:

<img src="{{ '/assets/img/content/stack-heap/malloc-chunk.svg' | relative_url }}" alt="malloc(1) returns a pointer to 24 usable bytes inside a 32-byte chunk that starts with an 8-byte size and flags header. Small blocks up to 1,032 bytes come from the per-thread tcache, larger ones from arena bins and the top chunk, and blocks of 128 KiB and more get their own mmap" style="width:100%; max-width:760px;" />

The example checks the rounding with `malloc_usable_size`:

```cpp
malloc_usable_size(malloc(1))    == 24   // 8-byte header + 24 usable = one 32-byte chunk
malloc_usable_size(malloc(24))   == 24
malloc_usable_size(malloc(25))   == 40   // next chunk size: 48
malloc(1 << 20) % 4096           == 16   // its own mmap: page-aligned plus a 16-byte header
```

So every allocation pays for a header, and small ones are rounded up. A `new int` uses 32 bytes of
memory for 4 bytes of data.

Where the block comes from depends on its size:

1. **tcache** (up to 1,032 bytes): a small per-thread free list for each size class. `malloc` pops
   from it and `free` pushes onto it, with no lock. This is the fast path.
2. **Arena bins and the top chunk**: bigger blocks, or when the tcache is empty. Free chunks are
   split and merged, and the arena may need a lock if threads share it.
3. **`mmap`** (128 KiB and up by default): a fresh mapping from the kernel. Every page faults on
   first touch, and `free` gives the whole thing back with `munmap`.

## What it costs, measured

<img src="{{ '/assets/img/content/stack-heap/alloc-cost.svg' | relative_url }}" alt="Log-scale bar chart: a stack frame is essentially free, malloc plus free of 32 bytes takes 7.9 ns, 4 KiB takes 14 ns, 1 MiB reused from the heap takes 15 ns, and 1 MiB with a fresh mmap takes about 3,200 ns" style="width:100%; max-width:760px;" />

`bench_stack_heap.cpp` times a `malloc`/`free` pair. The pointer is stored in a `volatile` global
first; otherwise both compilers delete the pair entirely, which they're allowed to do.

*Time for one `malloc` plus its `free`. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

- **32 bytes: ~8 ns.** The tcache fast path. Cheap, but it's paid on every `new`, and the stack
  version of the same buffer costs nothing extra.
- **4 KiB: ~14 ns.** Too big for tcache, so it goes to the arena bins.
- **1 MiB: ~15 ns or ~3,200 ns.** The first 1 MiB block is mmapped. When it's freed, glibc *raises
  the mmap threshold* to that size, so later 1 MiB blocks reuse heap memory and cost 15 ns. Pin the
  threshold with `MALLOC_MMAP_THRESHOLD_=131072` and every block is a real `mmap`, page fault and
  `munmap`: about 200 times slower.

The same bench gives a function a 32-`int` scratch buffer three ways. Only the allocation differs:

*Time per call of the function, including its work on the buffer. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

| scratch buffer | GCC 13 | Clang 18 |
|---|---|---|
| `std::array<int, 32>` on the stack | 8.3 ns | 10.5 ns |
| `std::make_unique_for_overwrite<int[]>(32)` | 18.4 ns | 17.0 ns |
| `std::vector<int>(32)` (also zero-fills) | 25.0 ns | 17.6 ns |

A temporary heap buffer in a hot function can double its cost. In a loop that runs millions of
times, hoist the buffer out of the loop, reuse it (`clear()` keeps the capacity), or keep it on the
stack when the size is small and bounded.

## Quick review

**Why is the stack faster?** Allocation is one subtraction known at compile time, with no search,
no lock and no metadata, in memory that's already in cache. The heap must find a free block of the
right size, record it, and possibly take a lock or call the kernel.

**Why not put everything on the stack?** It's small (8 MiB main thread, often less for others),
the size of each frame is fixed at compile time, and objects die at the end of their scope. Anything
large, variable-sized, or that must outlive the function goes on the heap.

**Is `new` the same as `malloc`?** `new` calls `operator new`, which in libstdc++ calls `malloc`,
then runs the constructor. `delete` runs the destructor, then calls `free`. Allocation cost is the
same; the constructor is extra.

**What does `free` do with the memory?** Small blocks go back on a free list inside the process;
the memory is not returned to the OS. Only mmapped blocks, and occasionally the top of the heap,
go back to the kernel. That's why a process's RSS often doesn't shrink after it frees a lot of
small objects, and it leads straight to the next post: **fragmentation**.

## Pitfalls

1. **Returning a pointer or reference to a local.** The frame is gone when the function returns.
   Compilers warn (`-Wreturn-local-addr`, `-Wreturn-stack-address`); treat it as an error.
2. **Big locals.** `char buf[1 << 20];` in a thread with a 1 MiB stack overflows immediately.
3. **Heap allocations in hot loops.** Each is ~8 ns at best, more under contention. Reuse buffers.
4. **Assuming `free` lowers memory usage.** It usually doesn't, for small blocks.

## Key points

- The stack is one pointer per thread: allocation is `sub rsp`, freeing is `add rsp`.
- The heap is a data structure: headers, size classes, free lists, and the kernel for big blocks.
- glibc: `malloc(1)` uses a 32-byte chunk; small blocks come from a lock-free per-thread cache;
  blocks of 128 KiB and up are mmapped, and the threshold adapts.
- Measured: ~8 ns for a small `malloc`+`free`, ~3 µs for a fresh 1 MiB `mmap`.

Next: what happens when a long-running process allocates and frees many blocks of different sizes,
and why it can run out of memory while having plenty free.

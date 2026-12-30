---
layout: post
topic: memory-allocation
order: 3
title: "Custom allocators: an arena, a pool, and std::pmr"
nav_title: "Custom allocators"
date: 2026-12-17 22:25:00 +0900
blurb: "A 30-line bump arena and a fixed-size pool, plugging them into standard containers with the Allocator interface, std::pmr memory resources, and measured results, including where the standard pool loses to malloc."
permalink: /blog/cpp-topics/memory/custom-allocators
---

The [fragmentation post](/blog/cpp-topics/memory/fragmentation) ended with two fixes: separate
allocations **by size** (a pool) and **by lifetime** (an arena). This post builds both, plugs them
into standard containers, and then shows the standard library's own version, `std::pmr`.

The examples are in [cpp-under-the-hood](https://github.com/SungjaeJung1031/cpp-under-the-hood)
under `memory/custom_allocators/`. The test replaces the global `operator new` with a counting
version, so it can prove claims like "this container never touched the heap".

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## An arena: allocation is a pointer bump

<img src="{{ '/assets/img/content/allocators/arena.svg' | relative_url }}" alt="A 24-byte buffer: allocate(1,1) takes byte 0, allocate(8,8) skips 7 bytes of padding and takes bytes 8 to 15, allocate(4,4) takes 16 to 19, and the cur pointer is at 20. After reset(), cur is back at 0 and the whole buffer is free" style="width:100%; max-width:760px;" />

```cpp
class Arena {
 public:
  Arena(void* buffer, std::size_t size)
      : begin_(static_cast<std::byte*>(buffer)), cur_(begin_), end_(begin_ + size) {}

  void* allocate(std::size_t size, std::size_t align = alignof(std::max_align_t)) {
    void* p = cur_;
    std::size_t space = static_cast<std::size_t>(end_ - cur_);
    if (!std::align(align, size, p, space)) throw std::bad_alloc{};  // round up to `align`
    cur_ = static_cast<std::byte*>(p) + size;
    return p;
  }
  void reset() noexcept { cur_ = begin_; }  // "free" everything at once

 private:
  std::byte* begin_;
  std::byte* cur_;
  std::byte* end_;
};
```

There's no header, no free list and no search. Individual objects are never freed; `reset()` frees
all of them with one store. That sounds limiting, but many workloads already have this shape:
everything allocated while handling one request, rendering one frame, or running one compiler pass
dies at the end of it. It's also the ultimate fix for fragmentation: there are no holes if nothing
is freed individually.

The test checks the alignment arithmetic exactly:

```cpp
void* a = arena.allocate(1, 1);   // offset 0
void* b = arena.allocate(8, 8);   // offset 8: 7 bytes of padding
void* c = arena.allocate(4, 4);   // offset 16
CHECK(arena.used() == 20);
arena.reset();
CHECK(arena.allocate(1, 1) == a);
```

The arena doesn't run destructors. Use it for trivially destructible objects, or for containers
that destroy their elements themselves (below), and never let a pointer into the arena outlive
`reset()`.

## A pool: every block the same size

<img src="{{ '/assets/img/content/allocators/pool.svg' | relative_url }}" alt="A chunk of eight 32-byte blocks, some holding objects and some free. The free blocks form a linked list through a next pointer stored inside each free block, starting from free_. allocate pops the head, deallocate pushes onto it" style="width:100%; max-width:760px;" />

A pool hands out blocks of a single size. Free blocks form a linked list, and the `next` pointer is
stored **inside the free block itself**, so the pool needs no extra memory per block:

```cpp
struct Node { Node* next; };   // what a free block holds
Node* free_ = nullptr;         // head of the list of free blocks

void* allocate() {
  if (!free_) grow();          // add a new chunk of free blocks
  Node* n = free_;
  free_ = n->next;             // pop
  return n;
}
void deallocate(void* p) noexcept {
  auto* n = static_cast<Node*>(p);
  n->next = free_;             // push
  free_ = n;
}
```

Both operations are O(1) with no branches beyond the empty check. Because every block is the same
size, a freed block always fits the next request: step 4 of the fragmentation post, built in. And
because the list is LIFO, the block you get back is usually the one just freed, which is still in
cache. The test checks that blocks are packed back to back with no header (`addr()` turns a pointer
into an integer):

```cpp
Pool<32> pool;                    // 32-byte blocks
void* x = pool.allocate();
void* y = pool.allocate();
CHECK(addr(y) - addr(x) == 32);   // glibc would put 16 bytes of chunk overhead between them
pool.deallocate(x);
CHECK(pool.allocate() == x);      // LIFO reuse
```

## Plugging them into standard containers

A standard container takes an **Allocator**: a small class with `value_type`, `allocate(n)`,
`deallocate(p, n)` and `==`. An allocator can carry state, here a pointer to the arena:

```cpp
template <class T>
struct ArenaAllocator {
  using value_type = T;
  Arena* arena;

  explicit ArenaAllocator(Arena& a) noexcept : arena(&a) {}
  template <class U>
  ArenaAllocator(const ArenaAllocator<U>& o) noexcept : arena(o.arena) {}  // rebind

  T* allocate(std::size_t n) { return static_cast<T*>(arena->allocate(n * sizeof(T), alignof(T))); }
  void deallocate(T*, std::size_t) noexcept {}

  template <class U>
  bool operator==(const ArenaAllocator<U>& o) const noexcept { return arena == o.arena; }
};
```

The converting constructor matters for node-based containers. A `std::list<int, ArenaAllocator<int>>`
never allocates an `int`; it **rebinds** the allocator to its internal node type and allocates
nodes. The test builds a vector and a list in a 4 KiB stack buffer and checks that `g_heap_allocs`,
the counter in the replaced `operator new`, didn't move:

```cpp
const long heap_before = g_heap_allocs;
alignas(std::max_align_t) std::byte buffer[4096];
Arena arena(buffer, sizeof(buffer));
std::vector<int, ArenaAllocator<int>> v{ArenaAllocator<int>(arena)};
std::list<int, ArenaAllocator<int>> l{ArenaAllocator<int>(arena)};
...
CHECK(g_heap_allocs == heap_before);
```

The catch: the allocator is **part of the type**. `std::vector<int, ArenaAllocator<int>>` and
`std::vector<int>` are different types, so a function that takes `const std::vector<int>&` can't
accept the arena version without becoming a template. That's the problem `std::pmr` solves.

## std::pmr: the allocator as a runtime choice

<img src="{{ '/assets/img/content/allocators/pmr.svg' | relative_url }}" alt="std::pmr::vector of pmr::string and std::pmr::map each hold a memory_resource pointer. One points to a monotonic_buffer_resource, a bump arena over a buffer you supply; the other to an unsynchronized_pool_resource with pools per size class. Both fall back to an upstream resource, new/delete or null" style="width:100%; max-width:760px;" />

C++17's `<memory_resource>` puts the allocation strategy behind a virtual interface,
`std::pmr::memory_resource`. Every `std::pmr::` container uses the same allocator type,
`polymorphic_allocator`, which just holds a `memory_resource*`. So the container type stays the
same whatever the memory comes from:

```cpp
std::array<std::byte, 8192> buffer;
std::pmr::monotonic_buffer_resource arena(buffer.data(), buffer.size(),
                                          std::pmr::null_memory_resource());

std::pmr::vector<std::pmr::string> names(&arena);
names.reserve(4);
names.emplace_back("a string long enough to need its own heap buffer");
CHECK(names[0].get_allocator().resource() == &arena);   // propagated to the element
CHECK(g_heap_allocs == heap_before);                     // zero heap allocations

std::pmr::vector<int> on_heap;           // default resource: new/delete
std::pmr::vector<int> in_arena(&arena);
static_assert(std::is_same_v<decltype(on_heap), decltype(in_arena)>);
```

Three details worth knowing:

1. **Upstream chaining.** When `monotonic_buffer_resource` runs out of the buffer, it asks its
   upstream resource for more. Passing `null_memory_resource()` makes it throw instead, which is a
   handy way to prove a code path never touches the heap.
2. **Propagation to elements.** `emplace_back` on a `pmr::vector<pmr::string>` constructs the
   string with the vector's allocator (uses-allocator construction), so the string's buffer comes
   from the same arena. With `std::vector<std::string>` there's no way to do that.
3. **The cost.** Every allocation is a virtual call, and the container is one pointer bigger. In
   exchange, functions can take `std::pmr::vector<int>&` and work with any resource.

The library also ships `unsynchronized_pool_resource` (pools per size class, one thread) and
`synchronized_pool_resource` (the same, thread-safe). The test erases half of a `pmr::map` and
re-inserts the keys: no new heap allocations, because the pool reuses the freed nodes.

## Measured

<img src="{{ '/assets/img/content/allocators/bench.svg' | relative_url }}" alt="Building and destroying a 200,000-node std::list: default allocator 2.93 ms with GCC and 2.55 with Clang, hand-written pool 1.86 and 1.43, hand-written arena 0.48 and 0.42, pmr monotonic buffer 1.33 and 0.93, pmr unsynchronized pool 3.51 and 3.61" style="width:100%; max-width:760px;" />

`bench_allocators.cpp` builds and destroys a 200,000-node `std::list<int>`:

*Time to build and destroy the whole list, so lower is better. Compare each row with the default. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

| allocator | GCC 13 | Clang 18 |
|---|---|---|
| default (glibc `malloc`) | 2.93 ms | 2.55 ms |
| hand-written `Pool<24>` | 1.86 ms | 1.43 ms |
| hand-written `Arena` | **0.48 ms** | **0.42 ms** |
| `pmr::monotonic_buffer_resource` | 1.33 ms | 0.93 ms |
| `pmr::unsynchronized_pool_resource` | 3.51 ms | 3.61 ms |

- The **arena** is 6x faster than `malloc`: allocation is a bump, and destruction frees nothing.
- The **pool** is about 1.7x faster: an O(1) pop and push with no size-class lookup.
- **pmr monotonic** pays for the virtual call and its growing chunk list, but is still 2 to 3x
  faster than `malloc`.
- The standard **pool resource is slower than plain `malloc`** here. It's general purpose: it has to
  find the right pool for each size and keep bookkeeping for many size classes, while glibc's
  tcache fast path is very short. Its benefits are fragmentation and locality, not raw speed.
  Measure before assuming a custom allocator is faster.

## When is a custom allocator worth it?

- **Many small objects of one size**, allocated and freed constantly: a pool (graph nodes, tree
  nodes, events in a simulator).
- **Objects that die together**: an arena per request, frame, or pass. This is often the biggest
  win, in both speed and simplicity.
- **Hot paths that must not touch the global heap** (real-time code, latency-sensitive threads):
  a pmr arena over a stack buffer with `null_memory_resource()` as upstream.
- **Fragmentation in a long-running process**: pools by size, arenas by lifetime, or a size-class
  allocator like tcmalloc (the last post of this series).

## Pitfalls

1. **Lifetime.** Nothing allocated from an arena may outlive the arena or its `reset()`.
2. **Threads.** The pool and arena here, and `unsynchronized_pool_resource`, are single-threaded.
   Use one per thread, or a synchronized version.
3. **Allocator in the type.** Classic allocators make different container types. Prefer `pmr` at
   API boundaries.
4. **pmr doesn't propagate on copy.** Copying a `pmr::vector` gives the copy the *default*
   resource, not the original's. Pass the resource explicitly when copying.
5. **Measure.** A general-purpose custom allocator rarely beats a modern `malloc` at being
   general purpose.

## Quick review

**When is a custom allocator worth it?** When profiling shows allocation as a real cost, and the
allocation pattern is known: many objects of one size (pool), or many objects with one shared
lifetime, like a request or a frame (arena). Measured here: arena 6x and pool 1.7x faster than
glibc for list nodes.

**Arena vs pool?** An arena bumps a pointer and frees everything at once; no per-object free. A
pool keeps a free list of fixed-size blocks and supports individual free. Neither suffers external
fragmentation for its own pattern.

**What does a standard-compatible allocator need?** `value_type`, `allocate(n)`, `deallocate(p, n)`,
equality operators, and a converting constructor for `rebind` (a `list<T>` allocates nodes,
not `T`s).

**Why `std::pmr`?** With classic allocators the allocator is part of the type
(`vector<int, A>` ≠ `vector<int>`). `pmr` containers all have the same type and take a
`memory_resource*` at run time, at the cost of a virtual call per allocation.

**Why was `unsynchronized_pool_resource` slower than malloc here?** It's a general-purpose pool
with its own bookkeeping per size class. For one-size nodes a simple fixed-size pool or a
`monotonic_buffer_resource` was faster.

## Key points

- An arena allocates by bumping a pointer and frees everything at once: fastest, no
  fragmentation, needs a shared lifetime.
- A pool hands out one size from an intrusive free list: O(1), no header, no external
  fragmentation for that size.
- The Allocator interface plugs either into standard containers, but makes the allocator part of
  the type.
- `std::pmr` makes it a runtime choice behind a virtual call, with chaining and propagation.
- Measured: arena 6x, pool 1.7x faster than glibc for list nodes; the standard pool resource was
  slower.

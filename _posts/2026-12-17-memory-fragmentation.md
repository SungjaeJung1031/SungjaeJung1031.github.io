---
layout: post
topic: memory-allocation
order: 2
title: "Memory fragmentation: free memory you can't use"
nav_title: "Memory fragmentation"
date: 2026-12-17 22:20:00 +0900
blurb: "Internal and external fragmentation measured with glibc: 75% waste on small blocks, a heap that grows by 25 MB while 26 MB is free, and why freeing half your objects may return nothing to the OS."
permalink: /blog/cpp-topics/memory/fragmentation
---

The [previous post](/blog/cpp-topics/memory/stack-and-heap) ended with a question: why does a
process often keep its memory after freeing lots of objects? The answer is **fragmentation**:
memory that is free, but not in a shape anyone can use. It's the reason long-running services
(EDA tools, databases, game servers) slowly grow, and a common senior interview question:
"what is fragmentation, and how would you fix it?"

The examples are in [cpp-under-the-hood](https://github.com/SungjaeJung1031/cpp-under-the-hood)
under `memory/fragmentation/`. Numbers are from glibc 2.39 on Linux x86-64, read with
`mallinfo2()` and `/proc/self/statm`.

`CHECK(x)` is a small test macro: if `x` is false, the program reports it and exits with an error.

## Two kinds

- **Internal fragmentation**: waste *inside* a block. You asked for 8 bytes and got 32.
- **External fragmentation**: waste *between* blocks. Plenty of free bytes in total, but split into
  holes too small for the request.

## Internal: the rounding tax

<img src="{{ '/assets/img/content/fragmentation/internal.svg' | relative_url }}" alt="Bytes used per malloc call: malloc(8), malloc(16) and malloc(24) each use 32 bytes (75, 50 and 25 percent waste), malloc(25) and malloc(33) use 48, malloc(64) uses 80 and malloc(100) uses 112" style="width:100%; max-width:760px;" />

glibc gives every block an 8-byte header and rounds the chunk to a multiple of 16. The test
allocates 100,000 blocks and divides the growth of the heap by the count. Three small helpers read
glibc's own statistics:

```cpp
std::size_t heap_used() { return mallinfo2().uordblks; }   // bytes in live blocks
std::size_t heap_free() { return mallinfo2().fordblks; }   // free bytes inside the heap
std::size_t heap_size() { return mallinfo2().arena; }      // bytes taken from the OS

constexpr int kN = 100'000;
std::vector<void*> v(kN);
const std::size_t before = heap_used();
for (auto& p : v) p = std::malloc(8);
CHECK(double(heap_used() - before) / kN == 32.0);   // 8 bytes asked, 32 used
```

A `std::map<int, int>` node, a `shared_ptr` control block or a `std::string` just past its SSO limit all pay
this. Millions of tiny heap objects can waste more memory than they hold. The fix is to stop
allocating them one at a time: store them in a `vector`, or allocate them from a pool that packs
same-sized objects with no per-object header (the next post).

## External: holes in the wrong shape

<img src="{{ '/assets/img/content/fragmentation/external.svg' | relative_url }}" alt="Step 1: 100,000 blocks of 512 bytes fill a 53 MB heap. Step 2: every other block is freed, leaving 26 MB free in 512-byte holes. Step 3: 25,000 blocks of 1000 bytes do not fit any hole, so they go at the top and the heap grows by 25 MB. Step 4: 50,000 new 512-byte blocks fit the holes exactly and the heap does not grow" style="width:100%; max-width:760px;" />

The test reproduces it in four steps:

```cpp
std::vector<void*> blocks(kN), bigger(kN / 4), same(kN / 2);

for (auto& p : blocks) p = std::malloc(512);              // 1. 53 MB heap
for (int i = 0; i < kN; i += 2) std::free(blocks[i]);    // 2. free every other one
CHECK(heap_free() > 25'000'000);                         //    ~26 MB free

std::size_t size_before = heap_size();
for (auto& p : bigger) p = std::malloc(1000);            // 3. ask for 25 MB
CHECK(heap_size() - size_before > 24'000'000);           //    heap still grows ~25 MB

std::size_t size_before_same = heap_size();
for (auto& p : same) p = std::malloc(512);               // 4. same size as the holes
CHECK(heap_size() <= size_before_same);                  //    fits, no growth
```

glibc merges a freed chunk with free neighbours, but every hole here has a live block on both
sides, so the holes stay 512 bytes forever. **The total free memory doesn't matter; the largest free
block does.** Step 4 shows the flip side: blocks of the same size reuse the holes perfectly. That's
the key to most fixes.

C++ can't fix this by moving objects (compaction), the way a garbage-collected runtime can, because
raw pointers to them may exist anywhere. The fix has to come from *how* you allocate.

## What the OS sees

<img src="{{ '/assets/img/content/fragmentation/trim.svg' | relative_url }}" alt="Four 4 KiB pages of eight 512-byte blocks each. Freeing every other block leaves live blocks on every page, so RSS stays at 54 MB after malloc_trim. Freeing the first half leaves two pages completely free, and RSS drops to 29 MB" style="width:100%; max-width:760px;" />

`frag_demo` frees the same half of the same 100,000 blocks in two orders and asks glibc to give
memory back with `malloc_trim(0)`:

| freed | free inside the heap | RSS after `malloc_trim(0)` |
|---|---|---|
| every other block | 25 MB | 54 MB → **54 MB** |
| the first half | 25 MB | 54 MB → **29 MB** |

The kernel deals in 4 KiB pages. glibc can release a page (`madvise(MADV_DONTNEED)`) only if
nothing on it is live. With every other block live, no page is empty, so the process keeps 54 MB
resident while using 27 MB. And without an explicit `malloc_trim`, glibc only trims automatically
at the very top of the heap.

This is how a long-running process "leaks" without leaking: short-lived and long-lived objects get
interleaved, the short-lived ones are freed, and each long-lived survivor pins a page.

## How to fix it

In rough order of effort:

1. **Allocate less.** `reserve()` vectors you can size up front, store values instead of pointers,
   and keep small objects in contiguous containers. Fewer blocks means fewer holes.
2. **Separate by size.** A pool that only hands out one size never has a hole that's too small.
   This is what step 4 showed, and it's how slab allocators in the Linux kernel work.
3. **Separate by lifetime.** Put objects that die together in an **arena** and free the whole arena
   at once: per request, per frame, per compile pass. No holes, because nothing is freed
   individually.
4. **Change the allocator.** jemalloc and tcmalloc use size classes on separate pages (step 2,
   built in) and return empty pages to the OS more eagerly. Often a link-time change only.
5. **Trim, as a last resort.** `malloc_trim(0)` after a big cleanup gives back whatever whole pages
   it can find. It treats the symptom, not the cause.

Fixes 2 and 3 are the subject of the next post, where we build a pool and an arena and plug them
into standard containers with `std::pmr`.

## Quick review

**What's the difference between internal and external fragmentation?** Internal is waste inside an
allocated block (rounding, headers). External is free memory split into pieces too small to use.

**My process uses 2 GB, but my objects only add up to 1 GB. Leak?** Not necessarily. Check for
external fragmentation: compare `mallinfo2().fordblks` (free inside the heap) with RSS, and look
for long-lived objects interleaved with short-lived ones.

**Why doesn't C++ compact the heap?** Moving an object would invalidate every raw pointer and
reference to it, and C++ can't find them all. Managed runtimes can, because they know where every
reference is.

**How do allocators like tcmalloc reduce fragmentation?** Size classes: each page holds blocks of
one size only, so a freed block is always reusable by the next request of that class, and a page
whose blocks are all free can go back to the OS.

## Key points

- Internal fragmentation is the rounding tax: `malloc(8)` costs 32 bytes in glibc.
- External fragmentation: 26 MB free, yet 25 MB of 1000-byte blocks grows the heap by 25 MB.
- The OS reclaims pages, not bytes. Interleaved lifetimes keep pages pinned.
- Fix it with fewer allocations, same-size pools, lifetime-based arenas, or a size-class
  allocator.

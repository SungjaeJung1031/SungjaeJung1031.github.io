---
layout: post
topic: performance
order: 1
title: "Cache locality: why the same loop can be 18x slower"
nav_title: "Cache locality"
date: 2026-12-17 22:40:00 +0900
blurb: "Cache lines, a load that costs 1.3 ns or 200 ns depending on where the data is, row vs column order (18x), vector vs list (up to 390x) and array of structs vs struct of arrays, measured."
permalink: /blog/cpp-topics/performance/cache-locality
---

The first post of the **performance fundamentals** series. Almost every performance interview
question about data structures comes back to one fact: *memory is slow, caches are fast, and the
CPU moves data in 64-byte lines.* "Why is `vector` faster than `list` even for inserts in the
middle?", "Why does loop order matter for a matrix?", "What's data-oriented design?" are all this
one idea. This post measures it.

The examples are in [cpp-under-the-hood](https://github.com/SungjaeJung1031/cpp-under-the-hood)
under `performance/cache_locality/`. Machine: a Xeon @ 2.3 GHz cloud VM (48 KiB L1d and 2 MiB L2
per core), GCC 13 -O2.

## Cache lines and the hierarchy

The CPU never reads one `int` from memory. It reads the whole **64-byte line** that contains it
and keeps that line in the L1 cache. If the line isn't in L1 it looks in L2, then L3, then RAM,
and each level is bigger and slower. Two more pieces of hardware matter:

- The **prefetcher** watches the addresses you load. If they go up (or down) in a regular pattern,
  it fetches the next lines before you ask.
- Out-of-order execution lets the CPU wait for **several** misses at once, as long as the next
  address doesn't depend on the value being loaded.

To see the raw cost of each level, the benchmark walks a ring of nodes, one per cache line. Each
node holds a pointer to the next, so every load needs the previous one to finish: nothing can
overlap, and the time per step *is* the latency.

```cpp
struct alignas(64) Node { Node* next; };   // one node per cache line

// next[] links all nodes into one cycle, in random order or in address order
Node* p = &nodes[0];
for (std::size_t i = 0; i < steps; ++i) p = p->next;
```

<img src="{{ '/assets/img/content/cache-locality/latency.svg' | relative_url }}" alt="Nanoseconds per load against working-set size on a log scale. In random order: 1.3 ns up to 32 KiB (L1), about 5 ns up to 1 MiB (L2), about 80 ns from 4 to 64 MiB (L3), about 180 to 200 ns from 128 MiB (DRAM). In address order the same walk stays under 7 ns at every size because the prefetcher fetches lines early" style="width:100%; max-width:760px;" />

*Time per load, so lower is better. Compare the two columns in a row. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

| working set | random order | in address order |
|---|---|---|
| 32 KiB (fits L1) | 1.3 ns | 1.3 ns |
| 1 MiB (fits L2) | 5.2 ns | 1.4 ns |
| 8 MiB (L3) | 79 ns | 4.0 ns |
| 256 MiB (RAM) | 201 ns | 6.2 ns |

Two things to take away:

1. **150x** between a load from L1 and a load from RAM. At 2.3 GHz, 200 ns is about 460 cycles in
   which the CPU could have done hundreds of additions.
2. **The same 256 MiB walked in address order costs 6 ns, not 200.** The data didn't get smaller;
   the prefetcher had it ready. Predictable access order matters as much as size.

(The random walk past 2 MiB also misses the TLB, the cache of page-table entries, which adds to
the latency. That's part of the same story: scattered access pays for it twice.)

## Row order vs column order

A C++ 2D array (or a `vector` indexed as `i * N + j`) is stored **row after row**. Summing it row
by row reads memory in order. Summing it column by column jumps a whole row (16 KiB) on every step.

```cpp
constexpr int N = 4096;
std::vector<int> m(N * N, 1);
long sum = 0;

for (int i = 0; i < N; ++i)          // 7.3 ms
  for (int j = 0; j < N; ++j) sum += m[i * N + j];

for (int j = 0; j < N; ++j)          // 132 ms
  for (int i = 0; i < N; ++i) sum += m[i * N + j];
```

<img src="{{ '/assets/img/content/cache-locality/row-column.svg' | relative_url }}" alt="A 4096 by 4096 int matrix stored row after row, 16 ints per cache line. Row by row, 7.3 ms: the next int is in the same line 15 times out of 16 and the prefetcher loads the next lines early. Column by column, 132 ms: the next int is 16 KiB further, a new line on every step, and lines are evicted before their other 15 ints are used" style="width:100%; max-width:760px;" />

Same additions, same result, **18x** apart. By row, one line serves 16 additions. By column,
every addition needs a new line, and with 4096 rows the line is evicted long before the loop comes
back for the int next to it. The test counts this directly: a row walk changes cache line once per
16 accesses, a column walk on every access.

The fix is usually just swapping the loops. For algorithms that need both directions (matrix
multiply, transpose), *blocking* (working on tiles that fit in cache) gets the same effect.

## vector vs list

```cpp
std::vector<int> keys = ...;   // 4 million ints in random order

std::vector<int> vec(keys.begin(), keys.end());
std::list<int>   in_order(keys.begin(), keys.end());
std::list<int>   scattered(keys.begin(), keys.end());
scattered.sort();   // relinks the nodes; their addresses don't change
```

<img src="{{ '/assets/img/content/cache-locality/containers.svg' | relative_url }}" alt="Summing 4 million ints: vector 1.12 ms, list with nodes in order 13.36 ms, the same list after sort 437 ms" style="width:100%; max-width:760px;" />

*Time for one pass over all 4 million elements. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

| sum 4M ints | time |
|---|---|
| `vector` | 1.12 ms |
| `list`, nodes allocated one after another | 13.4 ms |
| the same kind of `list` after `sort()` | 437 ms |

- A `vector` packs 16 ints in a line, and the loop vectorizes.
- A freshly built `list` is 12x slower even though its nodes happen to sit next to each other
  (malloc handed them out in order): each node is 24 bytes for 4 bytes of data, and the loop has
  to follow a pointer before it knows where to go next.
- After `sort()` the nodes are visited in an order unrelated to their addresses. Almost every step
  is a cache miss *and* depends on the previous one: **390x** slower than the vector. Real
  programs reach this state naturally after many inserts and erases.

This is why "use `vector` by default" is standard advice, even for inserting in the middle: shifting
a few thousand ints in cache is often cheaper than one miss per node to find the position in a list.

## Array of structs vs struct of arrays

```cpp
struct Particle { float x, y, z, vx, vy, vz, mass; int id; };   // 32 bytes

std::vector<Particle> aos(n);   // AoS: for (auto& p : aos) s += p.x;   17.9 ms
std::vector<float>    xs(n);    // SoA: for (float x : xs)  s += x;     6.4 ms
```

<img src="{{ '/assets/img/content/cache-locality/aos-soa.svg' | relative_url }}" alt="One 64-byte line holds two whole Particles, so an array of structs gives 2 useful floats per line and loads 56 bytes that are ignored. With a struct of arrays a line holds 16 x values, all useful" style="width:100%; max-width:760px;" />

A loop that reads only `x` still pulls whole lines into cache. With an array of structs each line
holds 2 useful floats; with a separate array of `x` values it holds 16. The test counts it:
reading every `x` of 65,536 particles touches 32,768 lines one way and 4,096 the other. The 8x
fewer lines gave a 2.8x speed-up here (the AoS walk is sequential, so the prefetcher hides part
of the cost).

This is the core of **data-oriented design** in game engines and simulations: lay out data by how
loops read it, not by what an object "is". The cost is that code which needs a whole particle now
reads from several arrays.

## What to do with this

- Prefer contiguous containers: `vector`, `array`, flat hash maps, sorted `vector` instead of
  `map` for read-mostly data.
- Walk memory in the order it's stored. Check loop order in nested loops.
- Keep hot data small and together; move rarely used fields out of the struct (hot/cold splitting).
- Use indices into a `vector` instead of pointers between heap nodes when you can.
- When threads write data in the same line, see the next post,
  [alignas and false sharing]({{ '/blog/cpp-topics/alignas-false-sharing' | relative_url }}).
- Measure with `perf stat -e cache-misses,L1-dcache-load-misses` before and after.

## Quick review

**Why is `std::vector` usually faster than `std::list`, even for inserting in the middle?**
Finding the middle of a list is one cache miss per node, each dependent on the last. A vector
shifts contiguous memory, which the hardware does at full bandwidth. Measured: summing a list was
12x slower when its nodes were adjacent and 390x slower when they were scattered.

**What is a cache line, and why does it matter?** The unit the CPU moves between memory and cache,
64 bytes on x86-64 (128 on Apple M-series). Reading one byte costs a whole line, so neighbouring
data is free and scattered data is expensive. Two threads writing different data in one line cause
false sharing.

**You have a nested loop over a 2D array that's slow. What do you check?** That the inner loop
walks the contiguous dimension. Here swapping the loops was an 18x difference.

**What's the difference between latency-bound and bandwidth-bound?** A pointer chase is
latency-bound: each load waits for the previous one (200 ns from RAM here). A sequential scan is
bandwidth-bound: loads overlap and the prefetcher runs ahead (6 ns per line over the same 256 MiB).

## Key points

- Memory moves in 64-byte lines. L1 hit: ~1 ns. RAM: ~200 ns. 150x.
- Sequential access lets the prefetcher hide most of that; random access doesn't.
- Row vs column over the same matrix: 18x.
- `vector` vs `list`: 12x, and 390x once the list's nodes are scattered.
- Read only what you need: struct of arrays touched 8x fewer lines and ran 2.8x faster.

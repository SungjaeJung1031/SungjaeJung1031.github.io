---
layout: post
topic: performance
order: 0
title: "Measuring performance: how the numbers on this blog are made"
nav_title: "How it's measured"
date: 2026-12-30 21:00:00 +0900
blurb: "How a 1 ns call is timed, the four rules behind every table here, what happens when you break them, and what the numbers can and can't tell you."
permalink: /blog/cpp-topics/performance/measuring
---

Most posts here have a table of timings: a virtual call costs 0.8 ns more, a list is 390x slower than
a vector. This page explains how such numbers are made, the four rules behind them, and how far to
trust them. For each rule, there's a measurement of what happens without it.

The examples are in [cpp-under-the-hood](https://github.com/SungjaeJung1031/cpp-under-the-hood)
under `performance/measuring/`, and the helpers are in `common/bench.hpp`. The timings on this page
are from one run on a 2-vCPU Xeon VM. The CPU is labeled 2.1 GHz but runs at
about 3.3 GHz, [measured below](#how-fast-is-the-clock-really).

## The method

<img src="{{ '/assets/img/content/measuring/method.svg' | relative_url }}" alt="One call of about 1 ns is too short to time, so one measurement runs millions of calls and divides by the count. One program run repeats the measurement and keeps the fastest. The table takes the median of three program runs. Below, 10,000 repeats of the same sum: fastest 29.4 microseconds, median 30.4, mean 32.0, slowest 370.4" style="width:100%; max-width:760px;" />

1. **Repeat the operation** thousands or millions of times and divide. Reading the clock takes tens of
   nanoseconds, so a single 1 ns call can't be timed directly.
2. **Repeat the measurement** and keep the fastest.
3. **Run the whole program again**, usually three times, to see whether the numbers hold.
4. **Compare, don't quote.** Change one thing at a time and look at the ratio.

The second step is one small function:

```cpp
template <class F>
double best_ns(int repeats, F&& f) {
  double best = 1e300;                                   // larger than any real time
  for (int i = 0; i < repeats; ++i) {
    const auto start = std::chrono::steady_clock::now();
    f();
    const std::chrono::duration<double, std::nano> elapsed =
        std::chrono::steady_clock::now() - start;
    best = std::min(best, elapsed.count());
  }
  return best;
}
```

It uses `steady_clock` because `system_clock` can be adjusted while the benchmark runs.

## Rule 1: use the result

If nobody uses a result, the compiler is allowed not to compute it. Both versions here call a `sum`
that adds up 100,000 `int`s:

```cpp
int sum(const std::vector<int>& v) {
  int total = 0;
  for (int x : v) total += x;
  return total;
}

best_ns(100, [&] { int total = sum(v); });                // result ignored
best_ns(100, [&] { int total = sum(v); keep(total); });   // result kept
```

*Time for one call of the lambda, fastest of 100. The first row is a broken measurement, not a fast sum.*

| | GCC 13 | Clang 18 |
|---|---|---|
| result ignored (the loop was deleted) | 24 ns | 31 ns |
| result kept (the real sum) | 30,334 ns | 6,128 ns |

**Why the first row is wrong.** The first lambda stores the sum in `total`, and then nothing reads
`total`: it isn't printed, returned or passed on. The compiler may remove any code that doesn't
change what the program does, and taking less time doesn't count as a change. So at `-O2` it removes
the whole loop. This is what GCC leaves between the two clock reads:

```text
result ignored                    result kept

call steady_clock::now()          call steady_clock::now()
                                  .L11:
                                    addl (%rdx), %ecx     # total += *p
                                    addq $4, %rdx         # ++p
                                    cmpq %rsi, %rdx       # p == end?
                                    jne  .L11             # 100,000 times
call steady_clock::now()          call steady_clock::now()
```

On the left the clock is read twice with nothing in between, like starting a stopwatch and stopping
it without running. The 24 ns is the cost of reading the clock.

**How to notice it without the assembly.** Divide the time by the amount of work. 24 ns for 100,000
additions is 0.00024 ns each. This CPU runs at about 3.3 GHz
([measured below](#how-fast-is-the-clock-really)), so one clock cycle is about 0.30 ns, and the first row would mean about 1,300 additions in every cycle. No CPU core does that. The second
row gives 0.30 ns each with GCC, about one addition per cycle, which is believable. Clang gets 0.06 ns
because it adds eight `int`s per loop round with vector instructions.

**The fix** is to give the compiler a reader for `total`:

```cpp
template <class T>
void keep(const T& value) {
  asm volatile("" : : "g"(&value) : "memory");
}
```

`keep()` is an empty piece of assembly that claims to look at `value`. The compiler doesn't check what
the assembly does, so it has to assume that `value` is really read, and computes it first. At run time
`keep()` costs almost nothing: at most, `total` is written to memory once. Google Benchmark's
`DoNotOptimize` does the same job.

A number that looks too good usually means the work was deleted. Do the division, then check the
assembly.

## Rule 2: keep the fastest run, not the average

The same sum, timed 10,000 times with GCC:

| fastest | median | mean | slowest |
|---|---|---|---|
| 29.4 µs | 30.4 µs | 32.0 µs | 370.4 µs |

The work is identical every time. What varies is everything else: interrupts, other programs,
other virtual machines on the same host. Those can only **add** time, so the fastest run is the
closest to the cost of the code itself, and the mean moves with every hiccup.

The fastest run is the wrong choice when the variation is part of the question. For the response time
of a server, the slow cases are what users notice, so look at the median and the 99th percentile. For
work with several threads, where the timing depends on how they happen to line up, a median of whole
runs is more honest.

## Rule 3: leave out the first run

Filling a new 64 MiB buffer three times:

| run 1 | run 2 | run 3 |
|---|---|---|
| 16.0 ms | 10.1 ms | 10.3 ms |

On the first run, the operating system has to provide each page of memory when it's first touched. A
cold cache and an untrained branch predictor have a similar effect. Keeping the fastest of several
repeats leaves the first one out. If the first run is what you care about, such as program startup,
measure it on purpose and say so.

## Rule 4: measure the optimized build

These are two rows from the
[virtual functions post]({{ '/blog/cpp-topics/performance/virtual-functions' | relative_url }}), compiled by
GCC with and without optimization:

| | `-O0` | `-O2` |
|---|---|---|
| plain class | 4.77 ns | 0.31 ns |
| virtual call | 5.72 ns | 1.24 ns |
| difference | 1.2x | 4x |

Without optimization nothing is inlined, so the thing that post measures disappears, and the
conclusion changes with it. Always measure the build you ship.

## How fast is the clock, really?

Rule 1 divided by the length of a clock cycle, so that number needs a source too. `lscpu` says
2.10 GHz, but that's the CPU's base speed. When there's power and cooling to spare, it runs faster. The
direct way to find out is `perf stat`, which counts cycles, but it needs hardware counters, and this VM
doesn't provide them. So the speed here is measured indirectly: **time an instruction whose cost in cycles is
already known**.

`imul`, the integer multiplication, is a good one. On recent Intel cores it takes
[3 cycles](https://uops.info/html-instr/IMUL_R64_R64.html) to produce its result (its **latency**), and a new
one can start every cycle. The loop repeats `y = y * y`:

```cpp
unsigned long y = 3;
best_ns(200, [&] {
  for (int i = 0; i < 100'000; ++i)
    asm volatile(
        "imul %0, %0\n imul %0, %0\n imul %0, %0\n"    // %0 is y
        "imul %0, %0\n imul %0, %0\n imul %0, %0\n"
        "imul %0, %0\n imul %0, %0\n imul %0, %0\n"
        : "+r"(y));                                     // y is read and written
});
```

It's written in assembly so that the compiler can't simplify it. The value of `y` overflows and doesn't
matter. What matters is that each multiplication needs the result of the one before it.

<img src="{{ '/assets/img/content/measuring/clock.svg' | relative_url }}" alt="Chained: nine multiplications of y, each waiting for the previous result, take 27 cycles. Independent: three chains a, b and c overlap, a new multiplication starts every cycle, and nine take 11 cycles. Measured: 0.92 ns per chained multiplication and 0.30 ns per independent one" style="width:100%; max-width:760px;" />

Without that dependency the CPU would work on several at once, and the time per instruction would no
longer be the latency. The repository measures both, the second with three separate variables:

*Time per multiplication, median of three program runs with GCC 13.*

| | time each | in cycles |
|---|---|---|
| chained: `y = y * y` | 0.92 ns | 3 |
| independent: `a`, `b`, `c` in turn | 0.30 ns | 1 |

The rest is arithmetic:

1. 3 cycles take 0.92 ns, so 1 cycle takes 0.92 / 3 = 0.307 ns.
2. 1 / 0.307 ns = **about 3.3 GHz**. Six program runs, three with each compiler, gave 3.24 to 3.30.

The second row checks the assumption. If a result takes 3 cycles and one can start every cycle, the
independent version must be 3 times faster, and it is.

How far to trust it: this is the speed of one core, on this machine, while this loop ran. The clock
changes with the load and the temperature. That's fine for spotting an impossible number like 1,300
additions per cycle, but not for counting cycles exactly.

Choosing the instruction matters. The same test with a chain of additions of a constant
"measured" 9.5 to 16 GHz. This CPU evidently doesn't spend a full cycle on each of those. By Rule 1's
test, that number was too good to be true.

## What differs from post to post

New posts use the method above. Tables in older posts differ in some details:

- **Compilers and flags.** GCC 13 and Clang 18 at `-O2`. Release builds commonly use `-O2` or `-O3`. `-O3` does
  everything `-O2` does, plus more aggressive loop optimization, vectorization and function cloning.
  That can make code faster, or only bigger. The thread pool tables were measured at `-O3`.
- **Machines.** Cloud VMs with Intel Xeon CPUs. The posts up to December 17 that name their machine used
  one with 4 vCPUs at 2.3 GHz. This page and the virtual functions post used one with 2 vCPUs, labeled
  2.1 GHz. Don't compare nanoseconds between posts; compare rows within a table.
- **Repeats.** The thread pool tables show the median of three runs, and the
  [false sharing]({{ '/blog/cpp-topics/alignas-false-sharing' | relative_url }}) table shows the range of
  three. Where a post states its own method, that's the one that applies.
- **The code.** For the `cpp-under-the-hood` and `cpp-std-examples` posts up to December 17, the
  benchmark programs in the repositories were rewritten after publication. They measure the same
  things, but they aren't the exact programs behind the published numbers.

## What these numbers can't tell you

- **They aren't your machine.** Another CPU, compiler or C library gives other nanoseconds, and
  sometimes another ratio.
- **They're small.** A loop that does one thing has the cache and the branch predictor to itself. In a
  real program they're shared, and the difference may be larger or vanish.
- **They don't tell you what to optimize.** A benchmark says how much faster one piece of code can get.
  It doesn't say how much of your program's time is spent there. Take a program that runs for 10
  seconds:

  | what you improve | its share of the run time | speed-up of that part | time saved |
  |---|---|---|---|
  | a virtual call | 0.1% (10 ms) | 15x | 9 ms |
  | a slow lookup | 50% (5 s) | 2x | 2.5 s |

  The 15x result looks better in a table, and nobody would notice it. So profile the program first to find
  where the time goes, then benchmark that part. The next post,
  [profiling with gprofng]({{ '/blog/cpp-topics/performance/profiling' | relative_url }}), does that.

## Quick review

**How do you time something that takes 1 ns?** Run it millions of times in a loop, time the loop, and
divide. The clock itself costs more than 1 ns to read.

**How do you stop the compiler from deleting the code you're measuring?** Use the result in a way it
can't see through, such as `keep()` here or `benchmark::DoNotOptimize`, and check the assembly.

**How can you find the real clock speed without hardware counters?** Time a long chain of an instruction
with a known latency, where each one needs the previous result. Time per instruction divided by its
latency is the length of a cycle.

**Minimum, median or mean?** The minimum for the cost of a small piece of single-threaded code,
because noise only adds time. The median and high percentiles when the variation matters. The mean is
the most sensitive to outliers.

**Why warm up a benchmark?** The first run pays for page faults, cold caches and an untrained branch
predictor. Leave it out, unless startup is what you're measuring.

**A microbenchmark shows a 10x speedup. What do you check before using it?** That the work wasn't
deleted, that it was an optimized build, that the result repeats, and that this code is a
noticeable part of the real program's run time.

## Key points

- Time millions of calls and divide; repeat, and keep the fastest.
- Use the result, or the compiler deletes the work: 24 ns instead of 30,334.
- Divide the time by the amount of work. More operations per cycle than a CPU can do means a
  broken measurement.
- Never draw conclusions from `-O0`. It turned a 4x difference into 1.2x.
- Trust ratios within a table, not nanoseconds across machines.
- Profile first. A benchmark tells you what something costs, not whether it matters.

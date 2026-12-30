---
layout: post
topic: performance
order: 0.5
title: "Finding the slow part: profiling with gprofng"
nav_title: "Profiling with gprofng"
date: 2026-12-31 00:30:00 +0900
blurb: "Record a slow program, find where the time goes, fix one thing, record again: from 2,068 ms to 28 ms in two steps, and why the function to fix can be near the bottom of the list."
permalink: /blog/cpp-topics/performance/profiling
---

The [previous post]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}) was about timing a piece of
code you've already chosen. This one is about choosing it. In a real program the slow part is rarely
where you'd guess, so you ask a **profiler**. This post takes a slow program, profiles it with
**gprofng**, fixes what it finds, and does it again.

gprofng is part of GNU binutils (2.39 and later), so many Linux systems already have it. It comes from
the Performance Analyzer in Oracle Developer Studio: if you've used `collect` and `er_print`, these are
the same ideas under new names. It profiles C, C++, Java and other programs on x86-64 and AArch64
Linux. You don't need root or a special build, which isn't true of every profiler.

The program is in [cpp-under-the-hood](https://github.com/SungjaeJung1031/cpp-under-the-hood) under
`performance/profiling/`. The output here is from gprofng 2.42 and GCC 13 on a 2-vCPU VM.

## The loop

<img src="{{ '/assets/img/content/profiling/loop.svg' | relative_url }}" alt="Four steps: build with -O2 -g, record with gprofng collect app, find with gprofng display text, fix one thing and measure it, then repeat. The profiler interrupts the program at regular intervals of CPU time and notes the running function and its callers" style="width:100%; max-width:760px;" />

The commands change from tool to tool. The loop doesn't.

## The slow program

It reads half a million lines such as `customer-001234,57` and adds up the sales of each of 5,000
customers:

```cpp
struct Customer { std::string name; long total = 0; };
struct Sale     { std::string customer; long amount = 0; };

long report_v0(const std::vector<std::string>& input) {
  std::vector<Customer> customers;
  for (const std::string& line : input) {
    const Sale sale = parse_with_stream(line);       // split at the comma
    find_by_scan(customers, sale.customer).total += sale.amount;
  }
  long total = 0;
  for (const Customer& c : customers) total += c.total;
  return total;
}
```

It takes **2,068 ms**. Before reading on, guess: is it the parsing or the lookup?

## Step 1: build with `-O2 -g`

```sh
g++ -std=c++20 -O2 -g -Icommon performance/profiling/sales_report.cpp -o sales_report
```

`-g` adds the names and line numbers that the profiler shows. It doesn't slow the program down: with GCC
13, this file compiles to the same instructions with and without it.

Why `-O2` and not `-O1` or `-O3`? Because it's what this program is built with. The rule is to **profile
with the flags you release with**, and both `-O2` and `-O3` are common. Linux distributions build most
packages with `-O2`. CMake's Release build uses `-O3`, and so does much numerical code. `-O3` optimizes
loops harder and makes the code bigger, so it isn't always faster. `-O1` is rarely what anyone ships. A
profile of another build describes a program nobody runs.

Here's what the level does to this one:

| | `-O0` | `-O1` | `-O2` | `-O3` |
|---|---|---|---|---|
| version 0 | 26,619 ms | 2,388 ms | 2,254 ms | 2,437 ms |
| version 1 | 194 ms | 90 ms | 93 ms | 97 ms |
| version 2 | 140 ms | 31 ms | 31 ms | 29 ms |

*Time for one report, so lower is better: the fastest of seven runs, in a separate session from the numbers
in the rest of the post. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

`-O1`, `-O2` and `-O3` are the same here, give or take the noise. Most of the time goes to the C and C++
libraries, which are already compiled. That isn't a rule: in a loop over an array, `-O3` can make a real
difference. `-O0` is the one to avoid. It's up to 12x slower, and it also points at the wrong function. In
version 1 it puts `find_by_hash` first with 40% and the parsing second with 37%. At `-O2` the parsing is 64%.

## Step 2: record

```sh
gprofng collect app -p lo -o v0.er ./sales_report 0 6
```

This runs `./sales_report 0 6` (version 0, six times) and writes everything into a directory, `v0.er`,
called an **experiment**. `-p lo` means one sample every 0.1 s. The default is one every 0.01 s, which is
the better choice on a normal machine. Here the VM delivers the timer signals only every 0.1 s, so
finer settings just lose samples.

Record for at least several seconds. With one sample every 0.1 s, a run of 13 s gives 130 samples,
which is enough to see the big things and not enough to argue about 1%.

## Step 3: find the hot function

```sh
gprofng display text -name short -functions v0.er
```

```text
Excl. Total    Incl. Total     Name
CPU            CPU
  sec.      %    sec.      %
13.000 100.00  13.000 100.00   <Total>
 7.900  60.77   7.900  60.77   <static>@0x188011
 2.600  20.00   2.600  20.00   <static>@0x2240
 2.300  17.69  12.800  98.46   find_by_scan
 0.100   0.77   0.100   0.77   std::locale::locale
 0.      0.     0.200   1.54   parse_with_stream
 0.      0.    13.000 100.00   report_v0
```

(A few rows are left out.) There are two numbers for every function:

- **Exclusive** time was spent in the function's own code.
- **Inclusive** time also counts everything it called.

`find_by_scan` has 98% inclusive. It's the lookup, and the parsing is under 2%. The two `<static>` lines
are code that gprofng has no name for: the first is in the C library, which has no debug symbols here.
To see where they belong, ask who calls them:

```sh
gprofng display text -name short -callers-callees v0.er
```

```text
Attr. Total     Name
  sec.      %
12.800 100.00   report_v0                 <- the caller
 2.300  17.97  *find_by_scan              <- this function
 7.900  61.72   <static>@0x188011         <- what it calls
 2.600  20.31   <static>@0x2240
```

Both are called from `find_by_scan`. They are `memcmp` in the C library and the small jump to it, which is
how two strings are compared. And `-lines` names the line:

```sh
gprofng display text -name short -lines v0.er
```

```text
 2.200  16.92  12.700  97.69   find_by_scan, line 58 in "sales_report.cpp"
```

```cpp
Customer& find_by_scan(std::vector<Customer>& customers, const std::string& name) {
  for (Customer& c : customers) {
    if (c.name == name) return c;            // line 58
  }
  return customers.emplace_back(Customer{name});
}
```

For every sale, it compares the name with up to 5,000 others.

## Step 4: fix one thing

A hash map finds the customer without scanning:

```cpp
Customer& find_by_hash(std::unordered_map<std::string, Customer>& customers,
                       const std::string& name) {
  return customers.try_emplace(name, Customer{name}).first->second;
}
```

**2,068 ms becomes 83 ms**, 25x faster. Only this changed, so there's no doubt about what helped.

## Again: the cost that hides

Record version 1 and look at the same list:

```text
Excl. Total    Incl. Total     Name
  sec.      %    sec.      %
14.700 100.00  14.700 100.00   <Total>
 4.200  28.57   5.100  34.69   find_by_hash
 1.500  10.20   2.100  14.29   ...::_M_extract_int<long>
 0.800   5.44   0.800   5.44   <static>@0xa1220
 0.700   4.76   0.700   4.76   <static>@0x2240
 0.600   4.08   1.100   7.48   std::getline
 0.600   4.08   3.100  21.09   std::istream::_M_extract<long>
 0.500   3.40   0.500   3.40   std::_Hash_bytes
 0.400   2.72   0.400   2.72   malloc
```

It's tempting to go after `find_by_hash` again, because it's at the top. But this list is sorted by
**exclusive** time. Sort it by **inclusive** time instead:

```sh
gprofng display text -name short -metrics i.%totalcpu:e.%totalcpu:name \
        -sort i.totalcpu -functions v1.er
```

```text
Incl. Total    Excl. Total     Name
  sec.      %    sec.      %
14.600  99.32   0.      0.     main
 9.400  63.95   0.300   2.04   parse_with_stream
 5.100  34.69   4.200  28.57   find_by_hash
 3.100  21.09   0.600   4.08   std::istream::_M_extract<long>
```

<img src="{{ '/assets/img/content/profiling/inclusive.svg' | relative_url }}" alt="Inclusive and exclusive share of each function in version 1. report_with_hash 99 and 0 percent, parse_with_stream 64 and 2, reading the number 21 and 4, setting up the stream 12 and 1, getline 7 and 4, find_by_hash 35 and 29. The cost of parse_with_stream is spread over many library functions" style="width:100%; max-width:760px;" />

**Parsing is 64% of the time**, and its own line said 2%. It creates a `std::istringstream` for every
line, and the cost is spread over dozens of small library functions: locales, buffers, `malloc`. No
single one stands out. `-calltree` shows the same thing as a tree, with each function under its caller.

The fix is to parse without a stream:

```cpp
Sale parse_with_from_chars(const std::string& line) {
  const std::size_t comma = line.find(',');
  Sale sale{line.substr(0, comma)};
  std::from_chars(line.data() + comma + 1, line.data() + line.size(), sale.amount);
  return sale;
}
```

**83 ms becomes 28 ms.** The profile had predicted it: 64% of 83 ms is 53 ms, and the change saved 55.

| version | what changed | time | speed-up |
|---|---|---|---|
| 0 | | 2,068 ms | |
| 1 | hash map instead of a scan | 83 ms | 25x |
| 2 | `from_chars` instead of a stream | 28 ms | 3x |

*Time for one report, so lower is better: the fastest of seven runs, without the profiler.
[How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

Note the order. In version 0 the stream was under 2% of the time. Fixing it first would have saved about
1.5% of the run, and it would have looked like a waste of time. **Fix the biggest thing, then profile
again**, because the list changes.

## When to stop

In version 2, `find_by_hash` is 87% inclusive: hashing the name, following a pointer to the entry and
comparing the name once. It could be faster with a flat hash map or integer ids. Whether that's worth doing
depends on the program: if the report runs once a day, 28 ms is done.

## Counting instead of timing

A sampling profiler estimates how **long** code runs. Sometimes the question is how **often**. Take a
common one: is it worth replacing `v.at(i)`, which checks the index, with `v[i]`, which doesn't?

```cpp
long sum_at(const std::vector<int>& v) {      // v has 4,096 elements
  long total = 0;
  for (std::size_t i = 0; i < v.size(); ++i) {
    total += v.at(i);
  }
  return total;
}
```

Two counts help, and they're easy to mix up:

- A **basic block** is a run of instructions with no jump in or out of the middle, so once it starts, all
  of it executes. The **block count** is how many times that happened.
- The **instruction count** is the total number of instructions executed: each block's count times its
  size, added up.

GCC's coverage tool, `gcov`, gives the block counts. The program has to be built for it:

```sh
g++ -std=c++20 -O0 --coverage -Icommon performance/profiling/at_vs_index.cpp -o at_vs_index
./at_vs_index count
gcov -a at_vs_index.gcda      # -a: every basic block
```

This writes `at_vs_index.cpp.gcov`, with a count in front of every line and block:

```text
     4097:   24:  for (std::size_t i = 0; i < v.size(); ++i) {
        1:   24-block  0
     4097:   24-block  1
     4096:   25:    total += v.at(i);
     4096:   25-block  0
```

Callgrind, a tool in Valgrind, counts instructions, and it works on the optimized build:

```sh
g++ -std=c++20 -O2 -g -Icommon performance/profiling/at_vs_index.cpp -o at_vs_index
valgrind --tool=callgrind --callgrind-out-file=cg.out ./at_vs_index count
callgrind_annotate --auto=yes cg.out
```

It reports 20,488 instructions for `sum_at`. The loop body is one block of five instructions:

```text
movslq (%rsi,%rax,4),%rcx      # read the element
add    $0x1,%rax               # ++i
add    %rcx,%rdx               # total += ...
cmp    %rdi,%rax               # i < v.size() ?
jb     ...                     # yes: again
```

4,096 times 5 is 20,480, and the other 8 are before and after the loop. There's **no index check** in that
block: `i < v.size()` already proves the index is valid, so GCC removed it. `v[i]` gives exactly the same
count. When the indices come from another array, the compiler can't know, and the check stays:

| `-O2`, GCC 13 | instructions per element | time per element |
|---|---|---|
| in order, `v[i]` | 5 | 0.30 ns |
| in order, `v.at(i)` | 5 | 0.30 ns |
| indices from an array, `v[i]` | 6 | 0.30 ns |
| indices from an array, `v.at(i)` | 8 | 0.31 ns |

*Lower is better. Times are the median of three runs. [How it's measured]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}).*

Two more instructions, and almost no more time: the check always passes, so the CPU predicts it
correctly and runs ahead. **Counts aren't time.** The reverse happens too, when a single load that misses
the cache takes as long as hundreds of instructions.

So keep `at()` unless a profile points at that line *and* a measurement shows that `[]` is faster.

(gprofng doesn't count blocks. Its ancestor, `collect`, had a `-c` option for that on some systems, and
gprofng 2.42 doesn't accept it.)

## Words you'll meet in a profiler

**Time**

| term | meaning |
|---|---|
| exclusive, or *self* | time in the function's own code |
| inclusive, or *total* | exclusive, plus everything the function calls |
| attributed | the part of a function's time that belongs to one caller or callee |
| CPU time | time spent running, added up over all threads: four busy threads use 4 s every second |
| wall-clock, or *elapsed* | time as a clock on the wall shows it, waiting included |
| user and system | CPU time in your code and libraries, and in the kernel on your behalf |

**How the data is collected**

| term | meaning |
|---|---|
| sampling | looking at the program at regular intervals: little overhead, but an estimate |
| instrumentation | adding code that counts or times things: exact counts, but slower |
| overhead | how much the profiler itself slows the program down |
| call stack | the chain of callers at one moment, from `main` to the running function |

**How it's shown**

| term | meaning |
|---|---|
| hot spot, hot path | the function, or the chain of calls, where most of the time goes |
| call tree, or *top-down* | starts at `main` and shows where the time went below it |
| callers, or *bottom-up* | starts at a hot function and shows who called it |
| flame graph | the call tree as a picture: the wider the box, the more inclusive time |

**What the hardware reports**

| term | meaning |
|---|---|
| IPC | instructions per cycle: a low value often means the CPU is waiting for memory |
| CPI | cycles per instruction, the same thing upside down |
| cache miss | the data wasn't in the cache ([cache locality]({{ '/blog/cpp-topics/performance/cache-locality' | relative_url }})) |
| branch misprediction | the CPU guessed the wrong way and threw work away ([an example]({{ '/blog/cpp-topics/performance/virtual-functions' | relative_url }})) |

In this post, `parse_with_stream` had 2% exclusive and 64% inclusive time, and `find_by_scan` was the hot
spot of version 0.

## The same loop in other tools

| | gprofng | `perf` |
|---|---|---|
| record | `gprofng collect app -o x.er ./app` | `perf record --call-graph dwarf ./app` |
| functions, exclusive | `gprofng display text -functions x.er` | `perf report --no-children` |
| functions, inclusive | add `-sort i.totalcpu` | `perf report --children` |
| hot lines | `-source <function>` or `-lines` | `perf annotate` |
| cache misses, mispredictions | `collect app -h <counter>` | `perf stat -e ...` |

VTune's *Hotspots* and the *Time Profiler* in Xcode's Instruments ask the same questions in a window.
The names differ ("self" and "total" are common ones), and the meaning is the same.

Three more gprofng options that are useful from the start:

- `-compare on v0.er v2.er` shows two experiments side by side.
- `collect app -H on` records every allocation, and `display text -heap` lists where they come from.
- `collect app -h` without a counter lists the hardware counters the machine offers. Virtual
  machines often have none, including the one used here.

## Pitfalls

1. **Too few samples.** A run of half a second tells you nothing. Repeat the work until it takes several
   seconds.
2. **Reading only the exclusive list.** It finds hot loops. It misses a cost that's spread over many small
   calls.
3. **Ignoring the warnings.** gprofng prints a collector warning in `-header` when samples may be
   missing. With the default interval on this VM it recorded 0.24 s of a 2.4 s run.
4. **CPU time isn't all time.** This profile counts time spent running. A program that waits for a lock, a
   disk or the network looks idle in it.
5. **Inlined functions disappear** into their callers. If a function you expect is missing, look at the
   source lines of its caller.

## Related

On this blog:

- [Measuring performance]({{ '/blog/cpp-topics/performance/measuring' | relative_url }}): once you know the slow part, how to time it
- [Cache locality]({{ '/blog/cpp-topics/performance/cache-locality' | relative_url }}): why code with few instructions can still be slow
- [The cost of virtual functions]({{ '/blog/cpp-topics/performance/virtual-functions' | relative_url }}): what a mispredicted call costs
- [alignas and false sharing]({{ '/blog/cpp-topics/alignas-false-sharing' | relative_url }}): two threads slowing each other down without sharing any data

Elsewhere:

- The [gprofng manual](https://sourceware.org/binutils/docs/gprofng.html), which starts with a tutorial
- The [Callgrind manual](https://valgrind.org/docs/manual/cl-manual.html) and
  [gcov's options](https://gcc.gnu.org/onlinedocs/gcc/Invoking-Gcov.html)
- [Flame graphs](https://brendangregg.com/flamegraphs.html), explained by their inventor, Brendan Gregg

## Quick review

**What does a sampling profiler do?** It interrupts the program at regular intervals and records the
running function and its callers. The share of samples is an estimate of the share of time.

**What's the difference between exclusive and inclusive time?** Exclusive is the function's own code.
Inclusive adds everything it calls. Sort by exclusive to find hot loops, and by inclusive to find
expensive operations made of many small calls.

**A profile is flat: nothing is above 5%. What now?** Sort by inclusive time and look at the callers. The
cost may be one operation spread over many functions, as with `istringstream` here.

**What's the difference between a block count and an instruction count?** A block count is how often a
stretch of code ran. An instruction count is how many instructions that adds up to: the count times
the size of the block. Neither is time.

**Which optimization level should you profile?** The one you ship, plus `-g`: `-O2` or `-O3`,
whichever your release build uses. `-O0` measures work that the optimizer would have removed, and it
can put the wrong function at the top. The debug information doesn't change the generated code.

**How do you know a fix worked?** Change one thing, time the program again without the profiler, and compare
with what the profile predicted.

**Your program is slow, but the CPU profile is almost empty. Why?** It's probably waiting: for locks, I/O,
sleeps, or another process. Look at wall-clock time or blocking calls instead.

## Key points

- Profile before you optimize: record, find, fix one thing, record again.
- Exclusive finds hot code, inclusive finds hot operations. Look at both.
- `parse_with_stream` showed 2% exclusive and 64% inclusive.
- 2,068 ms to 28 ms with two small changes, each chosen by the profile.
- Collect enough samples, and read the warnings.
- Counts tell you how often, not how long: `at()` ran two more instructions per element in almost the
  same time.

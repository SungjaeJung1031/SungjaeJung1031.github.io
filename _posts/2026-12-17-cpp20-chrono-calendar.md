---
layout: post
topic: modern-cpp
std: "C++20"
order: 9
title: "C++20 chrono calendars and time zones: dates that can't lie to you"
nav_title: "chrono calendars and time zones"
date: 2026-12-17 19:50:00 +0900
blurb: "year_month_day vs sys_days, why January 31 plus one month isn't a date, one instant in two time zones, the DST times that don't exist or happen twice, and leap seconds."
permalink: /blog/cpp-topics/modern-cpp/chrono-calendar
---

Before C++20, `<chrono>` had durations and clocks, and anything involving a **date** meant
`std::tm`, `mktime`, `localtime` (not thread-safe) and the `TZ` environment variable. C++20 adds
calendar types, the IANA time zone database and formatting through
[`std::format`](/blog/cpp-topics/modern-cpp/format). It's based on Howard Hinnant's `date`
library, and its design has one theme: **make the ambiguous cases impossible to ignore.**

The examples are in [cpp-std-examples](https://github.com/SungjaeJung1031/cpp-std-examples) under
`cpp20/chrono_calendar/`. Everything below runs on GCC 13 and Clang 18 (libstdc++ 13 reads the
system's tzdata, version 2026e on this machine).

## Building dates

Dates are built with `operator/` and literals, and they're `constexpr`:

```cpp
using namespace std::chrono;

constexpr year_month_day d = 2026y / December / 17;
static_assert(d.ok());
static_assert(!(2026y / February / 29).ok());   // not a leap year
static_assert((2024y / February / 29).ok());
static_assert(year_month_day{2026y / February / last}.day() == 28d);

// "the 4th Thursday of November"
year_month_day{2026y / November / Thursday[4]};  // 2026-11-26
```

`year_month_day` is a set of **fields**. It can hold `2026-02-31`, and `ok()` tells you whether
it's a real date.

## Two kinds of date: fields and days

For arithmetic, convert to `sys_days`: a count of days since 1970-01-01. Day differences and
weekdays come from there:

```cpp
constexpr sys_days sd = d;
static_assert(weekday{sd} == Thursday);
static_assert((sys_days{2027y / January / 1} - sd).count() == 15);
std::format("{}", sd + days{100});   // "2027-03-27"
```

Month arithmetic, on the other hand, works on the fields:

```cpp
constexpr year_month_day feb31 = 2026y / January / 31 + months{1};
static_assert(!feb31.ok());                                 // 2026-02-31: not a date

year_month_day{sys_days{feb31}};                            // 2026-03-03  overflow
year_month_day{feb31.year() / feb31.month() / last};        // 2026-02-28  clamp
```

<img src="{{ '/assets/img/content/chrono/months.svg' | relative_url }}" alt="January 31 plus one month gives the invalid field date February 31. Converting to sys_days overflows to March 3; replacing the day with last clamps to February 28" style="width:100%; max-width:760px;" />

"One month after January 31" has no single right answer. A billing system usually wants February
28; "add 30 days" wants March 2. Libraries that pick silently cause bugs at month ends. chrono
gives you an invalid date and two explicit ways out.

## Time zones: one instant, many names

The second distinction is between an **instant** and a **wall-clock reading**:

- `sys_time<Duration>`: an instant on the UTC timeline. `sys_days` is one with day precision.
- `local_time<Duration>`: a reading like "18:00" with no zone. Not an instant yet.
- `zoned_time`: a `sys_time` paired with a `time_zone`.

```cpp
const zoned_time seoul{"Asia/Seoul", sys_days{d} + 9h};   // 09:00 UTC
const zoned_time new_york{"America/New_York", seoul};      // same instant

std::format("{:%F %R %Z}", seoul);     // "2026-12-17 18:00 KST"
std::format("{:%F %R %Z}", new_york);  // "2026-12-17 04:00 EST"
seoul.get_sys_time() == new_york.get_sys_time();   // true
```

<img src="{{ '/assets/img/content/chrono/zones.svg' | relative_url }}" alt="One point t on the UTC timeline at 09:00 UTC, shown as 18:00 KST through a Seoul zoned_time and 04:00 EST through a New York zoned_time" style="width:100%; max-width:760px;" />

The rule that avoids most time bugs: **store and compute in `sys_time`; convert to `zoned_time`
only to show it to a person.**

## DST: times that don't exist, and times that happen twice

Converting a **local** time to an instant is where daylight saving time bites. In New York on March
8, 2026, clocks jump from 02:00 to 03:00, so 02:30 never happens. On November 1 they fall back
from 02:00 to 01:00, so 01:30 happens twice.

<img src="{{ '/assets/img/content/chrono/dst.svg' | relative_url }}" alt="On March 8 the local hour from 02:00 to 02:59 is missing; on November 1 local 01:30 happens twice, first as EDT and then as EST" style="width:100%; max-width:760px;" />

chrono refuses to guess:

```cpp
const auto gap = local_days{2026y / March / 8} + 2h + 30min;
zoned_time z{"America/New_York", gap};    // throws nonexistent_local_time

const auto twice = local_days{2026y / November / 1} + 1h + 30min;
zoned_time z{"America/New_York", twice};  // throws ambiguous_local_time
```

The exception message even explains the situation (from libstdc++):

```text
2026-11-01 01:30:00 is ambiguous.  It could be
2026-11-01 01:30:00 EDT == 2026-11-01 05:30:00 UTC or
2026-11-01 01:30:00 EST == 2026-11-01 06:30:00 UTC
```

When you know what you want, say so with `choose`:

```cpp
zoned_time first {"America/New_York", twice, choose::earliest};   // 01:30:00 EDT
zoned_time second{"America/New_York", twice, choose::latest};     // 01:30:00 EST
second.get_sys_time() - first.get_sys_time() == 1h;               // true
```

A job scheduled "every day at 02:30 local time" needs a rule for those two days. With chrono, the
rule has to be written down.

## Formatting durations and dates

Durations and time points go through `std::format` with `strftime`-style `%` fields:

```cpp
std::format("{}", 1500ms);           // "1500ms"
std::format("{:%T}", 3725s);         // "01:02:05"
std::format("{:%d %b %Y}", sd);      // "17 Dec 2026"
```

## Leap seconds

`system_clock` (and so `sys_time`) pretends leap seconds don't exist, which is what Unix time
does. C++20 adds `utc_clock`, which counts them:

```cpp
const auto u = clock_cast<utc_clock>(sys_days{d});
get_leap_second_info(u).elapsed == 27s;   // true: 27 leap seconds since 1972
```

Most programs should ignore this and use `system_clock`. It matters for astronomy, satellite
navigation and some financial timestamp rules, and now there's a standard way to handle it.

## Pitfalls

1. Month and year arithmetic can produce invalid dates. Check `ok()`, then overflow through
   `sys_days` or clamp with `/last`.
2. Local times can be nonexistent or ambiguous; `zoned_time` throws unless you pass a `choose`.
3. The time zone database is read from the OS at run time. A minimal container without tzdata
   throws from `get_tzdb()`.
4. Use `steady_clock`, not `system_clock`, to measure elapsed time; the system clock can jump.

## Common questions

**`year_month_day` vs `sys_days`?** `year_month_day` holds fields and can be invalid (January 31
plus one month gives February 31). `sys_days` is a count of days and always valid. Do arithmetic
on `sys_days`; convert to fields to display or check.

**`sys_time` vs `local_time` vs `zoned_time`?** `sys_time` is an instant (UTC-based).
`local_time` is a wall-clock reading with no time zone. `zoned_time` pairs an instant with a
zone, so it can show both.

**What happens to times that don't exist or happen twice?** In a DST gap (spring forward) the
local time doesn't exist; in an overlap (fall back) it happens twice. Converting such a
`local_time` throws unless you pass `choose::earliest` or `choose::latest`.

**Why use `steady_clock` for measuring durations?** `system_clock` can jump (NTP, manual changes).
`steady_clock` only goes forward.

## Key points

- `year_month_day` holds fields (may be invalid); `sys_days` holds a day count (always valid).
  Do day arithmetic on `sys_days`.
- `sys_time` is an instant, `local_time` is a wall-clock reading, `zoned_time` is both.
- DST gaps and overlaps are exceptions unless you choose explicitly.
- Formatting goes through `std::format`, and `utc_clock` exists if you need leap seconds.

Next in this group: `std::source_location`, which puts `std::format` and the file and line of the
caller together in a small logging function.

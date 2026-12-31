---
layout: post
topic: circuit-simulation
order: 2
title: "Reading a netlist: from text to a circuit"
nav_title: "Reading a netlist"
date: 2026-12-31 20:10:00 +0900
blurb: "A parser for SPICE netlists in C++20: units, continued lines, subcircuits and useful error messages. With an editor that draws the circuit while you type, and the traps that a format from the 1970s has kept."
permalink: /blog/scientific-computing/netlist-parsing
---

A circuit simulator doesn't start with a drawing. It starts with a text, the **netlist**: one line for each part, saying what it is, where it's connected and how large it is. The format comes from SPICE, and is about 50 years old. Change something on the left:

<div class="netlist-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/netlist-parsing/demo.png' | relative_url }}" alt="Left, a netlist with a source, a resistor and a capacitor. Right, the circuit drawn from it. Below, a table of the elements with their nodes and values" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/netlist.js' | relative_url }}" defer></script>

This post builds the program that reads such a text. It's the first part of a small circuit simulator in C++20, and the code is in [circuit-simulation](https://github.com/SungjaeJung1031/circuit-simulation). (The demo above is the same parser in JavaScript.) The [last post](/blog/scientific-computing/chip-simulation) shows where circuit simulation belongs in the making of a chip.

## The format

```text
a low-pass filter
V1 in  0   SIN(2 1 1k)
R1 in  out 4.7k
C1 out 0   10nF
.tran 1u 5m
.end
```

1. The first letter says what a part is: `R` a resistor, `C` a capacitor, `L` an inductor, `V` and `I` sources of voltage and current, `D` a diode, `M` a MOS transistor.
2. Then come the **nodes**. A node is a place where parts are connected, all of it at the same voltage. The names are free. If two parts name the same node, they are connected. That's all there is to wiring.
3. Node `0` is **ground**, the zero from which all voltages are measured.
4. Lines with a dot are commands for the simulator. `.tran 1u 5m` means: go through 5 milliseconds.

`SIN(2 1 1k)` is a voltage that swings around 2 V, by 1 V up and down, 1,000 times per second. In the example **Subcircuit**, there is also a `PULSE(1 0 2u 10n 10n 9u 20u)`: it begins at 1 V, goes to 0 V after 2 µs, takes 10 ns to fall and 10 ns to rise again, stays down for 9 µs, and repeats every 20 µs.

A transistor needs more than one number. This is the example **MOSFET** in the demo:

```text
an amplifier with one transistor
Vin in  0   SIN(2 0.1 1k)
Vdd vdd 0   5
Rd  vdd out 5k
M1  out in  0 0 nch W=10u L=1u
.model nch nmos (vto=1 kp=100u
+ lambda=0.02)
.tran 5u 2m
.end
```

1. `M1` has four nodes, always in this order: **drain**, **gate**, **source** and **body**. The voltage at the gate controls the current from drain to source. The body is the silicon below, here connected to ground.
2. `nch` is a name for a kind of transistor. The line `.model nch` describes it once, and any number of transistors can use it. `nmos` conducts if the gate is high, `pmos` if it's low.
3. `W` and `L`, the width and length, belong to this one transistor. Twice as wide means twice the current.
4. `vto` is the gate voltage at which it begins to conduct. `kp` says how strongly, and `lambda` how much the drain voltage still adds.
5. The line with `+` belongs to the one before.

That looks easy. But the format has kept some habits from its early years:

| trap | |
|---|---|
| **The first line is always the title** | If you forget it, your first part is silently gone. |
| **`M` is milli, not mega** | Upper and lower case are the same, so `1M` is 0.001. A million is `1MEG`. |
| **Letters after the prefix mean nothing** | `10uF`, `10u` and `10uVolt` are the same number. And `1F` isn't one farad, but one femto: 0.000000000000001. |
| **`+` continues the line before** | Even if there's a comment in between. |

The first two have cost many people many hours. In the demo, the example **Three mistakes** has three lines that are wrong, marked in red, and says below why. One of them also has the `M`.

## In three steps

<img src="{{ '/assets/img/content/netlist-parsing/steps.svg' | relative_url }}" alt="Three boxes: lines with the continued line joined and the comment removed, then words in lower case, then elements with node numbers and plain values" style="width:100%; max-width:760px;" />

### Lines and words

The first step joins continued lines, removes comments, and makes everything lower case. Each line keeps its number in the file, for messages:

```cpp
struct Line {
  std::size_t number;  // in the file, for messages
  std::string text;    // joined, in lower case, without comments
};
```

Then each line is cut into words. Brackets and commas only separate, so `SIN(2 1 1k)` and `SIN 2 1 1k` are the same:

```cpp
std::vector<std::string> words(std::string_view text) {
  std::vector<std::string> out;
  bool open = false;  // is the last word still growing?
  for (const char c : text) {
    if (c == '=') {
      out.emplace_back("=");
      open = false;
    } else if (c == ' ' || c == '\t' || c == '(' || c == ')' || c == ',') {
      open = false;
    } else {
      if (!open) out.emplace_back();
      out.back() += c;
      open = true;
    }
  }
  return out;
}
```

`=` becomes a word of its own. So `w=2u`, `w =2u` and `w = 2u` all give the same three words.

### Numbers with units

```cpp
bool read_number(std::string_view word, double& value) {
  if (word.starts_with('+')) word.remove_prefix(1);
  const char* end = word.data() + word.size();
  const auto [stop, error] = std::from_chars(word.data(), end, value);
  if (error != std::errc{}) return false;
  const std::string_view rest(stop, static_cast<std::size_t>(end - stop));
  for (const char c : rest)
    if (!std::isalpha(static_cast<unsigned char>(c))) return false;
  if (rest.empty()) return true;
  if (rest.starts_with("meg")) return value *= 1e6, true;  // before 'm'!
  if (rest.starts_with("mil")) return value *= 25.4e-6, true;
  switch (rest[0]) {
    case 't': value *= 1e12; break;
    case 'g': value *= 1e9; break;
    case 'k': value *= 1e3; break;
    case 'm': value *= 1e-3; break;
    case 'u': value *= 1e-6; break;
    case 'n': value *= 1e-9; break;
    case 'p': value *= 1e-12; break;
    case 'f': value *= 1e-15; break;
    default: break;  // "5v", "100ohm"
  }
  return true;
}
```

1. `std::from_chars` reads the number and says where it stopped. What's left is the unit. ([More about it](/blog/scientific-computing/mesh-to-pixels) in the post on reading a mesh.)
2. `meg` has to be tested before `m`. `mil` is a thousandth of an inch, which is still used for circuit boards.
3. The loop allows only letters after the number. Many people write `1k5` for 1,500, as it's printed on some parts. Some programs read that as 1,000 and say nothing. This one refuses.

### Elements and nodes

The result is a list of elements. Nodes are no longer names, but numbers, since they will become the rows of a matrix in the next post:

```cpp
struct Element {
  char kind = 0;                   // r c l v i d m
  std::string name;                // "r1", or "x3.r1" from inside a subcircuit
  std::vector<std::size_t> nodes;  // places in Circuit::nodes; 0 is ground
  double value = 0;                // of r, c and l
  std::size_t line = 0;
};

struct Circuit {
  std::vector<std::string> nodes{"0"};
  std::vector<Element> elements;

  std::size_t node(const std::string& name) {
    if (name == "0" || name == "gnd") return 0;
    const auto [place, fresh] = places_.try_emplace(name, nodes.size());
    if (fresh) nodes.push_back(name);
    return place->second;
  }

 private:
  std::unordered_map<std::string, std::size_t> places_;
};
```

`try_emplace` puts the name into the table with the next free number, but only if it isn't there yet. Either way, `place` points to its entry. (The version in the repo has more fields, for sources, models and parameters.)

Why a hash table, and not simply a search through the list of names? I read a long chain of resistors and capacitors, and measured both. Less is better:

| elements | whole parser | names with a table | names with a list |
|---:|---:|---:|---:|
| 1,000 | 0.4 ms | 0.04 ms | 0.7 ms |
| 10,000 | 5.7 ms | 0.5 ms | 62 ms |
| 100,000 | 92 ms | 10 ms | **6.6 s** |
| 1,000,000 | 1.7 s | 0.25 s | not tried |

With the list, ten times more elements take a hundred times longer, as each name is compared with all others. For a small circuit, nobody would notice. That's how such things get into programs.

## Subcircuits: a circuit inside a circuit

The adder of the last post has 42 gates, but only two kinds of them. So a part of a circuit can be described once, and used again:

```text
.subckt piece a b
R1 a m 1k
C1 m 0 1n
R2 m b 1k
.ends
X1 in n1  piece
X2 n1 out piece
```

`a` and `b` are the **ports**, the nodes that are visible from outside. `m` is a node inside. For each `X`, the lines inside are placed once more. This is called **flattening**. From the two `X` lines, my parser makes these six:

```text
r_x1.r1 in   x1.m 1000
c_x1.c1 x1.m 0    1e-09
r_x1.r2 x1.m n1   1000
r_x2.r1 n1   x2.m 1000
c_x2.c1 x2.m 0    1e-09
r_x2.r2 x2.m out  1000
```

There are no `X` and no `.subckt` any more, just resistors and capacitors. (In the list of elements, the first one is called `x1.r1`. When it's written as a netlist, it needs `r_` in front, because the first letter says what a part is.)

All the work is in the names. This is what happened to them:

| inside `piece` | in the first copy, `X1` | in the second copy, `X2` | the rule |
|---|---|---|---|
| `a` (port) | `in` | `n1` | a port takes the name of the node outside |
| `b` (port) | `n1` | `out` | the same |
| `m` | `x1.m` | `x2.m` | a node inside gets the name of the copy in front |
| `0` | `0` | `0` | ground is the same everywhere |

Both copies have an `m`, but they are two different places. If both were simply called `m`, the copies would be connected there, and the circuit would be another one. And `n1` appears in both, as it should: that's where the first piece ends and the second begins. Choose **Subcircuit** in the demo to see the result as a drawing.

In code, the rules are only a few lines:

```cpp
const auto node = [&](const std::string& name) {
  if (name == "0" || name == "gnd") return std::size_t{0};
  const auto port = ports.find(name);
  return circuit.node(port != ports.end() ? port->second : prefix + name);
};
```

`ports` says what each port is connected to, and `prefix` is `x2.`, or `x2.x1.` if a subcircuit contains another one. The function that places lines simply calls itself for an `X`, with new `ports` and a longer `prefix`. If a subcircuit contains itself, that would never end, so it stops with a message after 100 levels.

Real parsers often keep the hierarchy, because a million equal cells then need to be stored only once. For this simulator, the flat list is simpler.

## Messages that help

A good part of the work goes into what happens if the text is wrong. Each of these is tested. (The C++ parser stops at the first mistake. The demo goes on and collects them all, like a compiler.)

```text
line 3: not a number: '1k5'
line 4: 'r1' is already in line 3
line 5: 's' has 2 ports, not 1
line 2: .subckt without .ends
```

Then there are circuits that are written correctly, but can't be simulated. Take a node between two capacitors. No direct current can flow there, so its voltage could be anything. In the matrix, its row will be empty, and the equations have no unique solution. The [next post](/blog/scientific-computing/stamping) shows that with the third mistake of the demo. It's better to find it now.

The question is: which nodes are connected to ground by parts that let a direct current through? A **union-find** answers it. At first, each node is a group of its own. Each such part joins two groups:

```cpp
std::vector<std::size_t> group(circuit.nodes.size());
std::iota(group.begin(), group.end(), std::size_t{0});  // 0, 1, 2, ...
const auto root = [&](std::size_t i) {
  while (group[i] != i) i = group[i] = group[group[i]];
  return i;
};
for (const Element& e : circuit.elements)
  if (e.kind != 'c' && e.kind != 'i')  // these two let no direct current through
    group[root(e.nodes[0])] = root(e.nodes[1]);
```

`root` follows the chain to the one member that stands for the whole group. On the way, it shortens the chain, so the next search is faster. In the end, every node must have the same root as ground. (For a transistor, drain and source are joined, but not the gate, which is isolated.)

## Does it read the same as others?

My tests only prove that the parser does what I think is right. A better question is whether it agrees with a program that has read netlists for decades. So I took the adder from the last post, with its 42 subcircuits and 132 transistors. My parser read it, flattened it, and wrote it as a new netlist without any subcircuit. Then ngspice simulated both.

All voltages at all 464 points in time were the same, up to 0.00000000000001 V.

## Quick review

**What is a netlist?** A text with one line for each part: its kind, its name, the nodes that it's connected to, and its value.

**What is a node?** A place in a circuit where parts are connected, and which has a single voltage. Node 0 is ground.

**Why does `1M` surprise people?** SPICE doesn't distinguish upper and lower case, so `M` is milli. Mega is `MEG`.

**What does flattening mean?** Replacing each use of a subcircuit by its contents. Ports take the names from outside, and all other nodes get a name of their own.

**Why check for a path to ground?** Without one, the voltage of a node isn't determined, and the equations have no unique solution.

## Key points

- Keep the line number from the beginning. A message without it is worth little.
- Refuse what's unclear, such as `1k5`, instead of guessing.
- A search through a list is fast for 1,000 names, and hopeless for 100,000.
- Compare with an independent program. It doesn't share your misunderstandings.

## References

- L. W. Nagel and D. O. Pederson, [SPICE (Simulation Program with Integrated Circuit Emphasis)](http://www2.eecs.berkeley.edu/Pubs/TechRpts/1973/22871.html), UC Berkeley, Memorandum ERL-M382, 1973. Where the format comes from.
- H. Vogt, G. Atkinson, D. Warning and P. Nenzi, [Ngspice User's Manual](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml). The format as it is read today, with all kinds of elements.

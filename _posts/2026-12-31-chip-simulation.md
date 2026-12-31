---
layout: post
topic: circuit-simulation
order: 1
title: "How a chip is simulated before it exists"
nav_title: "The map: how a chip is simulated"
date: 2026-12-31 19:30:00 +0900
blurb: "From one line of Verilog to gates, transistors and wires, with open source tools. What digital, circuit and mixed-signal simulators do, why one is 180 times faster than the other, and why both are needed."
permalink: /blog/scientific-computing/chip-simulation
---

Making a chip takes months and costs a lot of money. If there's a mistake in it, nobody can go in with a soldering iron. So a chip is simulated first, again and again, and in more than one way.

Here is the same small circuit in two of them. It adds two numbers of 4 bits. Orange is a digital simulation, blue one that calculates every transistor:

<div class="adder-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/chip-simulation/adder.png' | relative_url }}" alt="Five output bits over 640 picoseconds. The digital curves jump between 0 and 1, the curves of the transistor simulation bend smoothly from one to the other at nearly the same times" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/adder.js' | relative_url }}" defer></script>

It has just gone from 15 + 0 to 15 + 1, which takes the longest: the carry has to pass through all four bits. Click on the bits of a and b to try others. A picosecond (ps) is a millionth of a millionth of a second. The numbers below the chart tell what each simulator had to do for it. The digital one handled 20 events. The other calculated 66 voltages, 6,400 times.

This post is the map for a series on circuit simulation. It follows this adder from one line of text to transistors and wires, and shows who simulates what on the way. All of it runs with open source tools. The script is in [circuit-simulation](https://github.com/SungjaeJung1031/circuit-simulation).

## The way to a chip

<img src="{{ '/assets/img/content/chip-simulation/flow.svg' | relative_url }}" alt="Verilog, gates, place and route, layout and factory in a row. IP enters at the gates and at place and route. Digital simulation checks Verilog and gates, circuit simulation checks the placed cells and the layout. Delays go back to the digital simulation" style="width:100%; max-width:760px;" />

### 1. Verilog: what it does

Digital circuits are written as text, in a **hardware description language**. The best known is **Verilog**, which today is part of SystemVerilog. This is the whole adder:

```verilog
module adder(input [3:0] a, input [3:0] b, output [4:0] sum);
  assign sum = a + b;
endmodule
```

It looks like a program, but nothing here runs line by line. It describes a thing that exists all the time: whenever `a` or `b` changes, `sum` follows. `[3:0]` means four wires, numbered 3 to 0.

### 2. Gates: which parts

**Synthesis** turns the text into gates. A **gate** is a small circuit with a simple rule. A NAND, for example, gives 0 only if both inputs are 1. The open source program Yosys made this of the line above: 24 NAND gates and 18 inverters, 42 in all.

They aren't drawn anew each time. They come from a library of finished **standard cells**, and each cell has its layout, and tables with its delays.

### 3. Place and route: where

Each cell gets a place on the chip (**placement**), and the wires between them get their way (**routing**), in several layers on top of each other. For millions of cells, that's a huge puzzle, and it decides a lot. Long wires are slow.

A wire in a drawing is just a line. A real one has a resistance, and a capacitance to everything around it. Nobody asked for them, so they are called **parasitics**. After this step, they are calculated from the layout (**extraction**), and go back into the simulation. Press **Add the wires** in the demo. With a modest capacitance on each wire, the transistors need half as long again. The digital simulation knows nothing about it, and is now wrong. It needs new delays.

### IP: parts that others have made

Hardly anyone designs a whole chip alone. Processor cores, memories, clock generators or USB connections are bought as finished blocks. They are called **IP**, for *intellectual property*, because what you buy isn't a thing but the right to use a design. There are two kinds:

- **Soft IP** is text, such as Verilog. It goes through synthesis and place and route like your own, and fits any process.
- **Hard IP** is a finished layout. It's made for one process and can't be changed, but its speed is known. Most analog blocks are sold this way.

For simulation, IP comes with models: one that behaves like the block, and one that knows its delays. The inside often stays secret. The standard cells from above are IP too, the smallest there is.

## Two simulators, two ways through time

### Digital: only what changes

A digital simulator knows 0 and 1, and two more values: X for unknown and Z for not connected. It keeps a list of coming events, sorted by time. It takes the first one, changes the wire, and asks the gates behind it. If their output changes, that's a new event, later by the delay of the gate. In between, there's nothing to do. This is called **event-driven** simulation.

### Circuit: every voltage

A **circuit simulator** has no gates. It knows transistors, resistors and capacitors, each with a formula for its current. For every point in time, it looks for the voltages at which all currents fit together, and then takes a small step forward. The first widely used one was **SPICE**, from Berkeley, in the 1970s. Most later ones understand its language:

- **ngspice** continues the original, as open source. I used it here.
- **Xyce** from Sandia National Laboratories was written from scratch in C++, for large parallel computers. It's open source as well.
- **HSPICE** is one of the best known commercial ones.

So Verilog and HSPICE aren't two of a kind, though they are often named in one breath. Verilog is a language for describing circuits, and HSPICE a program that calculates them.

### The same adder in both

I turned the 42 gates into a list of 132 transistors, and gave both simulators the same 1,000 additions:

| | digital (Icarus Verilog) | circuit (ngspice) |
|---|---:|---:|
| what it calculates | 18,504 events | 85 equations at 42,491 points in time |
| time (less is better) | **0.023 s** | 4.2 s |
| the slowest bit of 15 + 1 | 325 ps | 331 ps |

Both got all sums right. The digital simulation is 180 times faster, and even its timing is off by only 2%.

But there's a catch. Where did the digital simulator get its delays? From ngspice. I simulated each kind of gate alone, with one, two and three gates behind it, and wrote the times into a small table. That's how real cell libraries are made, only with far more care, and tables for many temperatures and voltages.

At first, I measured the gates with an input that was too sharp. The digital result was then 242 ps instead of 331. A real input comes from another gate, and rises slowly. The table is only as good as the situation that it was measured in.

That's how the work is divided. The expensive simulation is done once for each small part, and the cheap one uses the results a million times. For the timing of a large chip, there isn't even a simulation: a program adds up the delays along all paths, which is called *static timing analysis*.

### What digital doesn't see

Press **5 + 3, then 9 + 9** in the demo, and look at `sum2`. It should stay 0, but goes to 1 for a moment. This is a **glitch**: the inputs of a gate arrive at different times. Both simulators show it.

But 0 and 1 can't show a voltage that gets only halfway up, a supply that sags when many gates switch together, or a signal that disturbs its neighbor. And for an amplifier or a radio, the voltages between 0 and 1 are the whole point.

## Both at once: mixed-signal

Nearly every chip has both kinds. A thermometer chip has an analog sensor and amplifier, a converter in the middle, and digital logic behind it. Is it possible to simulate all of it with transistors? In principle, but the table above shows the price. All digital? Then the sensor is gone.

A **mixed-signal simulator** runs both ways side by side, each for its part. Two languages belong to it:

- **Verilog-A** describes analog parts by formulas between voltage and current. A resistor is one line: `I(p, n) <+ V(p, n) / r;`. Such a model goes into the same equations as a transistor. New transistor models are also often published this way.
- **Verilog-AMS** joins Verilog and Verilog-A in one language, so that a block can have both.

The hard part is where the two meet:

<img src="{{ '/assets/img/content/chip-simulation/mixed.svg' | relative_url }}" alt="Above, a smooth voltage with many points in time. Where it crosses a dashed threshold, an arrow leads down to a digital signal that jumps to 1 at this moment, and back to 0 later" style="width:100%; max-width:760px;" />

1. **From voltage to bit:** if a voltage crosses a threshold, that's an event. But it happens between two steps of the analog side. So the simulator has to find the moment, and place a step just there.
2. **From bit to voltage:** a jump from 0 to 1 becomes a steep but finite ramp. A real jump would mean an infinite current into a capacitor.
3. **One clock for both:** neither side may run ahead of an event that the other one could still send. Otherwise, it has to go back.

A later post builds such a simulator. If even that is too slow, there's a further trick: replace the analog block by a small model that just passes on real numbers. It's no longer exact, but almost as fast as digital.

## All of them on one page

| | what it knows | how it goes through time | good for |
|---|---|---|---|
| **Digital** (Verilog) | 0, 1, X, Z | from event to event | the function, large systems |
| **Circuit** (SPICE) | all voltages and currents | small steps, equations in each | cells, analog blocks, critical paths |
| **Mixed-signal** (Verilog-AMS) | both | both, kept in step | converters, sensors, power supplies |

## Where the series goes from here

The rest is about the row in the middle, and is built from scratch in C++:

1. Reading a [**netlist**](/blog/scientific-computing/netlist-parsing), the text that describes a circuit
2. [**Stamping:**](/blog/scientific-computing/stamping) how each part puts its numbers into one matrix
3. The [**simulation**](/blog/scientific-computing/transient-simulation) itself: steps in time, and how long they may be
4. [**Transistor models**](/blog/scientific-computing/transistor-models), up to the ideas behind BSIM, the model family used by most of the industry
5. [**What is a PLL?**](/blog/scientific-computing/pll) A circuit that is digital and analog at once
6. [**Mixed-signal:**](/blog/scientific-computing/mixed-signal) the digital and the analog side simulated together
7. [**Place and route:**](/blog/scientific-computing/place-and-route) good places for the gates, ways for the wires, and what both do to the speed
8. [**Layout and parasitics:**](/blog/scientific-computing/parasitics) the drawing of a chip, the resistance and capacitance that it brings, and how neighbors disturb each other
9. [**EMIR:**](/blog/scientific-computing/emir) how much voltage is lost on the way to the gates (*IR drop*), and how currents slowly wear out the wires (*electromigration*)
10. **Heat:** a chip warms itself, and that changes how it works. This leads to the airflow over its cooler.

In my ngspice run, three quarters of the time went into the formulas of the transistors, and only 7% into solving the matrix. That's for a tiny circuit. How this changes with size is one of the things to find out.

## Quick review

**What is synthesis?** The step from a description of the function to a list of gates that are connected.

**What is IP in chip design?** A block that somebody else has designed, and that you may use. Soft IP comes as text, hard IP as a finished layout.

**How does an event-driven simulator work?** It keeps a list of changes sorted by time, and looks only at the gates behind the wire that changes.

**What does a circuit simulator calculate?** All voltages, at many points in time, so that the currents of all parts fit together.

**Why is mixed-signal simulation hard?** The two sides move through time differently. They have to meet exactly at the moments when one of them affects the other.

## Key points

- Digital simulation is fast because it leaves out nearly everything. For my adder, by a factor of 180.
- Its delays come from circuit simulation, and are only as good as that measurement.
- After place and route, the wires count too, and the delays have to be updated.
- Verilog is a language, SPICE a kind of simulator. Verilog-A and Verilog-AMS build the bridge.

## References

- L. W. Nagel and D. O. Pederson, [SPICE (Simulation Program with Integrated Circuit Emphasis)](http://www2.eecs.berkeley.edu/Pubs/TechRpts/1973/22871.html), UC Berkeley, Memorandum ERL-M382, 1973. The first SPICE.
- L. W. Nagel, [SPICE2: A Computer Program to Simulate Semiconductor Circuits](http://www2.eecs.berkeley.edu/Pubs/TechRpts/1975/9602.html), UC Berkeley, Memorandum ERL-M520, 1975. The version that spread around the world.
- H. Vogt, G. Atkinson, D. Warning and P. Nenzi, [Ngspice User's Manual](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml). The program used here for the transistors.

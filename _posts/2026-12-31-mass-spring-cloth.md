---
layout: post
topic: simulation-graphics
order: 1
title: "Cloth from points and springs"
nav_title: "Mass-spring cloth"
date: 2026-12-31 12:30:00 +0900
blurb: "How a cloth is simulated with the simplest model there is: points connected by springs. Forces, time steps, collisions, why a simulation explodes, and a cloth in the browser to play with."
permalink: /blog/scientific-computing/mass-spring-cloth
---

This cloth is calculated in your browser while you watch. It consists of 961 points, connected by 5,458 springs. Nobody told it to make folds.

<div class="cloth-demo" data-simple style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/mass-spring-cloth/ball.png' | relative_url }}" alt="A checkered cloth lies on a ball. Its corners hang down and form folds" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/cloth.js' | relative_url }}" defer></script>

I once worked on software for 3D garments. My part was the mesh data: reading and writing the triangles that a garment consists of. How the cloth itself moves was the work of others, and I was always curious about it. So here I build the simplest version from scratch, with textbook methods. There are better models, but most of the basics are already in this one.

The code is in C++20, with tests, in [cloth-simulation](https://github.com/SungjaeJung1031/cloth-simulation). At the end, there's a cloth to play with.

## One spring

A spring has a length at which it's at rest. Pull it longer, and it pulls back. Push it shorter, and it pushes back. The force grows with the difference (**Hooke's law**):

> force = k · (length − rest length)

k is the **stiffness**, in newtons per meter. A real spring also slows down with time. **Damping** adds a force against the speed at which the length changes.

Newton's second law turns the force into motion: acceleration = force / mass. That's a **differential equation**, since the force depends on the place, and the place on the force. For a single spring, there's a formula for the solution. For a cloth there isn't, so the computer goes forward in small steps.

If you'd like to see such equations derived step by step, I recommend the [spring-mass models on ShareTechnote](https://www.sharetechnote.com/html/DE_Modeling_Example_SpringMass.html). It starts with one mass on one spring, adds damping and outside forces, and goes on to several connected masses and their matrix form. This post takes the other road: many springs, and no formula.

## A net of springs

A cloth becomes a grid of points, each with its share of the mass. Three kinds of springs connect them:

<img src="{{ '/assets/img/content/mass-spring-cloth/springs.svg' | relative_url }}" alt="Nine points in a grid, three times. First, springs along the threads against stretching. Second, diagonal springs against shearing. Third, springs over two gaps against bending, which skip the point between their ends. From the side, bending makes such a spring shorter" style="width:100%; max-width:760px;" />

1. **Along the threads:** they keep the cloth from getting longer.
2. **Diagonal:** without them, each square could fold flat into a line, like a garden gate (this is called *shearing*).
3. **Over two gaps:** each one connects two points and skips the one between them. That's why they are drawn as arcs, two of them dark and the others pale. If the cloth bends, the ends come closer, and the spring pushes back. These are much softer, since cloth bends easily.

This arrangement is known from a [paper by Provot](https://graphicsinterface.org/wp-content/uploads/gi1995-17.pdf) from 1995. In code:

```cpp
struct Spring {
  std::size_t a, b;  // the two points that it connects
  double rest;       // its length without any force, m
  double stiffness;  // force per meter of stretch, N/m
};

struct Cloth {
  std::size_t n = 0;       // points along each side
  double mass = 0;         // of one point, kg
  std::vector<Vec3> x, v;  // place and velocity of each point
  std::vector<bool> fixed;  // pinned points don't move
  std::vector<Spring> springs;
};
```

`Vec3` is a small struct with `x`, `y` and `z`, and the usual operators. The functions `dot` and `length` below belong to it.

Points and springs have no surface, so there would be nothing to see but lines. For the picture, each square of the net is filled with two **triangles**:

<img src="{{ '/assets/img/content/mass-spring-cloth/square.svg' | relative_url }}" alt="Left: four points, connected by springs along the sides and both diagonals. Right: the same four points, filled with two triangles" style="width:100%; max-width:760px;" />

The triangles only show where the points are, and they have no influence on the motion. In space, a square with both diagonals can look like a tetrahedron, a solid body with four corners. But there's nothing solid here. The cloth is a single layer, and its four points lie next to each other. Tetrahedra are the right choice for things with an inside, like a block of rubber. How triangles become a picture is the subject of the [next post](/blog/scientific-computing/mesh-to-pixels).

My cloth is 1 m wide and has 31 × 31 points. It weighs 200 g, like a cotton fabric of that size. The springs have 50 N/m, and those against bending a tenth of that.

## All forces

Every step begins with the sum of all forces on each point:

```cpp
std::vector<Vec3> forces(const Cloth& c, const World& w) {
  std::vector<Vec3> f(c.x.size(), c.mass * w.gravity);
  for (const Spring& s : c.springs) {
    const Vec3 d = c.x[s.b] - c.x[s.a];
    const double now = length(d);
    const Vec3 along = (1 / now) * d;  // from a to b, length 1
    const double faster = dot(c.v[s.b] - c.v[s.a], along);
    const Vec3 pull = (s.stiffness * (now - s.rest) + w.damping * faster) * along;
    f[s.a] += pull;
    f[s.b] -= pull;
  }
  return f;
}
```

1. `World` holds what's outside the cloth: gravity, the damping, the ball and the floor. All points start with their weight.
2. `along` is the direction of the spring, and `now` its present length.
3. `dot` gives the part of one arrow that points along another. Here it's the difference of the two velocities along the spring: how fast it gets longer.
4. The same force acts on both ends, in opposite directions. So springs can't move the cloth as a whole. A test checks that: without gravity, the total momentum stays the same.

The repo also has air. It pushes across the surface only, so a level cloth sinks slowly, and one on its edge falls fast.

## One step in time

Now each point has a force. The obvious way forward is **explicit Euler**: move with the old velocity, and then update it.

> new place = place + dt · velocity<br>
> new velocity = velocity + dt · force / mass

dt is the time step. **Semi-implicit Euler** (or *symplectic Euler*) changes just the order. It updates the velocity first, and moves with the *new* one:

```cpp
void step(Cloth& c, const World& w, double dt) {
  const std::vector<Vec3> f = forces(c, w);
  for (std::size_t i = 0; i < c.x.size(); ++i) {
    if (c.fixed[i]) continue;
    c.v[i] += (dt / c.mass) * f[i];
    c.x[i] += dt * c.v[i];  // the new velocity
  }
  collide(c, w);
}
```

This looks like a detail, but it decides everything. Here is a single spring without damping, which should swing at the same height forever:

<img src="{{ '/assets/img/content/mass-spring-cloth/swings.svg' | relative_url }}" alt="Two curves over 5 swings. With explicit Euler the height grows from 1 to almost 5. With semi-implicit Euler it stays at 1" style="width:100%; max-width:760px;" />

| energy after | 1 swing | 5 | 10 | 20 |
|---|---:|---:|---:|---:|
| explicit Euler | 1.9 | 23 | 517 | 270,000 |
| semi-implicit Euler | 1.0 | 1.0 | 1.0 | 1.0 |

(1.0 is the energy at the start, so this value should stay.) Explicit Euler always moves a bit too far, and invents energy with each step. With semi-implicit Euler, the error goes up and down, between 0.95 and 1.05 here, but doesn't grow.

You may know the **Verlet method**, which stores the last two places instead of a velocity. It's the same thing in other words. In a test, both give the same cloth.

## Why it explodes

Semi-implicit Euler has a limit, too. If the step is too long, a point jumps past its place of rest, and lands farther away than it started. The spring pulls harder, the next jump is even larger, and after a few steps the cloth is torn over the whole screen.

For one spring, the limit is dt = 2 / √(k / m). In a cloth, the fastest vibration of the whole net counts, in which neighbors move against each other. I calculated it from the springs, and then searched for the limit by trying:

| stiffness | largest step, calculated | largest step, measured |
|---:|---:|---:|
| 12.5 N/m | 2.9 ms | 2.7 ms |
| 50 N/m | 1.45 ms | 1.41 ms |
| 200 N/m | 0.72 ms | 0.72 ms |
| 800 N/m | 0.36 ms | 0.36 ms |

(A cloth hanging from two corners has to survive one second without damping.) Four times the stiffness means half the step.

And explicit Euler? Without damping, it has no safe step at all. Any step only delays the explosion. With the damping of the demo it survived with 0.07 ms, which is 21 times shorter than the 1.39 ms of semi-implicit Euler, for the same work per step.

## The ball and the floor

After each step, some points may be inside the ball. They are put back on its surface:

```cpp
void push_out(Vec3& x, Vec3& v, const Vec3& normal, double depth,
              double friction) {
  x += depth * normal;
  const double towards = dot(v, normal);
  if (towards >= 0) return;  // it's leaving already
  Vec3 slide = v - towards * normal;
  const double speed = length(slide);
  if (speed > 0) slide = std::max(0.0, 1 + friction * towards / speed) * slide;
  v = slide;
}
```

1. `normal` is the direction straight out of the obstacle, with length 1. For a ball, it points from its center to the point. For the floor, it points up.
2. `depth` is how far the point is inside. It moves out by just that.
3. `towards` is the speed into the obstacle, as a negative number. That part of the velocity is taken away. What's left slides along the surface.
4. **Friction** slows down the sliding, and the harder the point hits, the more. Without it, the cloth would slip off the ball.

Only the points are checked, not the springs between them. A straight line between two points on a ball cuts a little into it: here by up to 1 mm. So the points stay 5 mm away from the surface, and nothing shows. With fewer points, that gap would have to be larger.

The cloth doesn't notice *itself*, though. Look closely at the folds, and you'll find places where it passes through. Preventing that means finding out which of thousands of triangles touch, in every step. That's a topic of its own.

## The cost of stiff cloth

Springs of 50 N/m are too soft for real cotton. I let the cloth hang from its upper edge until it was still:

| stiffness | length of the 1 m cloth | topmost springs | steps for one second |
|---:|---:|---:|---:|
| 12.5 N/m | 1.037 m | +6.4% | 370 |
| 50 N/m | 1.009 m | +1.6% | 710 |
| 200 N/m | 1.002 m | +0.4% | 1,390 |
| 800 N/m | 1.001 m | +0.1% | 2,790 |

The topmost springs carry everything below them, so they stretch the most. Stiffer ones help, but need shorter steps. A finer net is even worse:

| points | springs | time for one step | largest step |
|---:|---:|---:|---:|
| 31 × 31 | 5,458 | 64 µs | 1.41 ms |
| 61 × 61 | 21,718 | 259 µs | 0.70 ms |

(With the ball and the air, on one core of my cloud machine, GCC with `-O2`.) Half the distance between the points means four times as many of them, *and* twice as many steps: eight times the work. The small net runs 22 times faster than real time, the finer one less than 3 times. A garment with 100,000 points wouldn't get far this way.

The way out is **implicit integration**. It asks which velocities fit the forces at the *end* of the step, instead of taking those at its beginning. Then the springs no longer overshoot more and more, and steps can be many times longer. But now all points depend on each other, and each step has to solve a system of equations with a large matrix that is almost entirely zeros. The classic paper is [Large Steps in Cloth Simulation](https://www.cs.cornell.edu/courses/cs667/2005sp/readings/baraff98.pdf) by Baraff and Witkin, from 1998. They solve it with the conjugate gradient method, which is planned as another topic on this blog.

## Play with it

Everything from above is in here, and you can touch it. Take the cloth with the mouse or a finger, and pull. The buttons at the top right turn the view.

<div class="cloth-demo" data-scene="hanging" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/mass-spring-cloth/hanging.png' | relative_url }}" alt="A checkered cloth hangs from two corners and swings in the wind" style="width:100%; height:auto;" />
</div>

Your hand is nothing new for the simulation: it's one more spring. Each of the points under it (13, away from the edges) is pulled toward the pointer, with a force that has a limit. So a stiff cloth follows as a whole, and a soft one stretches first.

Some things to try:

- Pull the cloth off the ball, or lift it by a corner and let go.
- Pull a **hanging** cloth to the side, and watch it swing back. Then turn up the **wind**.
- Press **Show the springs** to see the net instead of the triangles: the springs along the threads and the diagonal ones. (Those against bending are left out, since they would hide the others.) The color goes from blue to red with the stretch. In the hanging cloth, the two corners carry everything.
- Drag the **time step** slowly to the right, until it explodes. At 50 N/m, that's at about 1.4 ms. Then lower the stiffness, and restart: now the same step works.
- Choose **Explicit Euler**, and look quickly.

## Quick review

**What is a mass-spring model?** Points with mass, connected by springs. The springs give the forces, and Newton's second law turns them into motion.

**Why three kinds of springs?** Those along the threads resist stretching, the diagonal ones shearing, and those over two gaps bending.

**What is the difference between explicit and semi-implicit Euler?** Explicit Euler moves with the old velocity, semi-implicit Euler with the new one. The first invents energy, the second keeps it nearly constant.

**Why does a simulation explode?** The time step is too long for the fastest vibration. Points jump past their place of rest, farther each time.

**What does implicit integration do better?** It uses the forces at the end of the step, so it stays stable with long steps. The price is a large system of equations in each one.

## Key points

- Simple rules for each point and spring are enough for folds and draping.
- The order of two lines decides whether the energy grows without end.
- The largest step falls with the root of the stiffness, and with the distance between the points.
- Half the distance costs eight times the work.
- Stiff cloth needs implicit integration, and that leads to linear algebra.

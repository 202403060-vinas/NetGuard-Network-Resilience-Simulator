# DESIGN.md — how it works, and why

This is the doc to actually study before an interview. It explains the
reasoning behind each piece, not just what the code does — that's what makes
the difference between "I copied this" and "I built this."

## Architecture: why two engines?

The C++ program in `engine/` and the JavaScript in `dashboard/app.js`
implement the **same rules independently**, rather than the browser calling
the C++ program over a network. Two reasons:

1. **No moving parts for a demo.** A live network connection between a
   browser and a locally-running C++ process (sockets, a tiny HTTP server,
   CORS) is infrastructure that can fail mid-interview for reasons that have
   nothing to do with your algorithms. A self-contained HTML file cannot fail
   that way.
2. **Honest separation of concerns.** The C++ engine is where the real
   algorithmic weight lives — it's what you'd extend to run on a 500-node
   real topology, benchmark, or batch-process. The dashboard is a
   presentation layer. If asked "does the dashboard actually run your
   algorithm," the honest and correct answer is: *it runs the same rules,
   implemented a second time in JavaScript for zero-dependency demoing; the
   C++ version is the one built for scale and rigor.* Say exactly that.

The dashboard can also load a JSON file exported by the C++ engine (the
**Load state.json** button), so you can show a run that was actually computed
by the C++ side if you want the strongest possible claim of "this is real."

## Feature-by-feature

### 1–2. Network model + failure detection
Each node tracks `baseCapacity`, `boostedCapacity` (can rise temporarily),
and `load` split into `critical` / `normal` / `low`. There's no real network
hardware here, so "detection" isn't a literal ping — `failNode(id)` is the
trigger (called manually, by a cascade, or by disaster mode). This is called
out explicitly rather than pretending otherwise: **the code models the
*reaction* to failure with full rigor; the *detection* is triggered rather
than sensed**, because sensing needs real hardware. If asked "how would you
detect this for real," the answer is a heartbeat/timeout scheme — describe
it, and mention it's a small, well-defined extension (a `lastSeenTick` field
plus a timeout check) rather than a redesign.

### 3. Automatic failover
When a node fails, its own demand (`ownDemand`, recomputed every tick — see
below) needs a new home. `rerouteOneNode` walks candidates in order of
**cost-aware distance** (see #11) and fills each one's spare capacity,
boosting a candidate's capacity (up to `maxBoostMultiplier`, default 1.5×)
only once it's already fully utilized — not preemptively. That's a specific
design choice: boosting a node that already has headroom would be wasteful,
so the code only reaches for it when genuinely needed.

### 4. Dynamic load balancing
Separate from failover — this runs every tick regardless of failures,
looking for nodes over `overloadThreshold` (85%).
It moves **low-priority traffic first**, unlike failover which is an
emergency and prioritizes critical traffic. That asymmetry is intentional:
proactive rebalancing has time to be conservative; emergency failover doesn't.

### 5. Critical node ranking
Betweenness centrality via **Brandes' algorithm** (BFS-based, unweighted,
O(V·E)) — for each source node, BFS to get shortest-path counts (`sigma`) and
predecessors, then accumulate dependency scores in reverse BFS order. This is
graduate-level graph theory applied directly, which is a stronger signal than
a from-scratch DSA exercise. It only recomputes every 5 ticks since it's the
most expensive operation in the loop — a real engineering tradeoff between
freshness and cost, worth mentioning if asked about performance.

**Known simplification:** centrality treats the graph as unweighted for this
calculation, even though edges have `distance` and `transferCost` elsewhere.
A weighted variant exists (Dijkstra-based Brandes') but adds real complexity
for a marginal gain on a 14-node demo graph — a good "how would you extend
this" answer, not a bug.

### 6. Priority-based traffic (QoS)
`allocateLoad` always drains `critical`, then `normal`, then `low` from
whatever's being placed, against the target's *current* spare capacity
(recomputed after each tier, not cached) — so critical genuinely does claim
capacity before normal gets a chance at what's left.

### 7. Cascading overload failure detection
Sustained overload (>100% capacity for `overloadCascadeLimit` = 2 consecutive
ticks) triggers automatic hardware burnout and fails the node. This models
real-world physical over-temperature and memory exhaustion when failover traffic
drastically exceeds router capacity. Easy to defend in an interview because the
state transition is strictly deterministic and clear.

### 8. Dashboard
See the architecture note above. The signature visual element is the 24-hour
pulse strip at the top — it's not decoration, it's literally the demand
multiplier curve driving feature 9, with a live playhead and dots marking
where failure events landed on the clock.

### 9. Time-of-day usage patterns
A 24-entry multiplier table (`TIME_OF_DAY`), low overnight, a small daytime
plateau, a clear evening peak — modeled on the hostel-WiFi 8–11pm pattern.
Applied fresh **every tick** to every node's `ownDemand`, including currently
failed nodes (their users still want service — that's what makes rerouting
meaningful across time rather than a one-off event). This was a real bug
during development: an earlier version regenerated load *and* wiped out
already-rerouted traffic in the same step. Fixed by separating `ownDemand`
(what a node's own users want right now) from `load` (what's actually being
served there, which may include absorbed traffic) and recomputing the
reroute fresh each tick from current `ownDemand`. Worth having ready as a
"tell me about a bug you hit" story — it's a real one.

### 10. Multi-node disaster mode
Picks a random alive node, then takes the *n* nearest alive nodes to it
(via the same Dijkstra used for routing) and fails them together. This
matters because real outages are **correlated** (one building loses power,
one fiber cut takes out a whole region) — not independent random failures,
which is what naive fault-injection testing often gets wrong.

### 11. Cost-aware rerouting
Every "nearest node" search (failover, load balancing, disaster clustering)
uses **Dijkstra with edge weight = `distance + costWeight × transferCost`**,
not raw distance. `costWeight` (default 0.5) is a single tunable knob — raise
it and the system starts preferring cheap-but-farther routes over
expensive-but-close ones, which is a genuine, explainable trade-off you can
demo by changing one number.

### 12. SLA + cost report
Two cumulative counters drive this: `totalDemandSeen` (sum of all demand ever
generated, including from failed nodes) and `totalDroppedLoad` (sum of demand
that found no home even after rerouting and boosting). SLA compliance is
`1 - dropped/seen`. Both are cumulative *for the same reason* — an earlier
version compared a cumulative counter against a single-tick snapshot, which
silently produced meaningless percentages. Fixed by making both sides of the
ratio cumulative over the whole run.

## Verified, not just written

Before calling this done, it was actually compiled (`g++ -std=c++17 -Wall
-Wextra`, zero warnings) and run through a scripted scenario (failure →
cascade → disaster) to confirm the numbers move the way the design intends —
centrality correctly picked out the two hub nodes as most critical, failover
visibly raised a neighbor's utilization, and SLA dropped only once real
capacity ran out during the disaster. The dashboard's JavaScript logic was
additionally stress-tested for 200 ticks of randomized failures/recoveries/
disasters with no crashes, no `NaN`, and no negative loads. None of this
replaces you reading the code yourself — but it means what you're reading is
known to behave, not just known to compile.

## Good "how would you extend this" answers

Keep two or three of these ready — being able to describe a next step
convincingly is itself a strong interview signal:

- **Real detection**: replace triggered failure with an actual heartbeat/
  timeout scheme (`lastSeenTick` + threshold check per tick).
- **Boost decay**: `boostedCapacity` is currently "sticky" — once boosted, it
  stays boosted until manual recovery. A real system would decay it back
  toward `baseCapacity` as load subsides.
- **Weighted centrality**: swap the unweighted BFS-based Brandes' for a
  Dijkstra-based weighted variant, using `distance`/`transferCost` as the
  edge weight.
- **Real topology**: swap the hardcoded 14-node campus graph for a Topology
  Zoo dataset (see README) and re-run the same analysis at real scale.
- **Persistence**: log every tick's exported state to build a real timeline
  you can scrub through, instead of only the current snapshot.

## Bugs found by deliberately testing edge cases, not just happy paths

Three real crashes were found and fixed by testing inputs a normal build-and-run
pass never exercises — this is exactly the kind of thing worth having ready for
"tell me about a bug you found":

1. **`fail 99` (a node id that doesn't exist) crashed the whole program.**
   `failNode`/`recoverNode` called `unordered_map::at(id)` directly, which
   throws `std::out_of_range` on a missing key — uncaught, so the process
   aborted (exit code 134). Fixed by adding `Graph::hasNode()` and checking it
   *inside* `failNode`/`recoverNode` themselves (not just at the CLI layer),
   so the fix protects every caller, present or future, not only the one
   call site that happened to be tested first.
2. **`disaster -1` also crashed the program**, differently: `clusterSize` fed
   straight into `std::vector::resize(clusterSize)`, whose parameter is an
   *unsigned* size type. A negative `int` implicitly converts to a huge
   unsigned value, and `resize()` to that size throws `std::length_error`
   rather than shrinking the vector the way a signed-arithmetic mental model
   would expect. Fixed by clamping `clusterSize` to at least 1 before it's
   used. This is a good one to know cold — "signed int silently becomes a
   huge unsigned value at a container-size boundary" is a genuinely common
   C++ footgun, not specific to this project.
3. **`export` to a bad path silently claimed success.** `std::ofstream`
   doesn't throw on failing to open a file by default — writing to a closed
   stream is just a silent no-op. `exportState` now returns `bool` (checked
   via `is_open()`/`good()`), and the CLI reports the real outcome instead of
   always printing "Exported to ...".

All three were caught by deliberately trying unreasonable input — a
mistyped node id, a negative count, a bad path — rather than by re-running
the same happy-path demo script repeatedly. That distinction (testing edge
cases vs. testing that the demo still works) is worth stating explicitly if
asked how you validated the project.

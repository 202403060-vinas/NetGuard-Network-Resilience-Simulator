# NetGuard — Self-Healing Network Resilience Simulator

A simulator that models a real network (campus WiFi, in this build), automatically
detects failures and overload, and reacts by rerouting and rebalancing traffic —
without a human stepping in. Built to demonstrate applied graph algorithms and
systems thinking, not just textbook implementations.

## What's actually in here

Two pieces that share the same rules:

- **`engine/`** — the algorithmic core, in C++. This is the "real" implementation:
  Dijkstra-based cost-aware rerouting, Brandes' betweenness centrality, QoS
  priority allocation, cascading failure detection. Run it from a terminal,
  script it, or point it at a larger real-world topology later.
- **`dashboard/`** — a self-contained, click-to-fail-a-node browser demo. It runs
  its own lightweight copy of the same rules (see [DESIGN.md](docs/DESIGN.md) for
  why), so it needs no server and no connection to the C++ program to be fully
  interactive. It can also load a JSON state file exported by the C++ engine.

This split is deliberate and is a genuinely real architecture pattern: a
rigorous simulation/analysis engine, plus a lightweight interactive layer for
demos — not a corner cut. Say this plainly if asked in an interview.

## Quick start

### 1. Build and run the engine
```bash
cd engine
make
./netguard
```
Try this at the `netguard>` prompt:
```
tick 20
status
fail 1
status
report
disaster 3
tick 3
report
```
Or run the whole thing non-interactively:
```bash
./netguard < demo_script.txt
```

### 2. Open the dashboard
Just open `dashboard/index.html` in a browser — no build step, no server required.
Click **Advance Tick** a few times to let traffic ramp up with the time-of-day
curve, click any node to inspect it, then hit **Fail this node** or
**Trigger Disaster** and watch the reroute happen live.

## The 12 features, in one line each

| # | Feature | Where it lives |
|---|---|---|
| 1 | Network modeling (capacity, load, priority traffic) | `engine/node.hpp`, `engine/graph.hpp` |
| 2 | Failure detection | `Simulator::failNode`, cascading via `detectOverloadCascades` |
| 3 | Automatic failover with capacity boosting | `Simulator::rerouteOneNode` |
| 4 | Dynamic load balancing | `Simulator::balanceLoad` |
| 5 | Critical node ranking (Brandes' betweenness centrality) | `Simulator::recomputeCriticality` |
| 6 | Priority-based traffic handling (QoS) | `Simulator::allocateLoad` |
| 7 | Cascading overload burnout detection | `Simulator::detectOverloadCascades` |
| 8 | Visualization dashboard | `dashboard/` |
| 9 | Time-of-day usage patterns | `Simulator::generateOwnDemand` |
| 10 | Multi-node disaster simulation | `Simulator::triggerDisaster` |
| 11 | Cost-aware rerouting | `Simulator::nearestOrder` (Dijkstra, weight = distance + cost) |
| 12 | SLA violation + cost report | `Simulator::printReport` |

Full explanation of *why* each one is built the way it is — including the
tradeoffs — is in [`docs/DESIGN.md`](docs/DESIGN.md). Read that before an
interview, not just this file.

## Swapping in a real topology

`engine/topology.cpp` hardcodes a 14-node campus network. To use real data:
1. Grab a real ISP topology from [Topology Zoo](http://www.topology-zoo.org/) (GraphML format).
2. Write a small loader that calls `Graph::addNode` / `Graph::addEdge` per entry
   instead of the hardcoded `add(...)` calls — the rest of the engine doesn't
   care where the graph came from.
3. Update `dashboard/app.js`'s `NODE_DEFS` / `EDGE_DEFS` to match if you want
   the dashboard to visualize the same graph.

## Resume bullet

> Built a self-healing network resilience simulator in C++ with cost-aware
> failover (Dijkstra), betweenness-centrality-based critical node ranking
> (Brandes' algorithm), QoS-aware load balancing, and disaster-mode cascading
> failure simulation; tracked SLA compliance and rerouting cost under
> realistic time-of-day traffic patterns.

Back this up with a real number from your own run (`report` after a scripted
disaster) before you put it on paper — e.g. "identified failures causing up to
X% connectivity loss" — using your own output, not a made-up figure.


## Full-stack mode: Spring Boot + MongoDB + C++

The project includes a full-stack application in `backend/`.
The browser dashboard can run as a client of a Spring Boot REST API while the
C++ engine remains the source of truth for all graph/simulation algorithms.
Commands and failure events are persisted in MongoDB documents and replayed deterministically through the
C++ bridge, so the backend can reconstruct a simulation without duplicating the
algorithmic rules in Java.

Architecture:

```text
Dashboard → Spring Boot REST API → MongoDB
                     │
                     └──────────→ C++ netguard_bridge
```

### Run the full-stack version

1. Build the C++ engine and bridge:

```bash
cd engine
make
```

2. Easiest full-stack option — build and run everything with Docker:

```bash
docker compose up --build
```

This starts MongoDB and the Spring Boot backend, compiles the C++ bridge inside the backend image, and serves the dashboard at `http://localhost:8080/`.

3. Native development option — start MongoDB or use a running local instance (`localhost:27017`):

```bash
docker compose up -d mongodb
```

Then run Spring Boot from `backend/` with Maven or wrapper:

```bash
cd backend
.\mvnw.cmd spring-boot:run
```

The dashboard is then available at `http://localhost:8080/` and the health
endpoint is `http://localhost:8080/api/health`.

On Windows, if the bridge executable is named `netguard_bridge.exe`, set:

```powershell
$env:NETGUARD_ENGINE_PATH="..\engine\netguard_bridge.exe"
```

before starting Spring Boot. On Linux/macOS the default path
`../engine/netguard_bridge` is used.

### REST API

```text
POST /api/simulations
GET  /api/simulations
GET  /api/simulations/{id}
GET  /api/simulations/{id}/state
GET  /api/simulations/{id}/history
POST /api/simulations/{id}/tick?n=1
POST /api/simulations/{id}/fail/{nodeId}
POST /api/simulations/{id}/recover/{nodeId}
POST /api/simulations/{id}/disaster?size=3
POST /api/simulations/{id}/reset
```

### Why the bridge/replay design?

The first backend version intentionally avoids JNI, native HTTP libraries, and
an in-process rewrite of the graph algorithms. Java owns application concerns
(API, persistence, validation, orchestration); C++ owns the computational model.
Because the engine uses a fixed seed, replaying the stored command sequence
reconstructs the same simulation state. This creates a clean boundary that is
easy to test and explain in an interview, while leaving room for a later Kafka
worker architecture.

### Suggested next extensions

- Redis cache for current simulation state and hot metrics.
- Kafka-backed asynchronous workers for long-running simulations.
- Spring Security + JWT for multi-user access.
- WebSocket/SSE updates for live simulation progress.
- Docker image for the backend and a production deployment.

## What was upgraded in this version

- Added `engine/bridge_main.cpp` and `Simulator::exportStateJson()` so Java can call the real C++ simulation engine without duplicating its rules.
- Added a Java 21 Spring Boot 3.3.5 backend with REST controllers, service/repository layers, validation, MongoDB persistence, and health endpoint.
- Added persistent simulation command history plus failure/disaster event history in MongoDB collections.
- Updated the dashboard to call the Spring Boot API in backend mode.
- Added a Dockerfile that builds both the C++ bridge and Spring Boot application.
- Added `docker-compose.yml` for MongoDB + backend.
- Added `docs/ARCHITECTURE.md` explaining the language boundary and replay design.

Spring Boot 3.3.5 is used as the current LTS/stable release supporting Java 21 and Jakarta EE 10.

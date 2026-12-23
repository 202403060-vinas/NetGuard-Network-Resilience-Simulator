# NetGuard — Self-Healing Network Resilience Simulator

A network resilience simulator that models a 14-node campus network, detects node failures and cascading overloads, and automatically reacts with cost-aware rerouting and dynamic load balancing. Built with a C++17 algorithmic engine, a Spring Boot + MongoDB REST API, and an interactive browser dashboard.

## Architecture

NetGuard separates simulation logic from presentation and orchestration:

```text
Dashboard (Browser) ──► Spring Boot REST API ──► MongoDB (command & event history)
                                │
                                └──────────────► C++ netguard_bridge (JSON state)
```

- **`engine/`** — The C++17 simulation core and source of truth for all graph and resilience algorithms: Dijkstra cost-aware rerouting, Brandes' betweenness centrality, QoS priority allocation, dynamic load balancing, and cascading failure detection. Includes both an interactive CLI (`netguard`) and a deterministic JSON bridge (`netguard_bridge`).
- **`backend/`** — A Java 21 / Spring Boot 3.3.5 REST API that manages simulation lifecycles, validates requests, persists command and failure-event history in MongoDB, and replays commands deterministically through `netguard_bridge` without duplicating graph algorithms in Java.
- **`dashboard/`** — An interactive browser map for visualizing node load, centrality, failures, and rerouting in real time. Runs standalone directly in the browser (using a lightweight mirror of the engine rules) or as a client of the Spring Boot backend.
- **`run_scenarios.py`** — A Python benchmark runner that executes 5 scripted resilience scenarios against the C++ engine and exports dashboard snapshots.

## Features

| # | Feature | Implementation |
|---|---|---|
| 1 | Network modeling (capacity, load, priority traffic) | `engine/node.hpp`, `engine/graph.hpp` |
| 2 | Failure detection | `Simulator::failNode`, `Simulator::detectOverloadCascades` |
| 3 | Automatic failover with capacity boosting | `Simulator::rerouteOneNode` |
| 4 | Dynamic load balancing | `Simulator::balanceLoad` |
| 5 | Critical node ranking (Brandes' betweenness centrality) | `Simulator::recomputeCriticality` |
| 6 | Priority-based traffic handling (QoS) | `Simulator::allocateLoad` |
| 7 | Cascading overload burnout detection | `Simulator::detectOverloadCascades` |
| 8 | Interactive visualization dashboard | `dashboard/` |
| 9 | Time-of-day usage patterns | `Simulator::generateOwnDemand` |
| 10 | Multi-node disaster simulation | `Simulator::triggerDisaster` |
| 11 | Cost-aware rerouting (Dijkstra, weight = distance + cost) | `Simulator::nearestOrder` |
| 12 | SLA violation and rerouting cost report | `Simulator::printReport` |

For detailed design rationale and tradeoffs, see [`docs/DESIGN.md`](docs/DESIGN.md) and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Project Structure

```text
NetGuard/
├── engine/                 # C++17 simulation engine, CLI, and JSON bridge
│   ├── Makefile
│   ├── graph.hpp / node.hpp
│   ├── simulator.hpp / simulator.cpp
│   ├── topology.hpp / topology.cpp
│   ├── main.cpp            # Interactive CLI entrypoint
│   ├── bridge_main.cpp     # Deterministic JSON bridge entrypoint
│   └── demo_script.txt     # Sample scripted scenario
├── backend/                # Spring Boot 3.3.5 + MongoDB REST API (Java 21)
│   ├── Dockerfile
│   ├── pom.xml
│   ├── mvnw / mvnw.cmd
│   └── src/
├── dashboard/              # Standalone interactive web dashboard
│   ├── index.html
│   ├── app.js
│   ├── style.css
│   └── state_*.json        # Pre-generated scenario snapshots
├── docs/
│   ├── ARCHITECTURE.md     # Full-stack boundary and replay design
│   └── DESIGN.md           # Algorithm notes and tradeoffs
├── docker-compose.yml      # MongoDB + backend + compiled C++ bridge
├── run_scenarios.py        # 5-scenario Python benchmark runner
├── run_netguard.bat        # Windows menu launcher (CMD)
└── run_netguard.ps1        # Windows menu launcher (PowerShell)
```

## Quick Start

### 1. Build and run the C++ engine

```bash
cd engine
make
./netguard
```

Try these commands at the `netguard>` prompt:

```text
tick 20
status
fail 1
status
report
disaster 3
tick 3
report
```

Or run the included scripted demo non-interactively:

```bash
./netguard < demo_script.txt
```

On Windows, you can also use the interactive menu launchers (`run_netguard.bat` or `run_netguard.ps1`) to compile binaries, launch the CLI, run benchmarks, or start the backend.

### 2. Open the standalone dashboard

Open `dashboard/index.html` directly in a browser — no build step or server required. Click **Advance Tick** to ramp up traffic along the diurnal curve, select any node to inspect its metrics, and trigger node failures or disasters to observe live rerouting.

### 3. Run the multi-scenario benchmark suite

After compiling `engine/netguard.exe` on Windows, run:

```bash
python run_scenarios.py
```

This executes 5 resilience scenarios (baseline 24-hour cycle, critical core node outage, cascading overload burnout, multi-node disaster, and recovery) against the C++ engine and exports snapshot JSON files to `dashboard/`.

### 4. Run full-stack mode (Spring Boot + MongoDB + C++)

#### Option A: Docker Compose (recommended)

```bash
docker compose up --build
```

This starts MongoDB and the Spring Boot backend, compiles `netguard_bridge` inside the backend container image, and serves the dashboard at `http://localhost:8080/`.

#### Option B: Native development

Start MongoDB (or use an existing local instance on `localhost:27017`):

```bash
docker compose up -d mongodb
```

Compile the C++ bridge in `engine/`:

```bash
cd engine
make
```

Then start the Spring Boot backend from `backend/`:

```bash
cd backend
./mvnw spring-boot:run
```

On Windows PowerShell, point `NETGUARD_ENGINE_PATH` to the `.exe` binary before starting:

```powershell
$env:NETGUARD_ENGINE_PATH="..\engine\netguard_bridge.exe"
.\mvnw.cmd spring-boot:run
```

The dashboard is served at `http://localhost:8080/` and the health endpoint is `http://localhost:8080/api/health`.

## REST API

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/simulations` | Create a new simulation |
| `GET` | `/api/simulations` | List simulations |
| `GET` | `/api/simulations/{id}` | Get simulation metadata |
| `GET` | `/api/simulations/{id}/state` | Get current JSON state from the C++ engine |
| `GET` | `/api/simulations/{id}/history` | Get persisted failure/disaster events |
| `POST` | `/api/simulations/{id}/tick?n=1` | Advance simulation by `n` ticks |
| `POST` | `/api/simulations/{id}/fail/{nodeId}` | Fail a specific node |
| `POST` | `/api/simulations/{id}/recover/{nodeId}` | Recover a failed node |
| `POST` | `/api/simulations/{id}/disaster?size=3` | Trigger a correlated multi-node disaster |
| `POST` | `/api/simulations/{id}/reset` | Reset the simulation to its initial state |

## Why the Bridge / Replay Design?

Instead of using JNI or duplicating routing algorithms in Java, the backend invokes the compiled `netguard_bridge` executable with the simulation's stored command sequence. Because the C++ simulator uses a deterministic seed, replaying the persisted MongoDB command history reconstructs the exact simulation state on demand. This keeps a clean boundary between computational modeling (C++) and API/persistence orchestration (Java). See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for details.

## Using a Custom Topology

`engine/topology.cpp` defines a 14-node campus network by default. To simulate a different topology:

1. Obtain a graph (for example, GraphML data from [Topology Zoo](http://www.topology-zoo.org/)).
2. Load nodes and links using `Graph::addNode` and `Graph::addEdge` in `engine/topology.cpp` — the rest of the simulation engine is topology-agnostic.
3. Update `NODE_DEFS` and `EDGE_DEFS` in `dashboard/app.js` if you want the standalone dashboard canvas to visualize the same layout.

## Roadmap

- Redis caching for current simulation state and hot metrics
- Kafka-backed asynchronous workers for long-running simulations
- Spring Security + JWT for multi-user access
- WebSocket / SSE updates for live simulation progress

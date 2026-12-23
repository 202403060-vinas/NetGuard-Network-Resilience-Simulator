#include "simulator.hpp"
#include <algorithm>
#include <queue>
#include <sstream>
#include <fstream>
#include <iostream>
#include <cmath>

namespace netguard {

using namespace std;

namespace {
    // Hour-of-day demand multiplier (24 entries, tick 0 = midnight).
    // Modeled loosely on a hostel/campus network: quiet overnight, a small
    // daytime plateau, and a clear evening peak (assignments + streaming).
    const double kTimeOfDayPattern[24] = {
        0.2, 0.15, 0.1, 0.1, 0.1, 0.15, 0.3, 0.5,
        0.6, 0.5,  0.5, 0.6, 0.7, 0.6,  0.5, 0.5,
        0.6, 0.7,  0.9, 1.1, 1.4, 1.5,  1.2, 0.6
    };
}

Simulator::Simulator(Graph g, unsigned seed) : graph_(move(g)), rngState_(seed ? seed : 1) {}

double Simulator::simpleRandom() {
    // xorshift32 — deterministic, dependency-free, good enough for demo jitter.
    rngState_ ^= rngState_ << 13;
    rngState_ ^= rngState_ >> 17;
    rngState_ ^= rngState_ << 5;
    return (rngState_ % 10000) / 10000.0;
}

// ---------------------------------------------------------------------------
// Feature: Time-of-day campus usage patterns (diurnal demand curve)
// ---------------------------------------------------------------------------
void Simulator::generateOwnDemand() {
    int hour = tick_ % 24;
    double multiplier = kTimeOfDayPattern[hour];
    for (auto& entry : graph_.nodes) {
        Node& node = entry.second;
        double jitter = 0.85 + simpleRandom() * 0.3; // +/-15% noise
        double demand = node.baseDemand * multiplier * jitter;
        node.ownDemand.critical = demand * 0.15;
        node.ownDemand.normal   = demand * 0.60;
        node.ownDemand.low      = demand * 0.25;
        totalDemandSeen_ += node.ownDemand.total();
    }
}

void Simulator::resetServedLoad() {
    for (auto& entry : graph_.nodes) {
        Node& node = entry.second;
        if (node.status == NodeStatus::FAILED) {
            node.load.clear();
            node.userCount = 0;
        } else {
            node.load = node.ownDemand;
            node.userCount = static_cast<int>(node.ownDemand.total() / 2.0);
        }
    }
}

// ---------------------------------------------------------------------------
// Feature: Cost-aware shortest path rerouting via modified Dijkstra
// Edge weight: W(e) = distance + costWeight * transferCost
// ---------------------------------------------------------------------------
vector<Simulator::RouteCandidate> Simulator::nearestRoutes(int source) const {
    unordered_map<int,double> dist;
    for (const auto& entry : graph_.nodes) dist[entry.first] = 1e18;
    dist[source] = 0.0;

    using PQItem = pair<double,int>;
    priority_queue<PQItem, vector<PQItem>, greater<PQItem>> pq;
    pq.push(make_pair(0.0, source));

    vector<RouteCandidate> order;

    while (!pq.empty()) {
        double d = pq.top().first;
        int u = pq.top().second;
        pq.pop();
        if (d > dist[u]) continue;
        if (u != source) order.push_back({u, d});
        for (const Edge& e : graph_.neighbors(u)) {
            const Node& vNode = graph_.nodes.at(e.to);
            if (vNode.status == NodeStatus::FAILED) continue;
            double w = e.distance + costWeight * e.transferCost;
            double nd = d + w;
            if (nd < dist[e.to]) {
                dist[e.to] = nd;
                pq.push(make_pair(nd, e.to));
            }
        }
    }

    sort(order.begin(), order.end(), [](const RouteCandidate& a, const RouteCandidate& b) {
        return a.cost < b.cost;
    });
    return order;
}

vector<int> Simulator::nearestOrder(int source) const {
    vector<RouteCandidate> routes = nearestRoutes(source);
    vector<int> result;
    result.reserve(routes.size());
    for (const auto& r : routes) result.push_back(r.id);
    return result;
}

// ---------------------------------------------------------------------------
// Feature: Priority-based traffic handling (QoS) — Critical, then Normal, then Low
// ---------------------------------------------------------------------------
void Simulator::allocateLoad(Node& target, PriorityLoad& incoming, double weightedDistance) {
    if (incoming.critical > 0.0) {
        double toPlace = min(incoming.critical, target.spareCapacity());
        target.load.critical += toPlace;
        incoming.critical -= toPlace;
        totalReroutingCost_ += toPlace * weightedDistance * 0.01;
    }
    if (incoming.normal > 0.0) {
        double toPlace = min(incoming.normal, target.spareCapacity());
        target.load.normal += toPlace;
        incoming.normal -= toPlace;
        totalReroutingCost_ += toPlace * weightedDistance * 0.01;
    }
    if (incoming.low > 0.0) {
        double toPlace = min(incoming.low, target.spareCapacity());
        target.load.low += toPlace;
        incoming.low -= toPlace;
        totalReroutingCost_ += toPlace * weightedDistance * 0.01;
    }
    target.userCount = static_cast<int>(target.load.total() / 2.0);
}

// ---------------------------------------------------------------------------
// Feature: Automatic failover with dynamic capacity boosting
// ---------------------------------------------------------------------------
void Simulator::rerouteOneNode(int failedId) {
    Node& failedNode = graph_.nodes.at(failedId);
    PriorityLoad orphaned = failedNode.ownDemand; // this node's users still want service somewhere
    if (orphaned.total() <= 0.0) return;

    for (const auto& route : nearestRoutes(failedId)) {
        if (orphaned.total() <= 0.0) break;
        Node& candidate = graph_.nodes.at(route.id);

        if (candidate.spareCapacity() <= 0.0) {
            double maxCap = candidate.baseCapacity * candidate.maxBoostMultiplier;
            if (candidate.boostedCapacity < maxCap) candidate.boostedCapacity = maxCap;
        }
        if (candidate.spareCapacity() > 0.0) {
            allocateLoad(candidate, orphaned, route.cost);
        }
    }

    if (orphaned.total() > 0.0) {
        totalDroppedLoad_ += orphaned.total();
        log_.push_back({tick_, "No spare capacity for " + to_string(orphaned.total()) +
                                 " Mbps orphaned from " + failedNode.name});
    }
}

void Simulator::rerouteFailedDemand() {
    for (auto& entry : graph_.nodes) {
        if (entry.second.status == NodeStatus::FAILED) rerouteOneNode(entry.first);
    }
}

// ---------------------------------------------------------------------------
// Feature: Failure detection & recovery
// ---------------------------------------------------------------------------
void Simulator::failNode(int id, const string& reason) {
    if (!graph_.hasNode(id)) {
        log_.push_back({tick_, "failNode(" + to_string(id) + ") ignored - no such node"});
        return;
    }
    Node& n = graph_.nodes.at(id);
    if (n.status == NodeStatus::FAILED) return;
    n.status = NodeStatus::FAILED;
    n.load.clear();
    n.userCount = 0;
    n.consecutiveOverloadTicks = 0;
    failureEvents_++;
    log_.push_back({tick_, n.name + " (id " + to_string(id) + ") FAILED [" + reason + "]"});
    rerouteOneNode(id); // immediate reaction, so 'status' right after 'fail' already reflects it
}

void Simulator::recoverNode(int id) {
    if (!graph_.hasNode(id)) {
        log_.push_back({tick_, "recoverNode(" + to_string(id) + ") ignored - no such node"});
        return;
    }
    Node& n = graph_.nodes.at(id);
    n.status = NodeStatus::ALIVE;
    n.boostedCapacity = n.baseCapacity;
    n.consecutiveOverloadTicks = 0;
    log_.push_back({tick_, n.name + " (id " + to_string(id) + ") recovered"});
}

// ---------------------------------------------------------------------------
// Feature: Multi-node disaster simulation (correlated topological clustering)
// ---------------------------------------------------------------------------
void Simulator::triggerDisaster(int clusterSize) {
    if (clusterSize < 1) clusterSize = 1;
    vector<int> aliveIds;
    for (const auto& entry : graph_.nodes) {
        if (entry.second.status != NodeStatus::FAILED) aliveIds.push_back(entry.first);
    }
    if (aliveIds.empty()) return;

    int start = aliveIds[static_cast<size_t>(simpleRandom() * aliveIds.size())];
    vector<int> cluster = nearestOrder(start);
    cluster.insert(cluster.begin(), start);
    if (static_cast<int>(cluster.size()) > clusterSize) cluster.resize(clusterSize);

    log_.push_back({tick_, "DISASTER: correlated failure across " + to_string(cluster.size()) + " nodes"});
    for (int id : cluster) failNode(id, "disaster");
}

// ---------------------------------------------------------------------------
// Feature: Cascading failures — sustained overload burns out node
// ---------------------------------------------------------------------------
void Simulator::detectOverloadCascades() {
    vector<int> toFail;
    for (auto& entry : graph_.nodes) {
        Node& node = entry.second;
        if (node.status == NodeStatus::FAILED) continue;
        if (node.utilization() > 1.0) node.consecutiveOverloadTicks++;
        else node.consecutiveOverloadTicks = 0;
        if (node.consecutiveOverloadTicks >= overloadCascadeLimit) toFail.push_back(entry.first);
    }
    for (int id : toFail) {
        log_.push_back({tick_, "Cascading failure - node " + to_string(id) + " overloaded too long"});
        failNode(id, "cascade");
    }
}

// ---------------------------------------------------------------------------
// Feature: Dynamic load balancing (proactive offloading of low-priority load)
// ---------------------------------------------------------------------------
void Simulator::balanceLoad() {
    vector<int> candidates;
    for (const auto& entry : graph_.nodes) {
        const Node& node = entry.second;
        if (node.status == NodeStatus::FAILED) continue;
        if (node.utilization() > overloadThreshold) {
            candidates.push_back(entry.first);
        }
    }
    // Most-overloaded nodes get balanced first.
    sort(candidates.begin(), candidates.end(), [&](int a, int b) {
        return graph_.nodes.at(a).utilization() > graph_.nodes.at(b).utilization();
    });

    for (int id : candidates) {
        Node& source = graph_.nodes.at(id);
        if (source.status == NodeStatus::FAILED) continue;

        double targetUtil = overloadThreshold - 0.15;
        double excessMbps = (source.utilization() - targetUtil) * source.boostedCapacity;
        if (excessMbps <= 0.0) continue;

        // Proactive rebalancing moves low-priority traffic first — nothing is broken yet
        PriorityLoad toShift;
        double takeLow = min(source.load.low, excessMbps);
        toShift.low = takeLow;
        excessMbps -= takeLow;
        double takeNormal = min(source.load.normal, max(0.0, excessMbps));
        toShift.normal = takeNormal;

        source.load.low -= toShift.low;
        source.load.normal -= toShift.normal;

        for (const auto& route : nearestRoutes(id)) {
            if (toShift.total() <= 0.0) break;
            Node& candidate = graph_.nodes.at(route.id);
            if (candidate.utilization() >= idleThreshold) continue; // only shift to genuinely idle nodes
            allocateLoad(candidate, toShift, route.cost);
        }

        // Anything unplaced remains where it was
        source.load.low += toShift.low;
        source.load.normal += toShift.normal;
        source.userCount = static_cast<int>(source.load.total() / 2.0);
    }
}

// ---------------------------------------------------------------------------
// Feature: Critical bottleneck ranking via Brandes' Betweenness Centrality O(V*E)
// ---------------------------------------------------------------------------
void Simulator::recomputeCriticality() {
    centrality_.clear();
    for (const auto& entry : graph_.nodes) centrality_[entry.first] = 0.0;

    for (const auto& sEntry : graph_.nodes) {
        int s = sEntry.first;
        const Node& sNode = sEntry.second;
        if (sNode.status == NodeStatus::FAILED) continue;

        unordered_map<int,double> sigma;
        unordered_map<int,int> dist;
        unordered_map<int,vector<int>> pred;
        for (const auto& entry : graph_.nodes) { sigma[entry.first] = 0; dist[entry.first] = -1; }
        sigma[s] = 1; dist[s] = 0;

        queue<int> q; q.push(s);
        vector<int> order;

        while (!q.empty()) {
            int v = q.front(); q.pop();
            order.push_back(v);
            for (const Edge& e : graph_.neighbors(v)) {
                if (graph_.nodes.at(e.to).status == NodeStatus::FAILED) continue;
                int w = e.to;
                if (dist[w] < 0) { dist[w] = dist[v] + 1; q.push(w); }
                if (dist[w] == dist[v] + 1) {
                    sigma[w] += sigma[v];
                    pred[w].push_back(v);
                }
            }
        }

        unordered_map<int,double> delta;
        for (const auto& entry : graph_.nodes) delta[entry.first] = 0.0;

        for (auto it = order.rbegin(); it != order.rend(); ++it) {
            int w = *it;
            for (int v : pred[w]) {
                if (sigma[w] > 0) delta[v] += (sigma[v] / sigma[w]) * (1.0 + delta[w]);
            }
            if (w != s) centrality_[w] += delta[w] / 2.0; // Normalized for undirected graph
        }
    }
}

// ---------------------------------------------------------------------------
// Main tick loop — ties core algorithms together
// ---------------------------------------------------------------------------
void Simulator::tick() {
    tick_++;
    generateOwnDemand();       // campus diurnal traffic
    resetServedLoad();
    rerouteFailedDemand();     // cost-aware Dijkstra failover
    detectOverloadCascades();  // cascading failures
    balanceLoad();             // proactive QoS load balancing
    if (tick_ % 5 == 0) recomputeCriticality(); // Brandes' centrality
}

void Simulator::printStatus() const {
    cout << "\n--- Tick " << tick_ << " (hour " << (tick_ % 24) << ":00) ---\n";
    for (const auto& entry : graph_.nodes) {
        int id = entry.first;
        const Node& node = entry.second;
        cout << "  [" << id << "] " << node.name
             << "  " << statusToString(node.status)
             << "  load=" << node.currentLoad() << "/" << node.boostedCapacity << " Mbps"
             << "  util=" << (node.utilization()*100.0) << "%"
             << "  users=" << node.userCount << "\n";
    }
}

// ---------------------------------------------------------------------------
// Feature: SLA & Operational cost reporting
// ---------------------------------------------------------------------------
void Simulator::printReport() {
    recomputeCriticality();
    cout << "\n=== NetGuard Report (tick " << tick_ << ") ===\n";
    cout << "Failure events:            " << failureEvents_ << "\n";
    cout << "Total rerouting cost:      " << totalReroutingCost_ << " cost units\n";
    cout << "Total unserved demand:     " << totalDroppedLoad_ << " Mbps (cumulative)\n";

    double slaEstimate = totalDemandSeen_ > 0.0
        ? max(0.0, 100.0 * (1.0 - totalDroppedLoad_ / totalDemandSeen_))
        : 100.0;
    cout << "Estimated SLA compliance:  " << slaEstimate << "%\n";

    cout << "\nTop critical nodes (betweenness centrality):\n";
    vector<pair<int,double>> ranked(centrality_.begin(), centrality_.end());
    sort(ranked.begin(), ranked.end(), [](auto& a, auto& b){ return a.second > b.second; });
    for (size_t i = 0; i < ranked.size() && i < 5; i++) {
        cout << "  " << graph_.nodes.at(ranked[i].first).name
             << " (id " << ranked[i].first << "): score " << ranked[i].second << "\n";
    }

    cout << "\nRecent events:\n";
    size_t startIdx = log_.size() > 10 ? log_.size() - 10 : 0;
    for (size_t i = startIdx; i < log_.size(); i++) {
        cout << "  [t=" << log_[i].tick << "] " << log_[i].description << "\n";
    }
}

string Simulator::exportStateJson() const {
    ostringstream out;
    out << "{\n";
    out << "  \"tick\": " << tick_ << ",\n";
    out << "  \"hour\": " << (tick_ % 24) << ",\n";
    out << "  \"totalReroutingCost\": " << totalReroutingCost_ << ",\n";
    out << "  \"totalDroppedLoad\": " << totalDroppedLoad_ << ",\n";
    out << "  \"totalDemandSeen\": " << totalDemandSeen_ << ",\n";
    out << "  \"failureEvents\": " << failureEvents_ << ",\n";
    out << "  \"nodes\": [\n";
    bool first = true;
    for (const auto& entry : graph_.nodes) {
        int id = entry.first;
        const Node& node = entry.second;
        if (!first) out << ",\n";
        first = false;
        double cscore = centrality_.count(id) ? centrality_.at(id) : 0.0;
        out << "    {"
            << "\"id\": " << id << ", "
            << "\"name\": \"" << node.name << "\", "
            << "\"status\": \"" << statusToString(node.status) << "\", "
            << "\"load\": " << node.currentLoad() << ", "
            << "\"capacity\": " << node.boostedCapacity << ", "
            << "\"utilization\": " << node.utilization() << ", "
            << "\"users\": " << node.userCount << ", "
            << "\"centrality\": " << cscore
            << "}";
    }
    out << "\n  ],\n";
    out << "  \"edges\": [\n";
    first = true;
    for (const auto& entry : graph_.adjacency) {
        int id = entry.first;
        const auto& edges = entry.second;
        for (const auto& e : edges) {
            if (id < e.to) {
                if (!first) out << ",\n";
                first = false;
                out << "    {\"from\": " << id << ", \"to\": " << e.to
                    << ", \"distance\": " << e.distance
                    << ", \"transferCost\": " << e.transferCost << "}";
            }
        }
    }
    out << "\n  ]\n";
    out << "}\n";
    return out.str();
}

bool Simulator::exportState(const string& path) const {
    ofstream f(path);
    if (!f.is_open()) return false;
    f << exportStateJson();
    return f.good();
}

} // namespace netguard
#pragma once
#include "graph.hpp"
#include <vector>
#include <string>
#include <unordered_map>

namespace netguard {

struct TickEvent {
    int tick;
    std::string description;
};

class Simulator {
public:
    explicit Simulator(Graph g, unsigned seed = 42);

    void tick();
    void failNode(int id, const std::string& reason = "manual");
    void recoverNode(int id);
    void triggerDisaster(int clusterSize);

    void printStatus() const;
    void printReport();
    bool exportState(const std::string& path) const;
    std::string exportStateJson() const;

    int currentTick() const { return tick_; }
    bool hasNode(int id) const { return graph_.hasNode(id); }
    void recomputeCriticality();

    // Tunables — deliberately public so they're easy to explain/tweak in a demo or write-up.
    double costWeight           = 0.5;  // how much transfer cost matters vs raw distance when routing
    double overloadThreshold    = 0.85; // above this utilization = overloaded (triggers proactive rebalancing)
    double idleThreshold        = 0.30; // below this utilization = candidate to absorb more load
    int    overloadCascadeLimit = 2;    // consecutive overloaded ticks (>1.0) before auto cascade-fail

private:
    Graph graph_;
    int tick_ = 0;
    unsigned rngState_;

    double totalReroutingCost_ = 0.0;
    double totalDroppedLoad_   = 0.0;
    double totalDemandSeen_    = 0.0;
    int failureEvents_ = 0;
    std::vector<TickEvent> log_;
    std::unordered_map<int,double> centrality_;

    void generateOwnDemand();
    void resetServedLoad();
    void rerouteOneNode(int failedId);
    void rerouteFailedDemand();
    void detectOverloadCascades();
    void balanceLoad();

    std::vector<int> nearestOrder(int source) const;
    struct RouteCandidate { int id; double cost; };
    std::vector<RouteCandidate> nearestRoutes(int source) const;
    void allocateLoad(Node& target, PriorityLoad& incoming, double weightedDistance);
    double simpleRandom();
};

} // namespace netguard

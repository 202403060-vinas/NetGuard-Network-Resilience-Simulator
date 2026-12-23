#pragma once
#include <string>

namespace netguard {

enum class NodeStatus { ALIVE, FAILED };

inline std::string statusToString(NodeStatus s) {
    switch (s) {
        case NodeStatus::ALIVE:  return "ALIVE";
        case NodeStatus::FAILED: return "FAILED";
    }
    return "UNKNOWN";
}

// Traffic is split by priority so QoS logic can decide what to serve/drop first.
struct PriorityLoad {
    double critical = 0.0;
    double normal   = 0.0;
    double low      = 0.0;

    double total() const { return critical + normal + low; }
    void clear() { critical = normal = low = 0.0; }
};

struct Node {
    int id = -1;
    std::string name;

    double baseCapacity      = 100.0; // Mbps under normal operation
    double boostedCapacity   = 100.0; // current effective capacity (>= baseCapacity when boosted)
    double maxBoostMultiplier = 1.5;  // ceiling on temporary capacity boost

    double baseDemand = 20.0; // this node's "typical" user demand at time-of-day multiplier = 1.0

    PriorityLoad ownDemand;   // this node's own users' demand this tick (time-of-day driven)
    PriorityLoad load;        // what's actually being served here right now (own + absorbed traffic)
    int userCount = 0;

    NodeStatus status = NodeStatus::ALIVE;
    int consecutiveOverloadTicks = 0;

    double currentLoad() const { return load.total(); }

    double utilization() const {
        return boostedCapacity > 0.0 ? currentLoad() / boostedCapacity : 0.0;
    }

    double spareCapacity() const {
        double spare = boostedCapacity - currentLoad();
        return spare > 0.0 ? spare : 0.0;
    }
};

} // namespace netguard

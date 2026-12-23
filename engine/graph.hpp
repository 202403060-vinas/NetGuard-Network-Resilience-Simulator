#pragma once
#include <unordered_map>
#include <vector>
#include "node.hpp"

namespace netguard {

struct Edge {
    int to;
    double distance;      // logical / physical hop distance
    double transferCost;  // cost per unit load rerouted across this link
};

class Graph {
public:
    std::unordered_map<int, Node> nodes;
    std::unordered_map<int, std::vector<Edge>> adjacency;

    void addNode(const Node& n) {
        nodes[n.id] = n;
        adjacency[n.id]; // ensure an (empty) adjacency entry exists
    }

    void addEdge(int a, int b, double distance, double transferCost) {
        adjacency[a].push_back({b, distance, transferCost});
        adjacency[b].push_back({a, distance, transferCost});
    }

    const std::vector<Edge>& neighbors(int id) const {
        return adjacency.at(id);
    }

    bool hasNode(int id) const {
        return nodes.count(id) > 0;
    }
};

} // namespace netguard

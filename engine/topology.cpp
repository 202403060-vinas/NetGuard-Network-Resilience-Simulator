#include "topology.hpp"

namespace netguard {

using namespace std;

Graph buildCampusTopology() {
    Graph g;

    auto add = [&](int id, const char* name, double capacity, double demand) {
        Node n;
        n.id = id;
        n.name = name;
        n.baseCapacity = capacity;
        n.boostedCapacity = capacity;
        n.baseDemand = demand;
        g.addNode(n);
    };

    // A small campus network: the main gate router and the academic-block core
    // act as natural hubs, so betweenness centrality has something interesting to find.
    add(0,  "Main-Gate-Router",    150, 40);
    add(1,  "Academic-Block-Core", 200, 60);
    add(2,  "CS-Department",       120, 70);
    add(3,  "ECE-Department",      100, 50);
    add(4,  "Library",             100, 55);
    add(5,  "Hostel-A",            120, 90);
    add(6,  "Hostel-B",            120, 85);
    add(7,  "Hostel-C",            100, 75);
    add(8,  "Cafeteria",            80, 45);
    add(9,  "Admin-Block",          90, 30);
    add(10, "Sports-Complex",       60, 20);
    add(11, "Auditorium",           80, 15);
    add(12, "Guest-House",          50, 10);
    add(13, "Medical-Center",       50, 12);

    // distance = relative hop/physical distance, transferCost = cost per Mbps rerouted
    g.addEdge(0, 1, 1, 1.0);
    g.addEdge(1, 2, 1, 1.0);
    g.addEdge(1, 3, 1, 1.0);
    g.addEdge(1, 4, 1, 1.0);
    g.addEdge(1, 9, 2, 1.5);
    g.addEdge(0, 5, 2, 1.2);
    g.addEdge(0, 6, 2, 1.2);
    g.addEdge(5, 6, 1, 0.8);
    g.addEdge(6, 7, 1, 0.8);
    g.addEdge(0, 8, 1, 1.0);
    g.addEdge(8, 5, 1, 0.9);
    g.addEdge(8, 6, 1, 0.9);
    g.addEdge(9, 11, 2, 1.5);
    g.addEdge(9, 12, 3, 2.0);
    g.addEdge(1, 10, 2, 1.3);
    g.addEdge(0, 13, 2, 1.4);
    g.addEdge(4, 10, 3, 1.8);

    return g;
}

} // namespace netguard

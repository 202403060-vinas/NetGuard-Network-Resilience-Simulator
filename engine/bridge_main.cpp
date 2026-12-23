#include "simulator.hpp"
#include "topology.hpp"
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

using namespace std;
using namespace netguard;

static bool applyCommand(Simulator& sim, const string& line) {
    istringstream iss(line);
    string cmd;
    iss >> cmd;
    if (cmd.empty() || cmd[0] == '#') return true;

    if (cmd == "tick") {
        int n = 1;
        if (!(iss >> n)) n = 1;
        if (n < 0 || n > 10000) return false;
        for (int i = 0; i < n; ++i) sim.tick();
        return true;
    }
    if (cmd == "fail") {
        int id;
        if (!(iss >> id) || !sim.hasNode(id)) return false;
        sim.failNode(id, "manual");
        return true;
    }
    if (cmd == "recover") {
        int id;
        if (!(iss >> id) || !sim.hasNode(id)) return false;
        sim.recoverNode(id);
        return true;
    }
    if (cmd == "disaster") {
        int n = 3;
        if (!(iss >> n)) n = 3;
        if (n < 1 || n > 14) return false;
        sim.triggerDisaster(n);
        return true;
    }
    return false;
}

int main(int argc, char** argv) {
    if (argc != 3 || string(argv[1]) != "--commands-file") {
        cerr << "Usage: netguard_bridge --commands-file <path>\n";
        return 2;
    }

    ifstream in(argv[2]);
    if (!in.is_open()) {
        cerr << "Could not open command file\n";
        return 3;
    }

    Simulator sim(buildCampusTopology());
    sim.recomputeCriticality();

    string line;
    while (getline(in, line)) {
        if (!applyCommand(sim, line)) {
            cerr << "Invalid command: " << line << "\n";
            return 4;
        }
    }

    cout << sim.exportStateJson();
    return 0;
}

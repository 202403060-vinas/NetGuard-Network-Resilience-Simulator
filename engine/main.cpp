#include "simulator.hpp"
#include "topology.hpp"
#include <iostream>
#include <sstream>

using namespace std;
using namespace netguard;

void printHelp() {
    cout <<
        "Commands:\n"
        "  tick [n]        advance the simulation by n ticks (default 1)\n"
        "  fail <id>       manually fail a node and reroute its traffic\n"
        "  recover <id>    bring a failed node back online\n"
        "  disaster [n]    fail a correlated cluster of n nearby nodes (default 3)\n"
        "  status          print every node's current state\n"
        "  report          print cost / SLA / critical-node summary\n"
        "  export <path>   write current state to a JSON file for the dashboard\n"
        "  help            show this message\n"
        "  quit            exit\n";
}

int main() {
    Simulator sim(buildCampusTopology());
    sim.recomputeCriticality();

    cout << "NetGuard -- Self-Healing Network Resilience Simulator\n";
    cout << "Type 'help' for commands. Try: tick 5, status, fail 1, tick 2, status, report\n\n";
    printHelp();

    string line;
    while (true) {
        cout << "\nnetguard> ";
        if (!getline(cin, line)) break;
        istringstream iss(line);
        string cmd;
        iss >> cmd;

        if (cmd.empty()) continue;
        if (cmd == "quit" || cmd == "exit") break;
        else if (cmd == "help") printHelp();
        else if (cmd == "tick") {
            int n = 1; iss >> n;
            for (int i = 0; i < n; i++) sim.tick();
            cout << "Advanced to tick " << sim.currentTick() << "\n";
        }
        else if (cmd == "fail") {
            int id;
            if (iss >> id) {
                if (!sim.hasNode(id)) cout << "No node with id " << id << ". Valid ids are 0-13 (see 'status').\n";
                else { sim.failNode(id); cout << "Node " << id << " failed; traffic rerouted.\n"; }
            }
            else cout << "Usage: fail <id>\n";
        }
        else if (cmd == "recover") {
            int id;
            if (iss >> id) {
                if (!sim.hasNode(id)) cout << "No node with id " << id << ". Valid ids are 0-13 (see 'status').\n";
                else sim.recoverNode(id);
            }
            else cout << "Usage: recover <id>\n";
        }
        else if (cmd == "disaster") {
            int n = 3; iss >> n;
            sim.triggerDisaster(n);
        }
        else if (cmd == "status") sim.printStatus();
        else if (cmd == "report") sim.printReport();
        else if (cmd == "export") {
            string path;
            iss >> path;
            if (path.empty()) path = "../dashboard/state.json";
            if (sim.exportState(path)) cout << "Exported to " << path << "\n";
            else cout << "Could not write to " << path << " -- check the path exists and is writable.\n";
        }
        else cout << "Unknown command '" << cmd << "'. Type 'help'.\n";
    }
    cout << "Goodbye.\n";
    return 0;
}

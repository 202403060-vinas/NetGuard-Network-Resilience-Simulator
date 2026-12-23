"""
NetGuard Multi-Scenario Simulation Runner
Executes diverse resilience scenarios against the C++ NetGuard engine,
extracts metrics, and produces comparative benchmark results.
"""

import subprocess
import os
import re
import json

ENGINE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "engine"))
DASHBOARD_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "dashboard"))
NETGUARD_EXE = os.path.join(ENGINE_DIR, "netguard.exe")

SCENARIOS = {
    "1_baseline_24h": {
        "title": "Scenario 1: Baseline 24-Hour Diurnal Cycle",
        "description": "Simulate a complete 24-hour cycle under normal operating conditions with no node failures.",
        "commands": [
            "tick 24",
            "status",
            "report",
            "export ../dashboard/state_baseline.json",
            "quit"
        ]
    },
    "2_core_node_failure": {
        "title": "Scenario 2: Critical Core Node Outage (Node 1 - Academic Block Core)",
        "description": "Fail the highest centrality node (Academic Block Core) at afternoon peak and observe dynamic Dijkstra rerouting.",
        "commands": [
            "tick 14",
            "status",
            "fail 1",
            "tick 2",
            "status",
            "report",
            "export ../dashboard/state_core_failure.json",
            "quit"
        ]
    },
    "3_cascading_burnout": {
        "title": "Scenario 3: Cascading Overload Burnout (Evening Peak Rush)",
        "description": "Fail residential core during evening peak (hour 19-21); adjacent nodes exceed 85% load and burn out across ticks.",
        "commands": [
            "tick 19",
            "fail 1",
            "tick 2",
            "status",
            "report",
            "export ../dashboard/state_cascade.json",
            "quit"
        ]
    },
    "4_correlated_disaster": {
        "title": "Scenario 4: Multi-Node Correlated Disaster (disaster 4)",
        "description": "Cluster disaster knocking out 4 topologically adjacent nodes simultaneously; evaluate SLA compliance drop.",
        "commands": [
            "tick 18",
            "disaster 4",
            "tick 3",
            "status",
            "report",
            "export ../dashboard/state_disaster.json",
            "quit"
        ]
    },
    "5_self_healing_recovery": {
        "title": "Scenario 5: Outage and Self-Healing Recovery",
        "description": "Fail critical node, run under degraded mode, then restore node online via self-healing recovery.",
        "commands": [
            "tick 12",
            "fail 1",
            "tick 2",
            "recover 1",
            "tick 2",
            "status",
            "report",
            "export ../dashboard/state_recovered.json",
            "quit"
        ]
    }
}

def parse_report(output):
    metrics = {
        "failure_events": 0,
        "rerouting_cost": 0.0,
        "unserved_demand": 0.0,
        "sla_compliance": 100.0,
        "top_critical": []
    }
    
    m_fail = re.search(r"Failure events:\s+(\d+)", output)
    if m_fail:
        metrics["failure_events"] = int(m_fail.group(1))
        
    m_cost = re.search(r"Total rerouting cost:\s+([\d\.]+)", output)
    if m_cost:
        metrics["rerouting_cost"] = float(m_cost.group(1))
        
    m_unserved = re.search(r"Total unserved demand:\s+([\d\.]+)", output)
    if m_unserved:
        metrics["unserved_demand"] = float(m_unserved.group(1))
        
    m_sla = re.search(r"Estimated SLA compliance:\s+([\d\.]+)%", output)
    if m_sla:
        metrics["sla_compliance"] = float(m_sla.group(1))
        
    crit_section = re.search(r"Top critical nodes \(betweenness centrality\):(.*?)(?:Recent events:|$)", output, re.DOTALL)
    if crit_section:
        lines = [l.strip() for l in crit_section.group(1).strip().split("\n") if l.strip()]
        for line in lines[:3]:
            metrics["top_critical"].append(line)
            
    return metrics

def run_all():
    print("=" * 70)
    print("NETGUARD - MULTI-SCENARIO SIMULATION SUITE")
    print("=" * 70)
    
    results = {}
    
    for key, sc in SCENARIOS.items():
        print(f"\n[RUNNING] {sc['title']}...")
        print(f"Details: {sc['description']}")
        
        input_data = "\n".join(sc["commands"]) + "\n"
        proc = subprocess.run(
            [NETGUARD_EXE],
            input=input_data,
            cwd=ENGINE_DIR,
            capture_output=True,
            text=True
        )
        
        output = proc.stdout
        metrics = parse_report(output)
        results[key] = {
            "title": sc["title"],
            "description": sc["description"],
            "metrics": metrics,
            "raw_output": output
        }
        
        print(f" -> Failures: {metrics['failure_events']} | Reroute Cost: {metrics['rerouting_cost']:.2f} | Unserved Demand: {metrics['unserved_demand']:.1f} Mbps | SLA: {metrics['sla_compliance']:.1f}%")
        if metrics["top_critical"]:
            print(f" -> Top Bottleneck: {metrics['top_critical'][0]}")

    print("\n" + "=" * 70)
    print("BENCHMARK COMPARISON TABLE")
    print("=" * 70)
    print(f"{'Scenario':<35} | {'Failures':<8} | {'Cost':<10} | {'Unserved':<12} | {'SLA %':<8}")
    print("-" * 70)
    for key, data in results.items():
        m = data["metrics"]
        short_title = data["title"].split(":")[1].strip()[:33]
        print(f"{short_title:<35} | {m['failure_events']:<8} | {m['rerouting_cost']:<10.2f} | {m['unserved_demand']:<10.1f}Mb | {m['sla_compliance']:<6.1f}%")
    print("=" * 70)

if __name__ == "__main__":
    run_all()

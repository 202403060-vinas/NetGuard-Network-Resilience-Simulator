package com.netguard.api.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.netguard.api.dto.CreateSimulationRequest;
import com.netguard.api.exception.ResourceNotFoundException;
import com.netguard.api.model.FailureEvent;
import com.netguard.api.model.Simulation;
import com.netguard.api.repository.FailureEventRepository;
import com.netguard.api.repository.SimulationRepository;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;

@Service
public class SimulationService {
    private final SimulationRepository simulations;
    private final FailureEventRepository events;
    private final CppEngineService engine;
    private final ObjectMapper mapper;

    public SimulationService(SimulationRepository simulations,
                             FailureEventRepository events,
                             CppEngineService engine,
                             ObjectMapper mapper) {
        this.simulations = simulations;
        this.events = events;
        this.engine = engine;
        this.mapper = mapper;
    }

    public Simulation create(CreateSimulationRequest request) {
        Simulation s = new Simulation();
        s.setName(request.name().trim());
        return simulations.save(s);
    }

    public List<Simulation> list() {
        return simulations.findAll();
    }

    public Simulation get(String id) {
        return simulations.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Simulation with id " + id + " not found"));
    }

    public String command(String id, String command) {
        Simulation s = get(id);
        String cleanCommand = validateAndNormalizeCommand(command);
        String existing = s.getCommands();
        s.setCommands(existing.isBlank() ? cleanCommand : existing + "\n" + cleanCommand);
        s.setUpdatedAt(Instant.now());
        simulations.save(s);
        recordEvent(id, cleanCommand);
        return replay(s.getCommands());
    }

    public String reset(String id) {
        Simulation s = get(id);
        s.setCommands("");
        s.setUpdatedAt(Instant.now());
        simulations.save(s);
        events.deleteBySimulationId(id);
        return replay("");
    }

    public String state(String id) {
        return replay(get(id).getCommands());
    }

    public JsonNode parseStateAfterCommand(String id, String command) {
        try {
            return mapper.readTree(command(id, command));
        } catch (Exception e) {
            throw new IllegalStateException("Could not parse simulation state JSON", e);
        }
    }

    public JsonNode parseState(String id) {
        try {
            return mapper.readTree(state(id));
        } catch (Exception e) {
            throw new IllegalStateException("Could not parse simulation state JSON", e);
        }
    }

    public List<FailureEvent> history(String id) {
        get(id); // Ensure simulation exists or throw 404
        return events.findBySimulationIdOrderByCreatedAtAsc(id);
    }

    private String replay(String commands) {
        return engine.replay(commands);
    }

    private void recordEvent(String id, String command) {
        String[] p = command.trim().split("\\s+");
        if ((p[0].equals("fail") || p[0].equals("recover")) && p.length >= 2) {
            try {
                events.save(new FailureEvent(id, Integer.parseInt(p[1]), p[0].toUpperCase()));
            } catch (NumberFormatException ignored) {}
        } else if (p[0].equals("disaster")) {
            events.save(new FailureEvent(id, -1, "DISASTER"));
        }
    }

    private String validateAndNormalizeCommand(String command) {
        if (command == null || command.isBlank()) {
            throw new IllegalArgumentException("Command cannot be empty");
        }
        String singleLine = command.strip().replace("\r", "").replace("\n", " ").trim();
        String[] p = singleLine.split("\\s+");
        if (p.length == 0) {
            throw new IllegalArgumentException("Command cannot be empty");
        }
        switch (p[0]) {
            case "tick" -> {
                int n = 1;
                if (p.length > 1) {
                    try {
                        n = Integer.parseInt(p[1]);
                    } catch (NumberFormatException e) {
                        throw new IllegalArgumentException("Invalid tick count: " + p[1]);
                    }
                }
                if (n < 0 || n > 10000) {
                    throw new IllegalArgumentException("Tick count must be between 0 and 10000");
                }
                return "tick " + n;
            }
            case "fail", "recover" -> {
                if (p.length != 2) {
                    throw new IllegalArgumentException(p[0] + " requires exactly 1 node id (e.g. '" + p[0] + " 1')");
                }
                int nodeId;
                try {
                    nodeId = Integer.parseInt(p[1]);
                } catch (NumberFormatException e) {
                    throw new IllegalArgumentException("Invalid node id: " + p[1]);
                }
                if (nodeId < 0) {
                    throw new IllegalArgumentException("Node id must be non-negative");
                }
                return p[0] + " " + nodeId;
            }
            case "disaster" -> {
                int n = 3;
                if (p.length > 1) {
                    try {
                        n = Integer.parseInt(p[1]);
                    } catch (NumberFormatException e) {
                        throw new IllegalArgumentException("Invalid disaster size: " + p[1]);
                    }
                }
                if (n < 1) {
                    throw new IllegalArgumentException("Disaster size must be at least 1");
                }
                return "disaster " + n;
            }
            default -> throw new IllegalArgumentException("Unsupported command '" + p[0] + "'. Allowed: tick, fail, recover, disaster.");
        }
    }
}


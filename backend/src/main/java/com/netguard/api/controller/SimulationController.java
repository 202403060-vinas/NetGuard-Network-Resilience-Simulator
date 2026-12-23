package com.netguard.api.controller;

import com.netguard.api.dto.CommandResponse;
import com.netguard.api.dto.CreateSimulationRequest;
import com.netguard.api.model.FailureEvent;
import com.netguard.api.model.Simulation;
import com.netguard.api.service.SimulationService;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/simulations")
public class SimulationController {
    private final SimulationService service;

    public SimulationController(SimulationService service) {
        this.service = service;
    }

    @PostMapping
    public Simulation create(@Valid @RequestBody CreateSimulationRequest request) {
        return service.create(request);
    }

    @GetMapping
    public java.util.List<Simulation> list() {
        return service.list();
    }

    @GetMapping("/{id}")
    public ResponseEntity<Simulation> get(@PathVariable String id) {
        return ResponseEntity.ok(service.get(id));
    }

    @GetMapping("/{id}/state")
    public ResponseEntity<String> state(@PathVariable String id) {
        return ResponseEntity.ok().header("Content-Type", "application/json").body(service.state(id));
    }

    @GetMapping("/{id}/history")
    public List<FailureEvent> history(@PathVariable String id) {
        return service.history(id);
    }

    @PostMapping("/{id}/tick")
    public CommandResponse tick(@PathVariable String id, @RequestParam(defaultValue = "1") int n) {
        String command = "tick " + n;
        return new CommandResponse(id, command, service.parseStateAfterCommand(id, command));
    }

    @PostMapping("/{id}/fail/{nodeId}")
    public CommandResponse fail(@PathVariable String id, @PathVariable int nodeId) {
        String command = "fail " + nodeId;
        return new CommandResponse(id, command, service.parseStateAfterCommand(id, command));
    }

    @PostMapping("/{id}/recover/{nodeId}")
    public CommandResponse recover(@PathVariable String id, @PathVariable int nodeId) {
        String command = "recover " + nodeId;
        return new CommandResponse(id, command, service.parseStateAfterCommand(id, command));
    }

    @PostMapping("/{id}/disaster")
    public CommandResponse disaster(@PathVariable String id, @RequestParam(defaultValue = "3") int size) {
        String command = "disaster " + size;
        return new CommandResponse(id, command, service.parseStateAfterCommand(id, command));
    }

    @PostMapping("/{id}/reset")
    public ResponseEntity<String> reset(@PathVariable String id) {
        return ResponseEntity.ok().header("Content-Type", "application/json").body(service.reset(id));
    }
}

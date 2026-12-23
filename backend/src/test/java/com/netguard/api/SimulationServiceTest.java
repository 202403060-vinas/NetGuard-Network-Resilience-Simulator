package com.netguard.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.netguard.api.dto.CreateSimulationRequest;
import com.netguard.api.exception.ResourceNotFoundException;
import com.netguard.api.model.Simulation;
import com.netguard.api.repository.FailureEventRepository;
import com.netguard.api.repository.SimulationRepository;
import com.netguard.api.service.CppEngineService;
import com.netguard.api.service.SimulationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class SimulationServiceTest {

    @Mock
    private SimulationRepository simulations;

    @Mock
    private FailureEventRepository events;

    @Mock
    private CppEngineService engine;

    private SimulationService service;

    @BeforeEach
    void setUp() {
        service = new SimulationService(simulations, events, engine, new ObjectMapper());
    }

    @Test
    void testCreateSimulation() {
        Simulation sim = new Simulation();
        sim.setName("Campus Sim");
        when(simulations.save(any(Simulation.class))).thenReturn(sim);

        Simulation created = service.create(new CreateSimulationRequest("Campus Sim"));
        assertNotNull(created);
        assertEquals("Campus Sim", created.getName());
    }

    @Test
    void testGetSimulationNotFoundThrows404() {
        when(simulations.findById("sim-999")).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class, () -> service.get("sim-999"));
    }

    @Test
    void testValidateCommandRejectsInvalidCommands() {
        Simulation sim = new Simulation();
        sim.setName("Test");
        when(simulations.findById("sim-1")).thenReturn(Optional.of(sim));

        assertThrows(IllegalArgumentException.class, () -> service.command("sim-1", ""));
        assertThrows(IllegalArgumentException.class, () -> service.command("sim-1", "hack 123"));
        assertThrows(IllegalArgumentException.class, () -> service.command("sim-1", "tick -5"));
        assertThrows(IllegalArgumentException.class, () -> service.command("sim-1", "fail"));
        assertThrows(IllegalArgumentException.class, () -> service.command("sim-1", "fail -1"));
        assertThrows(IllegalArgumentException.class, () -> service.command("sim-1", "disaster 0"));
    }

    @Test
    void testResetSimulationClearsCommandsAndEvents() {
        Simulation sim = new Simulation();
        sim.setName("Test");
        sim.setCommands("tick 5\nfail 1");
        when(simulations.findById("sim-1")).thenReturn(Optional.of(sim));
        when(engine.replay("")).thenReturn("{\"tick\":0}");

        String result = service.reset("sim-1");
        assertEquals("{\"tick\":0}", result);
        assertEquals("", sim.getCommands());
        verify(events).deleteBySimulationId("sim-1");
        verify(simulations).save(sim);
    }
}



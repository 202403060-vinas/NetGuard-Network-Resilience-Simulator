package com.netguard.api.repository;

import com.netguard.api.model.Simulation;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface SimulationRepository extends MongoRepository<Simulation, String> {
}

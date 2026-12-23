package com.netguard.api.repository;

import com.netguard.api.model.FailureEvent;
import org.springframework.data.mongodb.repository.MongoRepository;
import java.util.List;

public interface FailureEventRepository extends MongoRepository<FailureEvent, String> {
    List<FailureEvent> findBySimulationIdOrderByCreatedAtAsc(String simulationId);
    void deleteBySimulationId(String simulationId);
}

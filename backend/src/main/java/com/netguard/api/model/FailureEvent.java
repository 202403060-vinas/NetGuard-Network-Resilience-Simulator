package com.netguard.api.model;

import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;

@Document(collection = "failure_events")
public class FailureEvent {
    @Id
    private String id;

    @Indexed
    private String simulationId;

    private Integer nodeId;

    private String action;

    @CreatedDate
    private Instant createdAt = Instant.now();

    protected FailureEvent() {}

    public FailureEvent(String simulationId, Integer nodeId, String action) {
        this.simulationId = simulationId;
        this.nodeId = nodeId;
        this.action = action;
        this.createdAt = Instant.now();
    }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getSimulationId() { return simulationId; }
    public void setSimulationId(String simulationId) { this.simulationId = simulationId; }
    public Integer getNodeId() { return nodeId; }
    public void setNodeId(Integer nodeId) { this.nodeId = nodeId; }
    public String getAction() { return action; }
    public void setAction(String action) { this.action = action; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}

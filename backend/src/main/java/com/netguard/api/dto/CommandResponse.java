package com.netguard.api.dto;

public record CommandResponse(String simulationId, String command, Object state) {}

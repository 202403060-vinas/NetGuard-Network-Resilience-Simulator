package com.netguard.api.dto;

import jakarta.validation.constraints.NotBlank;

public record CreateSimulationRequest(@NotBlank String name) {}

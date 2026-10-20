package com.example.demo.dto.vnf;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
public record ScaleVnfRequest(
        @Min(0) @Max(50) int replicas
) {
}
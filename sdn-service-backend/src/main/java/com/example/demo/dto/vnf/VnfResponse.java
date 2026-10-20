package com.example.demo.dto.vnf;
import java.time.Instant;
public record VnfResponse(
        Long id,
        String name,
        String type,
        String image,
        String version,
        String status,
        String health,
        int replicas,
        double cpuCores,
        int memoryMb,
        double loadPercent,
        double throughputMbps,
        Instant createdAt,
        Instant updatedAt
) {
}
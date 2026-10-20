

package com.example.demo.dto.vnf;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
public record CreateVnfRequest(
        @NotBlank String name,
        @NotBlank String type,
        String image,
        String version,
        @Min(1) Integer replicas,
        Double cpuCores,
        @Min(128) Integer memoryMb
) {
    public CreateVnfRequest {
        image = image == null || image.isBlank() ? "sdn/" + type.toLowerCase() + ":latest" : image;
        version = version == null || version.isBlank() ? "latest" : version;
        replicas = replicas == null ? 1 : replicas;
        cpuCores = cpuCores == null ? 1.0 : cpuCores;
        memoryMb = memoryMb == null ? 512 : memoryMb;
    }
}
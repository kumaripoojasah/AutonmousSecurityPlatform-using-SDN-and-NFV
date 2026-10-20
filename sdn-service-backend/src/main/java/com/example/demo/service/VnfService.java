package com.example.demo.service;
import com.example.demo.dto.vnf.CreateVnfRequest;
import com.example.demo.dto.vnf.ScaleVnfRequest;
import com.example.demo.dto.vnf.VnfResponse;
import jakarta.annotation.PostConstruct;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
/**
 * VNF control-plane registry used by the presentation and local demo.
 *
 * Replace this registry with a JPA repository or an NFV orchestrator client
 * when the deployment environment provides a durable VNF inventory.
 */
@Service
public class VnfService {
    private final Map<Long, VnfState> inventory = new ConcurrentHashMap<>();
    private final AtomicLong ids = new AtomicLong(100);
    @PostConstruct
    void seedDemoInventory() {
        createSeed(101L, "Edge Firewall", "FIREWALL", "sdn/firewall:2.4", 2, 2.0, 1024);
        createSeed(102L, "Network IDS", "IDS", "sdn/ids:1.8", 1, 1.5, 768);
        createSeed(103L, "Deep Packet Inspector", "DPI", "sdn/dpi:1.2", 2, 2.0, 1536);
        createSeed(104L, "NAT Gateway", "NAT", "sdn/nat:3.1", 1, 1.0, 512);
        ids.set(104L);
    }
    public List<VnfResponse> list() {
        return inventory.values().stream()
                .sorted(Comparator.comparing(VnfState::id))
                .map(this::toResponse)
                .toList();
    }
    public VnfResponse create(CreateVnfRequest request) {
        long id = ids.incrementAndGet();
        Instant now = Instant.now();
        VnfState state = new VnfState(
                id,
                request.name(),
                request.type().trim().toUpperCase(),
                request.image(),
                request.version(),
                request.replicas(),
                request.cpuCores(),
                request.memoryMb(),
                now,
                now
        );
        inventory.put(id, state);
        return toResponse(state);
    }
    public VnfResponse scale(long id, ScaleVnfRequest request) {
        VnfState state = require(id);
        state.replicas = request.replicas();
        state.updatedAt = Instant.now();
        return toResponse(state);
    }
    public void delete(long id) {
        if (inventory.remove(id) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "VNF not found: " + id);
        }
    }
    private VnfState require(long id) {
        VnfState state = inventory.get(id);
        if (state == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "VNF not found: " + id);
        }
        return state;
    }
    private VnfResponse toResponse(VnfState state) {
        boolean running = state.replicas > 0;
        long fiveSecondTick = Instant.now().getEpochSecond() / 5;
        double load = running
                ? 24.0 + Math.floorMod(fiveSecondTick + state.id * 7, 54) + state.replicas * 2.5
                : 0.0;
        double throughput = running
                ? Math.round((state.replicas * 42.0 + load * 0.8) * 10.0) / 10.0
                : 0.0;
        return new VnfResponse(
                state.id,
                state.name,
                state.type,
                state.image,
                state.version,
                running ? "RUNNING" : "STOPPED",
                running ? "HEALTHY" : "OFFLINE",
                state.replicas,
                state.cpuCores,
                state.memoryMb,
                Math.min(load, 99.0),
                throughput,
                state.createdAt,
                state.updatedAt
        );
    }
    private void createSeed(
            long id,
            String name,
            String type,
            String image,
            int replicas,
            double cpuCores,
            int memoryMb
    ) {
        Instant now = Instant.now();
        inventory.put(id, new VnfState(
                id, name, type, image, "stable", replicas, cpuCores, memoryMb, now, now
        ));
    }
    private static final class VnfState {
        private final long id;
        private final String name;
        private final String type;
        private final String image;
        private final String version;
        private volatile int replicas;
        private final double cpuCores;
        private final int memoryMb;
        private final Instant createdAt;
        private volatile Instant updatedAt;
        private VnfState(
                long id,
                String name,
                String type,
                String image,
                String version,
                int replicas,
                double cpuCores,
                int memoryMb,
                Instant createdAt,
                Instant updatedAt
        ) {
            this.id = id;
            this.name = name;
            this.type = type;
            this.image = image;
            this.version = version;
            this.replicas = replicas;
            this.cpuCores = cpuCores;
            this.memoryMb = memoryMb;
            this.createdAt = createdAt;
            this.updatedAt = updatedAt;
        }
        private long id() {
            return id;
        }
    }
}
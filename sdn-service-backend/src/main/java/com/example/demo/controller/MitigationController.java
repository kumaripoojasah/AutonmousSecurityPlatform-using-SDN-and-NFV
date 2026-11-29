// UPDATED FILE — replaces:
// sdn-service-backend/src/main/java/com/example/demo/controller/MitigationController.java
//
// WHAT CHANGED vs. your original file:
//   1. Added imports for Attack, MitigationAction, Network entities/repos and SdnControllerClient
//   2. Added AgentBlockRequest import (new DTO — see AgentBlockRequest.java in this same folder)
//   3. Added POST /api/mitigations/agent-block — this is the ONLY new endpoint
//   4. Added a small private helper getOrCreateDefaultNetwork(), because your
//      MitigationAction entity requires a linked Attack, and Attack requires a
//      linked Network (both non-nullable) — so we need a Network + Attack row
//      to exist before we can save a MitigationAction.
//   5. Your two existing endpoints (GET / and GET /{id}) are untouched.

package com.example.demo.controller;

import com.example.demo.dto.mitigation.AgentBlockRequest;
import com.example.demo.dto.mitigation.MitigationActionResponse;
import com.example.demo.entity.Attack;
import com.example.demo.entity.MitigationAction;
import com.example.demo.entity.Network;
import com.example.demo.repository.AttackRepository;
import com.example.demo.repository.MitigationActionRepository;
import com.example.demo.repository.NetworkRepository;
import com.example.demo.service.MitigationService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;
import com.example.demo.kafka.event.TrafficEvent; //temporarily added by khushi for nfv endpoint

@RestController
@RequestMapping("/api/mitigations")
@RequiredArgsConstructor
@Slf4j
public class MitigationController {

    private final MitigationService mitigationService;

    // --- newly wired-in dependencies, all reused from your existing codebase ---
    private final AttackRepository attackRepository;
    private final MitigationActionRepository mitigationActionRepository;
    private final NetworkRepository networkRepository;
    private final SdnControllerClient sdnControllerClient;

    @GetMapping
    public List<MitigationActionResponse> getRecentActions() {
        return mitigationService.getRecentActions();
    }

    @GetMapping("/{id}")
    public MitigationActionResponse getAction(
            @PathVariable Long id) {

        return mitigationService.getActionById(id);
    }
    //ADDED BY KHUSHI THE VNF ENDPOINT FOR BLOCKING IP
    @PostMapping("/test-vnf-block")
    public ResponseEntity<String> testVnfBlock() {

        TrafficEvent event = TrafficEvent.builder()
                .deviceId("nfv-test")
                .sourceIp("10.0.0.5")
                .destinationIp("10.0.0.6")
                .packetCount(100L)
                .byteCount(5000L)
                .protocol("TCP")
                .build();

        mitigationService.executeMitigation(
                "BLOCK_IP",
                event
        );

        return ResponseEntity.ok("NFV BLOCK test triggered");
    }

    /**
     * NEW — called by the Python agentic-service's Enforcement node.
     * Reuses your existing, already-tested SdnControllerClient rather than
     * having the SDN controller talked to from two different languages.
     */
    @PostMapping("/agent-block")

    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST')")
    public ResponseEntity<MitigationActionResponse> agentBlock(@RequestBody AgentBlockRequest request) {

        log.info("Agent-triggered block requested for IP {} (confidence {})",
                request.getIp(), request.getConfidence());

        // 1. Create the Attack record this mitigation will be linked to
        //    (MitigationAction.attack is non-nullable in your entity).
        Network network = getOrCreateDefaultNetwork();

        Attack attack = Attack.builder()
                .network(network)
                .attackType(Attack.AttackType.TRAFFIC_ANOMALY)
                .sourceIp(request.getIp())
                .severity(request.getConfidence() != null && request.getConfidence() >= 0.85
                        ? Attack.Severity.HIGH : Attack.Severity.MEDIUM)
                .confidence(request.getConfidence())
                .status(Attack.AttackStatus.MITIGATING)
                .description(request.getReasoningTrace())
                .build();
        attack = attackRepository.save(attack);

        // 2. Call the SDN controller through your existing client
        boolean blocked = sdnControllerClient.blockIpAddress(request.getIp());

        // 3. Save the mitigation action, linked to the attack above
        MitigationAction action = MitigationAction.builder()
                .attack(attack)
                .actionType(MitigationAction.ActionType.BLOCK_IP)
                .actionTarget(request.getIp())
                .status(blocked ? MitigationAction.ActionStatus.APPLIED : MitigationAction.ActionStatus.FAILED)
                .executedAt(LocalDateTime.now())
                .executionDetails(request.getReasoningTrace())
                .build();
        action = mitigationActionRepository.save(action);

        attack.setStatus(blocked ? Attack.AttackStatus.MITIGATED : Attack.AttackStatus.FAILED);
        attackRepository.save(attack);

        MitigationActionResponse response = MitigationActionResponse.builder()
                .id(action.getId())
                .attackId(attack.getId())
                .actionType(action.getActionType().name())
                .actionTarget(action.getActionTarget())
                .actionValue(action.getActionValue())
                .status(action.getStatus().name())
                .executedAt(action.getExecutedAt())
                .executionDetails(action.getExecutionDetails())
                .build();

        return ResponseEntity.ok(response);
    }

    /**
     * Your Attack entity requires a non-null Network. For agent-triggered
     * blocks we don't have a "real" network selected yet, so we reuse (or
     * create once) a single placeholder Network row. Replace this once
     * Nisha's Mininet/AWS setup gives you real Network records to attach to.
     */
    private Network getOrCreateDefaultNetwork() {
        return networkRepository.findAll().stream()
                .filter(n -> "agent-default".equals(n.getEnvironment()))
                .findFirst()
                .orElseGet(() -> networkRepository.save(
                        Network.builder()
                                .name("Agent Default Network")
                                .environment("agent-default")
                                .description("Auto-created placeholder network for agent-triggered mitigations.")
                                .status(Network.NetworkStatus.ACTIVE)
                                .build()
                ));
    }
}

package com.example.demo.service;

import com.example.demo.client.FirewallVnfClient;
import com.example.demo.ids.IdsProperties;
import com.example.demo.ids.PipelineMetrics;
import com.example.demo.ids.policy.Allowlist;
import com.example.demo.ids.policy.BlockRegistry;
import com.example.demo.ids.policy.PolicyDecision;
import com.example.demo.ids.window.WindowFeatures;
import org.springframework.scheduling.annotation.Scheduled;
import com.example.demo.dto.mitigation.MitigationActionResponse;
import com.example.demo.entity.MitigationAction;
import com.example.demo.kafka.event.TrafficEvent;
import com.example.demo.repository.MitigationActionRepository;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
@RequiredArgsConstructor
public class MitigationService {

    private static final Logger logger = LoggerFactory.getLogger(MitigationService.class);
    private final MitigationActionRepository mitigationActionRepository;
    private final FirewallVnfClient firewallVnfClient;
    private final BlockRegistry blockRegistry;
    private final IdsProperties idsProps;
    private final PipelineMetrics metrics;

    // --- Query Methods (Your Pre-Defined Logic) ---

    public List<MitigationActionResponse> getRecentActions() {
        return mitigationActionRepository
                .findTop10ByOrderByExecutedAtDesc()
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public MitigationActionResponse getActionById(Long id) {
        MitigationAction action = mitigationActionRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Mitigation action not found: " + id));

        return toResponse(action);
    }

    /**
     * Legacy, manually-triggered test hook. Live IDS decisions use execute(PolicyDecision, WindowFeatures)
     * so score, confirmation, allowlist, rate-limit, and TTL policy are applied first.
     */
    public void executeMitigation(String action, TrafficEvent rawEvent) {
        if (rawEvent == null) {
            logger.warn("Legacy mitigation request ignored because its event is missing");
            return;
        }

        if ("BLOCK_IP".equalsIgnoreCase(action)) {
            String ip = rawEvent.getSourceIp();
            if (idsProps.policy().mode() != IdsProperties.Mode.ENFORCE) {
                logger.warn("Legacy test block suppressed target={} (mode is not ENFORCE)", ip);
                return;
            }
            if (ip == null || ip.isBlank() || Allowlist.matches(ip, idsProps.policy().allowlist())) {
                logger.warn("Legacy test block suppressed for invalid or allowlisted target");
                return;
            }
            logger.warn("Manual test block requested for target={}", ip);
            firewallVnfClient.blockIp(ip);
            return;
        }

        if ("MODEL_SERVICE_DOWN".equalsIgnoreCase(action)) {
            logger.error("ML model service unavailable; device {} was not classified",
                    rawEvent.getDeviceId());
        } else if ("ALERT_AND_MONITOR".equalsIgnoreCase(action)) {
            logger.info("Suspicious activity monitored for device {}", rawEvent.getDeviceId());
        } else {
            logger.info("No legacy mitigation action required");
        }
    }

    // --- Helper Converter ---

    // ------------------------------------------------------------------
    // IDS pipeline entry point: PolicyDecision -> action (+ structured audit log)
    // ------------------------------------------------------------------
    public void execute(PolicyDecision d, WindowFeatures w) {
        metrics.inc("ids.policy.decision." + d.action());
        logger.info("ids_decision window={} action={} class={} score={} streak={} target={} reason=\"{}\"",
                w.windowStart(), d.action(), d.label(), d.score(), d.streak(), d.target(), d.reason());

        switch (d.action()) {
            case BLOCK_IP -> blockIp(d, w);
            case MODEL_SERVICE_DOWN -> logger.error("ids_model_down window={} - window NOT classified; "
                    + "this is not a clean result", w.windowStart());
            case ALERT -> logger.warn("ids_alert window={} class={} score={} top_src={}",
                    w.windowStart(), d.label(), d.score(), w.context().topSrcIp());
            case NO_ACTION -> { }
        }
    }

    private void blockIp(PolicyDecision d, WindowFeatures w) {
        // defence in depth: enforcement is impossible unless the operator switched mode to ENFORCE
        if (idsProps.policy().mode() != IdsProperties.Mode.ENFORCE) {
            logger.warn("ids_block_suppressed target={} (mode is not ENFORCE)", d.target());
            return;
        }
        try {
            firewallVnfClient.blockIp(d.target());
            long expires = System.currentTimeMillis() + d.ttlSec() * 1000;
            blockRegistry.add(d.target(), expires);
            metrics.inc("ids.mitigation.blocks");
            logger.warn("ids_rule_installed target={} ttl_sec={} class={} window={}",
                    d.target(), d.ttlSec(), d.label(), w.windowStart());
        } catch (RuntimeException e) {
            metrics.inc("ids.mitigation.errors");
            logger.error("ids_rule_failed target={} error={}", d.target(), e.toString());
        }
    }

    /** Rule expiry: every 5 s, unblock IPs whose TTL has elapsed. */
    @Scheduled(fixedDelay = 5000)
    public void expireBlocks() {
        try {
            for (String ip : blockRegistry.expired(System.currentTimeMillis())) {
                if (unblock(ip)) logger.info("ids_rule_expired target={}", ip);
            }
        } catch (RuntimeException e) {
            logger.error("ids_expiry_error {}", e.toString());
        }
    }

    /** Manual rollback of one IP. Returns true if the firewall accepted the unblock. */
    public boolean unblock(String ip) {
        try {
            firewallVnfClient.unblockIp(ip);
            blockRegistry.remove(ip);
            metrics.inc("ids.mitigation.unblocks");
            return true;
        } catch (RuntimeException e) {
            metrics.inc("ids.mitigation.errors");
            logger.error("ids_unblock_failed target={} error={}", ip, e.toString());
            return false; // stays in registry; expiry sweep retries
        }
    }

    public java.util.Map<String, Long> activeBlocks() { return blockRegistry.all(); }

    public int rollbackAll() {
        int ok = 0;
        for (String ip : blockRegistry.all().keySet()) if (unblock(ip)) ok++;
        return ok;
    }

    private MitigationActionResponse toResponse(MitigationAction action) {
        return MitigationActionResponse.builder()
                .id(action.getId())
                .attackId(action.getAttack() != null ? action.getAttack().getId() : null)
                .actionType(action.getActionType().name())
                .actionTarget(action.getActionTarget())
                .actionValue(action.getActionValue())
                .status(action.getStatus().name())
                .executedAt(action.getExecutedAt())
                .executionDetails(action.getExecutionDetails())
                .build();
    }
}

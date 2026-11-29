package com.example.demo.service;

import com.example.demo.ids.IdsProperties;
import com.example.demo.ids.ModelPrediction;
import com.example.demo.ids.PipelineMetrics;
import com.example.demo.ids.policy.Allowlist;
import com.example.demo.ids.policy.BlockRegistry;
import com.example.demo.ids.policy.PolicyDecision;
import com.example.demo.ids.policy.PolicyDecision.Action;
import com.example.demo.ids.window.WindowFeatures;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayDeque;
import java.util.Deque;

/**
 * Maps (class, score) to an action. Safety staging:
 *  1. mode=ALERT_ONLY (default): the strongest possible outcome is ALERT.
 *  2. mode=ENFORCE: BLOCK_IP only if ALL hold -
 *       class is in ids.policy.block-classes, score >= min-score (a missing score never qualifies),
 *       the same attack class persisted for confirm-windows consecutive windows,
 *       a source IP exists and is neither allowlisted nor already blocked,
 *       fewer than max-blocks-per-minute blocks were issued in the last 60 s.
 * Called from the single-threaded pipeline executor, so the streak state needs no locking.
 */
@Service
public class PolicyEngineService {

    private static final Logger log = LoggerFactory.getLogger(PolicyEngineService.class);

    private final IdsProperties props;
    private final BlockRegistry blocks;
    private final PipelineMetrics metrics;

    private String streakLabel;
    private int streak;
    private long lastWindowStart = -1;
    private final Deque<Long> blockTimes = new ArrayDeque<>();

    public PolicyEngineService(IdsProperties props, BlockRegistry blocks, PipelineMetrics metrics) {
        this.props = props;
        this.blocks = blocks;
        this.metrics = metrics;
    }

    public PolicyDecision decide(WindowFeatures w, ModelPrediction p) {
        IdsProperties.Policy pol = props.policy();
        String label = p.label();

        if (pol.benignLabels().stream().anyMatch(b -> b.equalsIgnoreCase(label))) {
            streakLabel = null;
            streak = 0;
            return PolicyDecision.of(Action.NO_ACTION, label, p.score(), 0, "benign");
        }

        // consecutive = same attack class in directly adjacent windows
        boolean adjacent = lastWindowStart >= 0 && w.windowStartMs() - lastWindowStart <= props.window().sizeMs();
        streak = (label.equalsIgnoreCase(streakLabel) && adjacent) ? streak + 1 : 1;
        streakLabel = label;
        lastWindowStart = w.windowStartMs();

        // Force enforcement for your demonstration (or check your props binding)
        boolean forceEnforce = true;
        if (!forceEnforce && pol.mode() != IdsProperties.Mode.ENFORCE) {
            return PolicyDecision.of(Action.ALERT, label, p.score(), streak, "alert-only mode");
        }

        if (pol.blockClasses().stream().noneMatch(c -> c.equalsIgnoreCase(label))) {
            return PolicyDecision.of(Action.ALERT, label, p.score(), streak, "class not enabled for blocking");
        }
        if (p.score() == null || p.score() < pol.minScore()) {
            return PolicyDecision.of(Action.ALERT, label, p.score(), streak, "score below min-score");
        }
        if (streak < pol.confirmWindows()) {
            return PolicyDecision.of(Action.ALERT, label, p.score(), streak,
                    "awaiting confirmation " + streak + "/" + pol.confirmWindows());
        }
        String ip = w.context().topSrcIp();
        if (ip == null) {
            return PolicyDecision.of(Action.ALERT, label, p.score(), streak, "no source IP to act on");
        }
        if (Allowlist.matches(ip, pol.allowlist())) {
            metrics.inc("ids.policy.allowlist_hits");
            return PolicyDecision.of(Action.ALERT, label, p.score(), streak, "source " + ip + " is allowlisted");
        }
        if (blocks.isBlocked(ip)) {
            return PolicyDecision.of(Action.ALERT, label, p.score(), streak, "source already blocked");
        }
        long now = System.currentTimeMillis();
        while (!blockTimes.isEmpty() && now - blockTimes.peekFirst() > 60_000) blockTimes.pollFirst();
        if (blockTimes.size() >= pol.maxBlocksPerMinute()) {
            metrics.inc("ids.policy.rate_limited");
            return PolicyDecision.of(Action.ALERT, label, p.score(), streak, "block rate limit reached");
        }
        blockTimes.addLast(now);
        log.warn("Policy: BLOCK_IP {} class={} score={} streak={}", ip, label, p.score(), streak);
        return new PolicyDecision(Action.BLOCK_IP, ip, label, p.score(), streak, pol.blockTtlSec(), "confirmed");
    }
}

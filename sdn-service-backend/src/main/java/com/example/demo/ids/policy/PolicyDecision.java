package com.example.demo.ids.policy;

public record PolicyDecision(Action action, String target, String label, Double score,
                             int streak, long ttlSec, String reason) {

    public enum Action { NO_ACTION, ALERT, BLOCK_IP, MODEL_SERVICE_DOWN }

    public static PolicyDecision of(Action a, String label, Double score, int streak, String reason) {
        return new PolicyDecision(a, null, label, score, streak, 0, reason);
    }
}

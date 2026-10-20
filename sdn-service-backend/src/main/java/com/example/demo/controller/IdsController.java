package com.example.demo.controller;

import com.example.demo.ids.FeatureSchema;
import com.example.demo.ids.IdsProperties;
import com.example.demo.ids.PipelineMetrics;
import com.example.demo.service.DecisionModelService;
import com.example.demo.service.MitigationService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

/** Operations endpoints: status/metrics (GET, any authenticated user) and rollback (POST, ADMIN). */
@RestController
@RequestMapping("/api/ids")
@RequiredArgsConstructor
public class IdsController {

    private final PipelineMetrics metrics;
    private final IdsProperties props;
    private final DecisionModelService model;
    private final MitigationService mitigation;

    @GetMapping("/status")
    public Map<String, Object> status() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("schema_version", FeatureSchema.VERSION);
        out.put("feature_names", FeatureSchema.FEATURE_NAMES);
        out.put("policy_mode", props.policy().mode());
        out.put("model_enabled", model.isEnabled());
        out.put("window_size_ms", props.window().sizeMs());
        out.put("active_blocks", mitigation.activeBlocks());
        out.put("metrics", metrics.snapshot());
        return out;
    }

    /** POST /api/ids/rollback            -> unblock everything this pipeline blocked
     *  POST /api/ids/rollback?ip=1.2.3.4 -> unblock one IP */
    @PostMapping("/rollback")
    public ResponseEntity<Map<String, Object>> rollback(@RequestParam(required = false) String ip) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (ip != null) out.put("unblocked", mitigation.unblock(ip) ? 1 : 0);
        else out.put("unblocked", mitigation.rollbackAll());
        out.put("remaining", mitigation.activeBlocks());
        return ResponseEntity.ok(out);
    }
}

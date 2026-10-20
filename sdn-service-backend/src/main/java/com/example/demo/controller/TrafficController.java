package com.example.demo.controller;

import com.example.demo.dto.traffic.ModelInputFeatures;
import com.example.demo.dto.traffic.TrafficResponse;
import com.example.demo.service.LiveTelemetryService;
import com.example.demo.service.TrafficService;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;

@RestController
@RequestMapping("/api/traffic")
@RequiredArgsConstructor
@CrossOrigin(origins = "*") // Allows cross-origin requests from the React frontend
public class TrafficController {

    private final TrafficService trafficService;
    private final LiveTelemetryService liveTelemetryService;

    @GetMapping("/device/{deviceId}")
    public List<TrafficResponse> getTraffic(
            @PathVariable Long deviceId,

            @RequestParam
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME)
            LocalDateTime start,

            @RequestParam
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME)
            LocalDateTime end) {

        return trafficService.getDeviceTraffic(deviceId, start, end);
    }

    /** Latest closed 1 s window as a dashboard row (featureVector = the 11 features). */
    @GetMapping("/live")
    public ResponseEntity<TrafficResponse> getLiveTrafficStats() {
        return ResponseEntity.ok(liveTelemetryService.getTraffic());
    }

    /** Latest closed window: the 11 canonical features by name plus time metadata. */
    @GetMapping("/traffic")
    public ResponseEntity<ModelInputFeatures> getTrafficStats() {
        return ResponseEntity.ok(liveTelemetryService.getFeatures());
    }
}

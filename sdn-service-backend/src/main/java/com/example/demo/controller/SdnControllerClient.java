package com.example.demo.controller;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;

import java.util.Map;

@Service
@RequiredArgsConstructor
@Slf4j
public class SdnControllerClient {

    private final WebClient.Builder webClientBuilder;

    public boolean blockIpAddress(String targetIp) {
        try {
            // Local run payload pointing directly to your local FastAPI VNF agent on port 8085
            Map<String, Object> requestBody = Map.of(
                    "sourceIp", targetIp,
                    "action", "BLOCK",
                    "reason", "Triggered by Spring Boot mitigation engine"
            );

            String response = webClientBuilder.build()
                    .post()
                    .uri("http://localhost:8085/firewall/block")
                    .bodyValue(requestBody)
                    .retrieve()
                    .bodyToMono(String.class)
                    .block(); // Blocking call to wait for ACK

            log.info("Successfully pushed block rule to local VNF agent for IP: {}", targetIp);
            return true;
        } catch (Exception e) {
            log.error("Failed to push block rule to local VNF agent for IP: {}", targetIp, e);
            return false;
        }
    }
}


// real-time
//package com.example.demo.controller;
//
//
//import lombok.RequiredArgsConstructor;
//import lombok.extern.slf4j.Slf4j;
//import org.springframework.stereotype.Service;
//import org.springframework.web.reactive.function.client.WebClient;
//
//import java.util.Map;
//
//@Service
//@RequiredArgsConstructor
//@Slf4j
//public class SdnControllerClient {
//
//    private final WebClient.Builder webClientBuilder;
//
//    public boolean blockIpAddress(String targetIp) {
//        try {
//            // Adjust the URL to match your SDN Controller REST API endpoint
//            Map<String, Object> requestBody = Map.of(
//                    "targetIp", targetIp,
//                    "action", "DROP",
//                    "priority", 100
//            );
//
//            String response = webClientBuilder.build()
//                    .post()
//                    .uri("http://localhost:8181/restconf/config/sdn/flow-rule")
//                    .bodyValue(requestBody)
//                    .retrieve()
//                    .bodyToMono(String.class)
//                    .block(); // Blocking call to wait for ACK
//
//            log.info("Successfully pushed block rule to SDN Controller for IP: {}", targetIp);
//            return true;
//        } catch (Exception e) {
//            log.error("Failed to push rule to SDN Controller for IP: {}", targetIp, e);
//            return false;
//        }
//    }
//}
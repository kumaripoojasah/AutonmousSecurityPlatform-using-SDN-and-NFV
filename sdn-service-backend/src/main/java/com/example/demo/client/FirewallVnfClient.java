package com.example.demo.client;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;

import java.util.Map;

@Component
public class  FirewallVnfClient {

    private final WebClient webClient;
    public FirewallVnfClient(
            WebClient.Builder webClientBuilder,
            @Value("${vnf.firewall.base-url:http://localhost:8085}") String firewallBaseUrl
    ) {
        this.webClient = webClientBuilder
                .baseUrl(firewallBaseUrl)
                .build();
    }

    public String blockIp(String sourceIp) {

        return webClient.post()
                .uri("/firewall/block")
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(Map.of("sourceIp", sourceIp))
                .retrieve()
                .bodyToMono(String.class)
                .block();
    }

    public String unblockIp(String sourceIp) {

        return webClient.post()
                .uri("/firewall/unblock")
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(Map.of("sourceIp", sourceIp))
                .retrieve()
                .bodyToMono(String.class)
                .block();
    }
}
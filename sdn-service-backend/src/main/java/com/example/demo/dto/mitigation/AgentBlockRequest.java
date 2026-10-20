

package com.example.demo.dto.mitigation;

import lombok.Data;

@Data
public class AgentBlockRequest {
    private String ip;
    private String reasoningTrace;
    private Double confidence;
}

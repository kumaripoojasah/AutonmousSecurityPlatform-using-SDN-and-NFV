
package com.example.demo.controller;
import com.example.demo.dto.vnf.CreateVnfRequest;
import com.example.demo.dto.vnf.ScaleVnfRequest;
import com.example.demo.dto.vnf.VnfResponse;
import com.example.demo.service.VnfService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
        import java.net.URI;
import java.util.List;
@RestController
@RequestMapping("/api/vnfs")
@RequiredArgsConstructor
public class VnfController {
    private final VnfService vnfService;
    @GetMapping
    public List<VnfResponse> list() {
        return vnfService.list();
    }
    @PostMapping
    public ResponseEntity<VnfResponse> create(@Valid @RequestBody CreateVnfRequest request) {
        VnfResponse created = vnfService.create(request);
        return ResponseEntity
                .created(URI.create("/api/vnfs/" + created.id()))
                .body(created);
    }
    @PostMapping("/{id}/scale")
    public VnfResponse scale(
            @PathVariable long id,
            @Valid @RequestBody ScaleVnfRequest request
    ) {
        return vnfService.scale(id, request);
    }
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable long id) {
        vnfService.delete(id);
        return ResponseEntity.noContent().build();
    }
}
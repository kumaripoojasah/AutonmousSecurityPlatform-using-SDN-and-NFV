package com.example.demo.config;

import com.example.demo.security.JwtAuthFilter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    private final JwtAuthFilter jwtAuthFilter;

    public SecurityConfig(JwtAuthFilter jwtAuthFilter) {
        this.jwtAuthFilter = jwtAuthFilter;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http
                .csrf(csrf -> csrf.disable())
                .cors(cors -> {}) // delegates to the CorsFilter bean in CorsConfig
                .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        // Browser pre-flight requests must always pass through
                        .requestMatchers(org.springframework.http.HttpMethod.OPTIONS, "/**").permitAll()

                        // Auth endpoints must stay public, or nobody can log in
                        .requestMatchers("/api/auth/**").permitAll()

                        .requestMatchers("/api/traffic/**").authenticated()
                        .requestMatchers("/api/attacks/**").authenticated()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/vnfs/**").authenticated()
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/vnfs/**")
                        .hasAnyRole("ADMIN", "ANALYST")
                        .requestMatchers(org.springframework.http.HttpMethod.DELETE, "/api/vnfs/**")
                        .hasAnyRole("ADMIN", "ANALYST")

                        // Manual firewall test and agent-triggered blocks are admin-only.
                        .requestMatchers(org.springframework.http.HttpMethod.POST,
                                "/api/mitigations/test-vnf-block", "/api/mitigations/agent-block")
                        .hasAnyRole("ADMIN", "ANALYST")
                        // Mitigation history is available to analysts and admins.
                        .requestMatchers("/api/mitigations/**").hasAnyRole("ADMIN", "ANALYST")

                        // User management, ODL config: admins only
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/ids/**").authenticated()
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/ids/**").hasRole("ADMIN")

                        .requestMatchers("/api/settings/**", "/api/users/**").hasRole("ADMIN")

                        .anyRequest().authenticated()
                )
                .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }
}
//package com.example.demo.config;
//
//import io.lettuce.core.resource.ClientResources;
//import io.lettuce.core.resource.DefaultClientResources;
//import java.time.Duration;
//import org.apache.commons.pool2.impl.GenericObjectPoolConfig;
//import org.springframework.context.annotation.Bean;
//import org.springframework.context.annotation.Configuration;
//import org.springframework.data.redis.connection.RedisConnectionFactory;
//import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
//import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
//import org.springframework.data.redis.core.StringRedisTemplate;
//import org.springframework.data.redis.core.script.DefaultRedisScript;
//import org.springframework.core.io.ClassPathResource;
//
//@Configuration
//public class RedisConfig {
//
//    /** Lettuce client resources – shut down cleanly on JVM exit */
//    @Bean(destroyMethod = "shutdown")
//    public ClientResources clientResources() {
//        return DefaultClientResources.create();
//    }
//
//    /** Connection factory with a balanced pool (maxIdle == maxTotal). */
//    @Bean
//    public LettuceConnectionFactory redisConnectionFactory(ClientResources clientResources) {
//        LettuceClientConfiguration clientConfig = LettuceClientConfiguration.builder()
//                .clientResources(clientResources)
//                .commandTimeout(Duration.ofSeconds(2))
//                .shutdownTimeout(Duration.ofSeconds(5))
//                // shareNativeConnection is false so the pool is used
//                .shareNativeConnection(false)
//                .poolConfig(pool -> {
//                    int max = Runtime.getRuntime().availableProcessors() * 2;
//                    pool.setMaxTotal(max);
//                    pool.setMaxIdle(max); // keep idle connections equal to max
//                })
//                .build();
//        return new LettuceConnectionFactory(clientConfig);
//    }
//
//    /** Simple StringRedisTemplate used by the store. */
//    @Bean
//    public StringRedisTemplate stringRedisTemplate(RedisConnectionFactory cf) {
//        return new StringRedisTemplate(cf);
//    }
//
//    /** Lua script for per‑event ingestion. */
//    @Bean
//    public DefaultRedisScript<Long> ingestScript() {
//        DefaultRedisScript<Long> script = new DefaultRedisScript<>();
//        script.setScriptSource(new ClassPathResource("lua/ingest.lua"));
//        script.setResultType(Long.class);
//        return script;
//    }
//
//    /** Lua script for flushing ready windows. */
//    @Bean
//    public DefaultRedisScript<java.util.List> flushScript() {
//        DefaultRedisScript<java.util.List> script = new DefaultRedisScript<>();
//        script.setScriptSource(new ClassPathResource("lua/flush.lua"));
//        script.setResultType(java.util.List.class);
//        return script;
//    }
//}
package com.example.demo.config;

import io.lettuce.core.resource.ClientResources;
import io.lettuce.core.resource.DefaultClientResources;
import java.time.Duration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.core.io.ClassPathResource;
import org.springframework.scripting.support.ResourceScriptSource;

@Configuration
public class RedisConfig {

    /** Lettuce client resources – shut down cleanly on JVM exit */
    @Bean(destroyMethod = "shutdown")
    public ClientResources clientResources() {
        return DefaultClientResources.create();
    }

    /** Connection factory configured with Lettuce client configuration and pool settings. */
    @Bean
    public LettuceConnectionFactory redisConnectionFactory(ClientResources clientResources) {
        LettuceClientConfiguration clientConfig = LettuceClientConfiguration.builder()
                .clientResources(clientResources)
                .commandTimeout(Duration.ofSeconds(2))
                .shutdownTimeout(Duration.ofSeconds(5))
                .build();

        RedisStandaloneConfiguration serverConfig = new RedisStandaloneConfiguration("localhost", 6379);
        return new LettuceConnectionFactory(serverConfig, clientConfig);
    }

    /** Simple StringRedisTemplate used by the store. */
    @Bean
    public StringRedisTemplate stringRedisTemplate(RedisConnectionFactory cf) {
        return new StringRedisTemplate(cf);
    }

    /** Lua script for per‑event ingestion. */
    @Bean
    public DefaultRedisScript<Long> ingestScript() {
        DefaultRedisScript<Long> script = new DefaultRedisScript<>();
        script.setScriptSource(new ResourceScriptSource(new ClassPathResource("lua/ingest.lua")));
        script.setResultType(Long.class);
        return script;
    }

    /** Lua script for flushing ready windows. */
    @Bean
    public DefaultRedisScript<java.util.List> flushScript() {
        DefaultRedisScript<java.util.List> script = new DefaultRedisScript<>();
        script.setScriptSource(new ResourceScriptSource(new ClassPathResource("lua/flush.lua")));
        script.setResultType(java.util.List.class);
        return script;
    }
}
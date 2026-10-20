package com.example.demo;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest
@EnabledIfEnvironmentVariable(named = "RUN_SPRING_INTEGRATION_TESTS", matches = "true")
class DemoApplicationTests {

	@Test
	void contextLoads() {
	}

}

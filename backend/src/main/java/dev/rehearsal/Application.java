package dev.rehearsal;

import java.io.IOException;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class Application {

	public static void main(String[] args) throws IOException {
		if (args.length > 0 && args[0].equals("check")) {
			// Without Spring nothing sets this, and the log would be full of details about containers.
			((Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME)).setLevel(Level.WARN);
			System.exit(Check.run(args));
		}
		SpringApplication.run(Application.class, args);
	}
}

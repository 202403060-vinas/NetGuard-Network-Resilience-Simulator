package com.netguard.api.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.concurrent.TimeUnit;

@Service
public class CppEngineService {
    @Value("${netguard.engine.path:../engine/netguard_bridge}")
    private String enginePath;

    public String replay(String commands) {
        Path commandFile = null;
        try {
            commandFile = Files.createTempFile("netguard-commands-", ".txt");
            Files.writeString(commandFile, commands == null ? "" : commands, StandardCharsets.UTF_8);

            String executable = resolveExecutable();
            Process process = new ProcessBuilder(executable, "--commands-file", commandFile.toAbsolutePath().toString())
                    .redirectErrorStream(true) // Merge stdout and stderr to prevent OS pipe deadlocks
                    .start();

            // Read output in a non-deadlocking manner with timeout guarantee
            byte[] output = process.getInputStream().readAllBytes();
            boolean finished = process.waitFor(15, TimeUnit.SECONDS);

            if (!finished) {
                process.destroyForcibly();
                throw new IllegalStateException("C++ simulation timed out after 15 seconds");
            }
            if (process.exitValue() != 0) {
                throw new IllegalStateException("C++ engine failed (exit code " + process.exitValue() + "): "
                        + new String(output, StandardCharsets.UTF_8));
            }
            return new String(output, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException("Could not start C++ engine executable. Configured path: '" + enginePath + "'.", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while executing C++ engine simulation", e);
        } finally {
            if (commandFile != null) {
                try {
                    Files.deleteIfExists(commandFile);
                } catch (IOException ignored) {
                }
            }
        }
    }

    private String resolveExecutable() {
        // Search candidates to support running from backend/, repo root, or Docker
        String[] candidates = {
                enginePath,
                enginePath + ".exe",
                "../engine/netguard_bridge",
                "../engine/netguard_bridge.exe",
                "engine/netguard_bridge",
                "engine/netguard_bridge.exe",
                "/app/engine/netguard_bridge"
        };

        for (String c : candidates) {
            Path p = Paths.get(c);
            if (Files.isRegularFile(p)) {
                return p.toAbsolutePath().toString();
            }
        }
        return enginePath;
    }
}

package dev.loadmoder.companion.bridge;

import com.google.gson.Gson;
import com.google.gson.JsonSyntaxException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;

public record BridgeConfig(
    int protocolVersion,
    String host,
    int port,
    String token,
    long pid,
    String appVersion,
    String startedAt
) {
    private static final Gson GSON = new Gson();

    public static Path defaultPath() {
        return Path.of(System.getProperty("user.home"), ".loadmoder", "overlay-bridge.json");
    }

    public static Optional<BridgeConfig> loadDefault() {
        return loadFrom(defaultPath());
    }

    public static Optional<BridgeConfig> loadFrom(Path filePath) {
        if (!Files.isRegularFile(filePath)) {
            return Optional.empty();
        }
        try {
            String raw = Files.readString(filePath, StandardCharsets.UTF_8);
            BridgeConfig cfg = GSON.fromJson(raw, BridgeConfig.class);
            if (cfg == null || cfg.host() == null || cfg.port() <= 0 || cfg.token() == null || cfg.token().isBlank()) {
                return Optional.empty();
            }
            if (!"127.0.0.1".equals(cfg.host()) && !"localhost".equals(cfg.host())) {
                return Optional.empty();
            }
            return Optional.of(cfg);
        } catch (IOException | JsonSyntaxException ignored) {
            return Optional.empty();
        }
    }
}

package dev.loadmoder.companion.compat;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import dev.loadmoder.companion.platform.PlatformBridge;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import org.joml.Vector3f;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Pure-reflection runtime integration for Flashback (com.moulberry.flashback).
 * Verified against Flashback 0.39.10 (MC 1.21.1) and 0.50.0 (MC 26.4).
 */
public final class FlashbackBridge {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");
    private static final String FLASHBACK_CLASS = "com.moulberry.flashback.Flashback";
    private static final String SELECT_REPLAY_SCREEN_CLASS = "com.moulberry.flashback.screen.select_replay.SelectReplayScreen";
    private static final String REPLAY_MARKER_CLASS = "com.moulberry.flashback.record.ReplayMarker";
    private static final String MARKER_POS_CLASS = "com.moulberry.flashback.record.ReplayMarker$MarkerPosition";
    private static final int MAX_MARKERS = 30;
    private static final int DEFAULT_MARKER_COLOUR = 0x10B981;

    public record FlashbackMarkerEntry(int tick, int colour, String description) {}

    public record FlashbackConfigSnapshot(
        boolean automaticallyStart,
        boolean automaticallyFinish,
        boolean showRecordingToasts,
        boolean quicksave,
        boolean markDimensionChanges,
        boolean recordFirstPerson,
        boolean recordVoiceChat,
        boolean useSystemFFmpeg,
        boolean hasSimpleVoiceChat
    ) {
        public static FlashbackConfigSnapshot defaults() {
            return new FlashbackConfigSnapshot(false, false, true, false, true, false, true, false, false);
        }
    }

    public record FlashbackStateSnapshot(
        boolean installed,
        String mode,
        boolean inWorld,
        int recordedTicks,
        int chunkCount,
        int markerCount,
        List<FlashbackMarkerEntry> markers,
        String worldName,
        int replayTick,
        int replayTotalTicks,
        boolean replayPaused,
        double replayTickRate,
        int exportProgress,
        int exportTotal,
        int exportWidth,
        int exportHeight,
        String replayFolder,
        boolean supportsDistantHorizons,
        boolean isBobbyLoaded,
        List<String> incompatibleMods,
        FlashbackConfigSnapshot config
    ) {
        public static FlashbackStateSnapshot notInstalled() {
            return new FlashbackStateSnapshot(
                false,
                "idle",
                false,
                0,
                0,
                0,
                List.of(),
                "",
                0,
                0,
                false,
                20.0,
                0,
                0,
                0,
                0,
                "",
                false,
                false,
                List.of(),
                FlashbackConfigSnapshot.defaults()
            );
        }

        public String diffSignature() {
            int recSec = Math.max(0, recordedTicks) / 20;
            int repSec = Math.max(0, replayTick) / 20;
            int repTotalSec = Math.max(0, replayTotalTicks) / 20;
            long rateKey = Math.round(sanitizeTickRate(replayTickRate) * 100.0);
            StringBuilder sb = new StringBuilder(160);
            sb.append(installed).append('|')
                .append(mode != null ? mode : "idle").append('|')
                .append(inWorld).append('|')
                .append(recSec).append('|')
                .append(chunkCount).append('|')
                .append(markerCount).append('|')
                .append(worldName != null ? worldName : "").append('|')
                .append(repSec).append('|')
                .append(repTotalSec).append('|')
                .append(replayPaused).append('|')
                .append(rateKey).append('|')
                .append(exportProgress).append('/').append(exportTotal).append('|')
                .append(exportWidth).append('x').append(exportHeight).append('|')
                .append(supportsDistantHorizons).append('|')
                .append(isBobbyLoaded).append('|')
                .append(incompatibleMods != null ? String.join(",", incompatibleMods) : "");
            if (markers != null && !markers.isEmpty()) {
                FlashbackMarkerEntry last = markers.get(markers.size() - 1);
                sb.append('|').append(last.tick()).append(':').append(last.colour())
                    .append(':').append(last.description() != null ? last.description() : "");
            }
            if (config != null) {
                int cfgMask = (config.automaticallyStart() ? 1 : 0)
                    | (config.automaticallyFinish() ? 2 : 0)
                    | (config.showRecordingToasts() ? 4 : 0)
                    | (config.quicksave() ? 8 : 0)
                    | (config.markDimensionChanges() ? 16 : 0)
                    | (config.recordFirstPerson() ? 32 : 0)
                    | (config.recordVoiceChat() ? 64 : 0)
                    | (config.useSystemFFmpeg() ? 128 : 0)
                    | (config.hasSimpleVoiceChat() ? 256 : 0);
                sb.append("|c=").append(cfgMask);
            }
            return sb.toString();
        }
    }

    public record ActionResult(boolean success, String error, boolean closeOverlay) {
        public static ActionResult ok(boolean closeOverlay) {
            return new ActionResult(true, null, closeOverlay);
        }

        public static ActionResult fail(String error) {
            return new ActionResult(false, error, false);
        }
    }

    private static volatile Boolean cachedInstalled = null;

    private FlashbackBridge() {}

    public static void resetInstalledCache() {
        cachedInstalled = null;
    }

    public static boolean isInstalled() {
        Boolean cached = cachedInstalled;
        if (cached != null) return cached;
        boolean found = PlatformBridge.isModLoaded("flashback") || isClassPresent(FLASHBACK_CLASS);
        cachedInstalled = found;
        return found;
    }

    /** Fast check used in client tick so idle Flashback incurs negligible overhead. */
    public static boolean isActivelyBusy() {
        if (!isInstalled()) return false;
        try {
            Class<?> fb = Class.forName(FLASHBACK_CLASS);
            if (readStaticField(fb, "RECORDER") != null) return true;
            if (Boolean.TRUE.equals(invokeStaticNoArg(fb, "isInReplay"))) return true;
            if (Boolean.TRUE.equals(invokeStaticNoArg(fb, "isExporting"))) return true;
        } catch (Throwable ignored) {
        }
        return false;
    }

    public static FlashbackStateSnapshot captureSnapshot(Minecraft client) {
        if (!isInstalled()) {
            return FlashbackStateSnapshot.notInstalled();
        }
        boolean inWorld = client != null && client.level != null;
        try {
            Class<?> fb = Class.forName(FLASHBACK_CLASS);
            Object recorder = readStaticField(fb, "RECORDER");
            Object exportJob = readStaticField(fb, "EXPORT_JOB");
            boolean inReplay = Boolean.TRUE.equals(invokeStaticNoArg(fb, "isInReplay"));
            boolean isExporting = Boolean.TRUE.equals(invokeStaticNoArg(fb, "isExporting"))
                || (exportJob != null && Boolean.TRUE.equals(invokeNoArg(exportJob, "isRunning")));

            int recordedTicks = 0;
            int chunkCount = 0;
            int markerCount = 0;
            List<FlashbackMarkerEntry> markers = List.of();
            String worldName = "";
            boolean recorderPaused = false;

            if (recorder != null) {
                recorderPaused = Boolean.TRUE.equals(invokeNoArg(recorder, "isPaused"));
                Object wt = readField(recorder, "writtenTicks");
                if (wt instanceof Number n) {
                    recordedTicks = Math.max(0, n.intValue());
                }
                Object meta = readField(recorder, "metadata");
                if (meta != null) {
                    Object wn = readField(meta, "worldName");
                    if (wn instanceof String s) worldName = s;
                    Object tt = readField(meta, "totalTicks");
                    if (tt instanceof Number n && n.intValue() > recordedTicks) {
                        recordedTicks = n.intValue();
                    }
                    Object chunksObj = readField(meta, "chunks");
                    if (chunksObj instanceof Map<?, ?> map) {
                        chunkCount = map.size();
                    }
                    Object markersObj = readField(meta, "replayMarkers");
                    if (markersObj instanceof Map<?, ?> markerMap) {
                        markerCount = markerMap.size();
                        markers = extractRecentMarkers(markerMap);
                    }
                }
            }

            int replayTick = 0;
            int replayTotalTicks = 0;
            boolean replayPaused = false;
            double replayTickRate = 20.0;

            Object replayServer = invokeStaticNoArg(fb, "getReplayServer");
            if (replayServer != null) {
                Object rp = readField(replayServer, "replayPaused");
                replayPaused = Boolean.TRUE.equals(rp);
                Object rt = invokeNoArg(replayServer, "getReplayTick");
                if (rt instanceof Number n) replayTick = Math.max(0, n.intValue());
                Object rtt = invokeNoArg(replayServer, "getTotalReplayTicks");
                if (rtt instanceof Number n) replayTotalTicks = Math.max(0, n.intValue());
                Object rateObj = invokeOneArg(replayServer, "getDesiredTickRate", boolean.class, true);
                if (rateObj instanceof Number n) {
                    replayTickRate = sanitizeTickRate(n.doubleValue());
                }
            }

            int exportProgress = 0;
            int exportTotal = 0;
            int exportWidth = 0;
            int exportHeight = 0;
            if (exportJob != null) {
                Object pc = readField(exportJob, "progressCount");
                if (pc instanceof Number n) exportProgress = Math.max(0, n.intValue());
                Object po = readField(exportJob, "progressOutOf");
                if (po instanceof Number n) exportTotal = Math.max(0, n.intValue());
                Object w = invokeNoArg(exportJob, "getWidth");
                if (w instanceof Number n) exportWidth = Math.max(0, n.intValue());
                Object h = invokeNoArg(exportJob, "getHeight");
                if (h instanceof Number n) exportHeight = Math.max(0, n.intValue());
            }

            String mode;
            if (isExporting) {
                mode = "exporting";
            } else if (inReplay) {
                mode = "in-replay";
            } else if (recorder != null) {
                mode = recorderPaused ? "paused" : "recording";
            } else {
                mode = "idle";
            }

            String replayFolder = "";
            Object folderObj = invokeStaticNoArg(fb, "getReplayFolder");
            if (folderObj != null) {
                replayFolder = folderObj.toString();
            }

            boolean supportsDh = Boolean.TRUE.equals(readStaticField(fb, "supportsDistantHorizons"));
            boolean bobbyLoaded = Boolean.TRUE.equals(readStaticField(fb, "isBobbyLoaded"));
            List<String> incompat = collectIncompatibleMods(fb);
            FlashbackConfigSnapshot cfgSnap = readConfigSnapshot(invokeStaticNoArg(fb, "getConfig"));

            return new FlashbackStateSnapshot(
                true,
                mode,
                inWorld,
                recordedTicks,
                chunkCount,
                markerCount,
                markers,
                worldName,
                replayTick,
                replayTotalTicks,
                replayPaused,
                replayTickRate,
                exportProgress,
                exportTotal,
                exportWidth,
                exportHeight,
                replayFolder,
                supportsDh,
                bobbyLoaded,
                incompat,
                cfgSnap
            );
        } catch (Throwable ex) {
            LOGGER.debug("Flashback reflection read skipped: {}", ex.getMessage());
            return new FlashbackStateSnapshot(
                true, "idle", inWorld, 0, 0, 0, List.of(), "", 0, 0, false, 20.0,
                0, 0, 0, 0, "", false, false, List.of(), FlashbackConfigSnapshot.defaults()
            );
        }
    }

    public static JsonObject toStateJson(FlashbackStateSnapshot snap) {
        JsonObject obj = new JsonObject();
        obj.addProperty("installed", snap.installed());
        obj.addProperty("mode", snap.mode() != null ? snap.mode() : "idle");
        obj.addProperty("inWorld", snap.inWorld());
        obj.addProperty("recordedTicks", Math.max(0, snap.recordedTicks()));
        obj.addProperty("chunkCount", Math.max(0, snap.chunkCount()));
        obj.addProperty("markerCount", Math.max(0, snap.markerCount()));

        JsonArray markersArr = new JsonArray();
        if (snap.markers() != null) {
            for (FlashbackMarkerEntry entry : snap.markers()) {
                JsonObject m = new JsonObject();
                m.addProperty("tick", entry.tick());
                m.addProperty("colour", entry.colour());
                m.addProperty("description", entry.description() != null ? entry.description() : "");
                markersArr.add(m);
            }
        }
        obj.add("markers", markersArr);
        obj.addProperty("worldName", snap.worldName() != null ? snap.worldName() : "");
        obj.addProperty("replayTick", Math.max(0, snap.replayTick()));
        obj.addProperty("replayTotalTicks", Math.max(0, snap.replayTotalTicks()));
        obj.addProperty("replayPaused", snap.replayPaused());
        obj.addProperty("replayTickRate", sanitizeTickRate(snap.replayTickRate()));
        obj.addProperty("exportProgress", Math.max(0, snap.exportProgress()));
        obj.addProperty("exportTotal", Math.max(0, snap.exportTotal()));
        obj.addProperty("exportWidth", Math.max(0, snap.exportWidth()));
        obj.addProperty("exportHeight", Math.max(0, snap.exportHeight()));
        obj.addProperty("replayFolder", snap.replayFolder() != null ? snap.replayFolder() : "");
        obj.addProperty("supportsDistantHorizons", snap.supportsDistantHorizons());
        obj.addProperty("isBobbyLoaded", snap.isBobbyLoaded());

        JsonArray incompatArr = new JsonArray();
        if (snap.incompatibleMods() != null) {
            for (String mod : snap.incompatibleMods()) {
                incompatArr.add(mod);
            }
        }
        obj.add("incompatibleMods", incompatArr);

        FlashbackConfigSnapshot cfg = snap.config() != null ? snap.config() : FlashbackConfigSnapshot.defaults();
        JsonObject cfgObj = new JsonObject();
        cfgObj.addProperty("automaticallyStart", cfg.automaticallyStart());
        cfgObj.addProperty("automaticallyFinish", cfg.automaticallyFinish());
        cfgObj.addProperty("showRecordingToasts", cfg.showRecordingToasts());
        cfgObj.addProperty("quicksave", cfg.quicksave());
        cfgObj.addProperty("markDimensionChanges", cfg.markDimensionChanges());
        cfgObj.addProperty("recordFirstPerson", cfg.recordFirstPerson());
        cfgObj.addProperty("recordVoiceChat", cfg.recordVoiceChat());
        cfgObj.addProperty("useSystemFFmpeg", cfg.useSystemFFmpeg());
        cfgObj.addProperty("hasSimpleVoiceChat", cfg.hasSimpleVoiceChat());
        obj.add("config", cfgObj);
        return obj;
    }

    public static ActionResult executeAction(Minecraft client, String action, JsonObject payload) {
        if (!isInstalled()) {
            return ActionResult.fail("Flashback mod is not installed");
        }
        if (action == null || action.isBlank()) {
            return ActionResult.fail("Missing Flashback action");
        }
        try {
            Class<?> fb = Class.forName(FLASHBACK_CLASS);
            return switch (action) {
                case "start" -> {
                    if (client == null || client.level == null || client.player == null) {
                        yield ActionResult.fail("Join a world before starting a Flashback recording");
                    }
                    if (readStaticField(fb, "RECORDER") != null) {
                        yield ActionResult.fail("Flashback recording is already active");
                    }
                    if (Boolean.TRUE.equals(invokeStaticNoArg(fb, "isInReplay"))) {
                        yield ActionResult.fail("Cannot record while inside a Flashback replay");
                    }
                    if (Boolean.TRUE.equals(invokeStaticNoArg(fb, "isExporting"))) {
                        yield ActionResult.fail("Cannot start recording while a replay export is running");
                    }
                    invokeStaticNoArgStrict(fb, "startRecordingReplay");
                    if (readStaticField(fb, "RECORDER") == null) {
                        yield ActionResult.fail("Flashback recording could not start (blocked or incompatible mods detected)");
                    }
                    yield ActionResult.ok(false);
                }
                case "pause" -> {
                    if (readStaticField(fb, "RECORDER") == null) {
                        yield ActionResult.fail("No active Flashback recording");
                    }
                    invokeStaticOneArgStrict(fb, "pauseRecordingReplay", boolean.class, true);
                    yield ActionResult.ok(false);
                }
                case "resume" -> {
                    if (readStaticField(fb, "RECORDER") == null) {
                        yield ActionResult.fail("No active Flashback recording");
                    }
                    invokeStaticOneArgStrict(fb, "pauseRecordingReplay", boolean.class, false);
                    yield ActionResult.ok(false);
                }
                case "finish" -> {
                    if (readStaticField(fb, "RECORDER") == null) {
                        yield ActionResult.fail("No active Flashback recording");
                    }
                    Object cfg = invokeStaticNoArg(fb, "getConfig");
                    Object rc = readField(cfg, "recordingControls");
                    boolean quicksave = readBoolField(rc, "quicksave", false);
                    invokeStaticNoArgStrict(fb, "finishRecordingReplay");
                    yield ActionResult.ok(!quicksave);
                }
                case "cancel" -> {
                    if (readStaticField(fb, "RECORDER") == null) {
                        yield ActionResult.fail("No active Flashback recording");
                    }
                    invokeStaticNoArgStrict(fb, "cancelRecordingReplay");
                    yield ActionResult.ok(false);
                }
                case "add-marker" -> handleAddMarker(client, fb, payload);
                case "replay-toggle-pause" -> handleReplayTogglePause(fb, payload);
                case "replay-set-speed" -> handleReplaySetSpeed(fb, payload);
                case "open-replays-screen" -> handleOpenReplaysScreen(client);
                case "open-config-screen" -> handleOpenConfigScreen(client, fb);
                case "open-replay-file" -> handleOpenReplayFile(fb, payload);
                case "update-config" -> handleUpdateConfig(fb, payload);
                default -> ActionResult.fail("Unsupported Flashback action: " + action);
            };
        } catch (Throwable ex) {
            String msg = ex.getCause() != null && ex.getCause().getMessage() != null
                ? ex.getCause().getMessage()
                : ex.getMessage();
            return ActionResult.fail(msg != null && !msg.isBlank() ? msg : "Flashback action failed");
        }
    }

    private static ActionResult handleAddMarker(Minecraft client, Class<?> fb, JsonObject payload) throws Throwable {
        Object recorder = readStaticField(fb, "RECORDER");
        if (recorder == null) {
            return ActionResult.fail("No active Flashback recording");
        }
        if (client == null || client.player == null || client.level == null) {
            return ActionResult.fail("Player unavailable for marker placement");
        }

        String description = optString(payload, "description", "Marker").trim();
        if (description.isEmpty()) description = "Marker";
        if (description.length() > 120) description = description.substring(0, 120);
        int colour = optInt(payload, "colour", DEFAULT_MARKER_COLOUR);

        Vector3f pos = client.player.getEyePosition().toVector3f();
        String dimId = "minecraft:overworld";
        try {
            //? if >=26.1 {
            dimId = client.level.dimension().identifier().toString();
            //?} else {
            /*dimId = client.level.dimension().location().toString();*/
            //?}
        } catch (Throwable ignored) {
        }

        Class<?> posClass = Class.forName(MARKER_POS_CLASS);
        Constructor<?> posCtor = posClass.getConstructor(Vector3f.class, String.class);
        Object markerPos = posCtor.newInstance(pos, dimId);

        Class<?> markerClass = Class.forName(REPLAY_MARKER_CLASS);
        Constructor<?> markerCtor = markerClass.getConstructor(int.class, posClass, String.class);
        Object marker = markerCtor.newInstance(normalizeMarkerColour(colour), markerPos, description);

        Method addMarker = recorder.getClass().getMethod("addMarker", markerClass);
        addMarker.invoke(recorder, marker);
        return ActionResult.ok(false);
    }

    private static ActionResult handleReplayTogglePause(Class<?> fb, JsonObject payload) throws Throwable {
        Object replayServer = invokeStaticNoArg(fb, "getReplayServer");
        if (replayServer == null) {
            return ActionResult.fail("Not currently inside a Flashback replay");
        }
        Field pausedField = findField(replayServer.getClass(), "replayPaused");
        if (pausedField == null) {
            return ActionResult.fail("Unable to access replayPaused state");
        }
        pausedField.setAccessible(true);
        boolean current = pausedField.getBoolean(replayServer);
        boolean next = hasBoolean(payload, "paused") ? payload.get("paused").getAsBoolean() : !current;
        pausedField.setBoolean(replayServer, next);
        return ActionResult.ok(false);
    }

    private static ActionResult handleReplaySetSpeed(Class<?> fb, JsonObject payload) throws Throwable {
        Object replayServer = invokeStaticNoArg(fb, "getReplayServer");
        if (replayServer == null) {
            return ActionResult.fail("Not currently inside a Flashback replay");
        }
        double targetTps;
        if (payload != null && payload.has("rate") && !payload.get("rate").isJsonNull()) {
            double rawRate = optDouble(payload, "rate", Double.NaN);
            if (!Double.isFinite(rawRate) || rawRate <= 0.0) {
                return ActionResult.fail("Invalid replay tick rate");
            }
            targetTps = Math.max(2.0, Math.min(160.0, rawRate));
        } else {
            double speedMult = optDouble(payload, "speed", Double.NaN);
            if (!Double.isFinite(speedMult) || speedMult <= 0.0) {
                return ActionResult.fail("Invalid replay speed");
            }
            targetTps = Math.max(0.1, Math.min(8.0, speedMult)) * 20.0;
        }
        Method setRate = replayServer.getClass().getMethod("setDesiredTickRate", float.class, boolean.class);
        setRate.invoke(replayServer, (float) targetTps, true);
        return ActionResult.ok(false);
    }

    private static ActionResult handleOpenReplaysScreen(Minecraft client) throws Throwable {
        if (client == null) {
            return ActionResult.fail("Minecraft client unavailable");
        }
        Screen parent = RuntimeModBridge.getCurrentScreen(client);
        Class<?> screenClass = Class.forName(SELECT_REPLAY_SCREEN_CLASS);
        Constructor<?> ctor = screenClass.getConstructor(Screen.class);
        Screen screen = (Screen) ctor.newInstance(parent);
        RuntimeModBridge.setCurrentScreen(client, screen);
        return ActionResult.ok(true);
    }

    private static ActionResult handleOpenConfigScreen(Minecraft client, Class<?> fb) throws Throwable {
        if (client == null) {
            return ActionResult.fail("Minecraft client unavailable");
        }
        Screen parent = RuntimeModBridge.getCurrentScreen(client);
        invokeStaticOneArgStrict(fb, "openConfigScreen", Screen.class, parent);
        return ActionResult.ok(true);
    }

    private static ActionResult handleOpenReplayFile(Class<?> fb, JsonObject payload) throws Throwable {
        if (readStaticField(fb, "RECORDER") != null) {
            return ActionResult.fail("Finish or cancel the active recording before opening a replay");
        }
        if (Boolean.TRUE.equals(invokeStaticNoArg(fb, "isExporting"))) {
            return ActionResult.fail("Wait for the active replay export to finish before opening a replay");
        }
        String rawPath = optString(payload, "path", optString(payload, "fileName", "")).trim();
        if (rawPath.isEmpty()) {
            return ActionResult.fail("Missing replay file path");
        }
        if (!rawPath.toLowerCase(Locale.ROOT).endsWith(".zip")) {
            return ActionResult.fail("Replay file must be a .zip archive");
        }
        Object folderObj = invokeStaticNoArg(fb, "getReplayFolder");
        if (folderObj == null) {
            return ActionResult.fail("Flashback replay folder unavailable");
        }
        Path replayFolder = folderObj instanceof Path p ? p : Path.of(folderObj.toString());
        Path normalizedRoot = replayFolder.toAbsolutePath().normalize();
        Path inputPath = Path.of(rawPath);
        Path candidate = (inputPath.isAbsolute() ? inputPath : normalizedRoot.resolve(inputPath))
            .toAbsolutePath()
            .normalize();
        if (!candidate.startsWith(normalizedRoot)) {
            return ActionResult.fail("Replay path escapes the Flashback replay folder");
        }
        if (!Files.isRegularFile(candidate)) {
            return ActionResult.fail("Replay file not found");
        }
        invokeStaticOneArgStrict(fb, "openReplayWorld", Path.class, candidate);
        return ActionResult.ok(true);
    }

    private static ActionResult handleUpdateConfig(Class<?> fb, JsonObject payload) throws Throwable {
        Object cfg = invokeStaticNoArg(fb, "getConfig");
        if (cfg == null) {
            return ActionResult.fail("Flashback configuration unavailable");
        }
        JsonObject updates = new JsonObject();
        if (payload != null) {
            String configKey = optString(payload, "configKey", "").trim();
            if (!configKey.isEmpty() && hasBoolean(payload, "configValue")) {
                updates.addProperty(configKey, payload.get("configValue").getAsBoolean());
            }
            for (String key : new String[]{
                "automaticallyStart", "automaticallyFinish", "showRecordingToasts", "quicksave",
                "markDimensionChanges", "recordFirstPerson", "recordVoiceChat", "useSystemFFmpeg"
            }) {
                if (hasBoolean(payload, key)) {
                    updates.addProperty(key, payload.get(key).getAsBoolean());
                }
            }
        }
        boolean changed = false;
        Object recordingControls = readField(cfg, "recordingControls");
        if (recordingControls != null) {
            changed |= applyBoolField(recordingControls, "automaticallyStart", updates);
            changed |= applyBoolField(recordingControls, "automaticallyFinish", updates);
            changed |= applyBoolField(recordingControls, "showRecordingToasts", updates);
            changed |= applyBoolField(recordingControls, "quicksave", updates);
        }
        Object recording = readField(cfg, "recording");
        if (recording != null) {
            changed |= applyBoolField(recording, "markDimensionChanges", updates);
            changed |= applyBoolField(recording, "recordFirstPerson", updates);
            changed |= applyBoolField(recording, "recordVoiceChat", updates);
        }
        Object exporting = readField(cfg, "exporting");
        if (exporting != null) {
            changed |= applyBoolField(exporting, "useSystemFFmpeg", updates);
        }
        if (!changed) {
            return ActionResult.fail("No supported Flashback config fields provided");
        }
        Method save = cfg.getClass().getMethod("saveToDefaultFolder");
        save.invoke(cfg);
        return ActionResult.ok(false);
    }

    private static boolean applyBoolField(Object target, String fieldName, JsonObject payload) {
        if (!hasBoolean(payload, fieldName)) return false;
        Field f = findField(target.getClass(), fieldName);
        if (f == null || (f.getType() != boolean.class && f.getType() != Boolean.class)) return false;
        try {
            f.setAccessible(true);
            f.set(target, payload.get(fieldName).getAsBoolean());
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static List<FlashbackMarkerEntry> extractRecentMarkers(Map<?, ?> markerMap) {
        int total = markerMap.size();
        if (total == 0) return List.of();
        int skip = Math.max(0, total - MAX_MARKERS);
        List<FlashbackMarkerEntry> out = new ArrayList<>(Math.min(total, MAX_MARKERS));
        int idx = 0;
        for (Map.Entry<?, ?> entry : markerMap.entrySet()) {
            if (idx++ < skip) continue;
            Object key = entry.getKey();
            Object marker = entry.getValue();
            if (!(key instanceof Number tickNum) || marker == null) continue;
            Object colObj = invokeNoArg(marker, "colour");
            int colour = colObj instanceof Number n ? n.intValue() : DEFAULT_MARKER_COLOUR;
            Object descObj = invokeNoArg(marker, "description");
            String desc = descObj != null ? descObj.toString() : "";
            out.add(new FlashbackMarkerEntry(tickNum.intValue(), colour, desc));
        }
        return out;
    }

    private static List<String> collectIncompatibleMods(Class<?> fb) {
        Set<String> seen = new LinkedHashSet<>();
        addModNames(seen, invokeStaticNoArg(fb, "getRecordingIncompatibleMods"));
        addModNames(seen, invokeStaticNoArg(fb, "getReplayIncompatibleMods"));
        return seen.isEmpty() ? List.of() : List.copyOf(seen);
    }

    private static void addModNames(Set<String> target, Object source) {
        if (!(source instanceof Collection<?> col)) return;
        for (Object item : col) {
            if (item == null || target.size() >= 20) continue;
            String name = item.toString().trim();
            if (!name.isEmpty()) target.add(name);
        }
    }

    private static FlashbackConfigSnapshot readConfigSnapshot(Object cfg) {
        if (cfg == null) return FlashbackConfigSnapshot.defaults();
        Object rc = readField(cfg, "recordingControls");
        Object rec = readField(cfg, "recording");
        Object exp = readField(cfg, "exporting");
        return new FlashbackConfigSnapshot(
            readBoolField(rc, "automaticallyStart", false),
            readBoolField(rc, "automaticallyFinish", false),
            readBoolField(rc, "showRecordingToasts", true),
            readBoolField(rc, "quicksave", false),
            readBoolField(rec, "markDimensionChanges", true),
            readBoolField(rec, "recordFirstPerson", false),
            readBoolField(rec, "recordVoiceChat", true),
            readBoolField(exp, "useSystemFFmpeg", false),
            rec != null && Boolean.TRUE.equals(invokeNoArg(rec, "hasSimpleVoiceChat"))
        );
    }

    private static boolean readBoolField(Object target, String name, boolean fallback) {
        Object val = readField(target, name);
        return val instanceof Boolean b ? b : fallback;
    }

    public static int normalizeMarkerColour(int colour) {
        return (colour & 0x00FFFFFF) | 0xFF000000;
    }

    // Flashback's ReplayServer stores desiredTickRateManual in ticks/second (20.0 = 1.0x speed).
    private static double sanitizeTickRate(double raw) {
        if (!Double.isFinite(raw) || raw <= 0.0) return 20.0;
        return Math.max(0.1, Math.min(400.0, raw));
    }

    private static boolean hasBoolean(JsonObject obj, String key) {
        if (obj == null || !obj.has(key)) return false;
        JsonElement el = obj.get(key);
        return el != null && el.isJsonPrimitive() && el.getAsJsonPrimitive().isBoolean();
    }

    private static String optString(JsonObject obj, String key, String fallback) {
        if (obj == null || !obj.has(key)) return fallback;
        JsonElement el = obj.get(key);
        if (el == null || !el.isJsonPrimitive()) return fallback;
        try {
            return el.getAsString();
        } catch (Throwable ignored) {
            return fallback;
        }
    }

    private static int optInt(JsonObject obj, String key, int fallback) {
        if (obj == null || !obj.has(key)) return fallback;
        JsonElement el = obj.get(key);
        if (el == null || !el.isJsonPrimitive()) return fallback;
        try {
            return el.getAsInt();
        } catch (Throwable ignored) {
            return fallback;
        }
    }

    private static double optDouble(JsonObject obj, String key, double fallback) {
        if (obj == null || !obj.has(key)) return fallback;
        JsonElement el = obj.get(key);
        if (el == null || !el.isJsonPrimitive()) return fallback;
        try {
            return el.getAsDouble();
        } catch (Throwable ignored) {
            return fallback;
        }
    }

    private static boolean isClassPresent(String name) {
        try {
            Class.forName(name, false, FlashbackBridge.class.getClassLoader());
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static Field findField(Class<?> cls, String name) {
        Class<?> cur = cls;
        while (cur != null) {
            try {
                return cur.getDeclaredField(name);
            } catch (NoSuchFieldException ignored) {
                cur = cur.getSuperclass();
            }
        }
        return null;
    }

    private static Object readStaticField(Class<?> cls, String name) {
        try {
            Field f = findField(cls, name);
            if (f == null) return null;
            f.setAccessible(true);
            return f.get(null);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static Object readField(Object target, String name) {
        if (target == null) return null;
        try {
            Field f = findField(target.getClass(), name);
            if (f == null) return null;
            f.setAccessible(true);
            return f.get(target);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static Object invokeStaticNoArg(Class<?> cls, String name) {
        try {
            Method m = cls.getMethod(name);
            return m.invoke(null);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static void invokeStaticNoArgStrict(Class<?> cls, String name) throws Throwable {
        Method m = cls.getMethod(name);
        m.invoke(null);
    }

    private static void invokeStaticOneArgStrict(Class<?> cls, String name, Class<?> paramType, Object arg) throws Throwable {
        Method m = cls.getMethod(name, paramType);
        m.invoke(null, arg);
    }

    private static Object invokeNoArg(Object target, String name) {
        if (target == null) return null;
        try {
            Method m = target.getClass().getMethod(name);
            return m.invoke(target);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static Object invokeOneArg(Object target, String name, Class<?> paramType, Object arg) {
        if (target == null) return null;
        try {
            Method m = target.getClass().getMethod(name, paramType);
            return m.invoke(target, arg);
        } catch (Throwable ignored) {
            return null;
        }
    }
}

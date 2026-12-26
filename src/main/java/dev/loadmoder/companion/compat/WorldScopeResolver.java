package dev.loadmoder.companion.compat;

import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.world.level.storage.LevelResource;

import java.lang.ref.WeakReference;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Path;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Resolves a canonical world/server/server-world identity for the active Minecraft session
 * so Waypoints, Xaero's Minimap/World Map data, and Chat History stay strictly isolated per world/server.
 */
public final class WorldScopeResolver {
    public record WorldScope(
        String worldKey,
        String worldLabel,
        String scopeKind,
        String xaeroDirHint
    ) {
        public static WorldScope none() {
            return new WorldScope("", "", "none", "");
        }

        public boolean isPresent() {
            return worldKey != null && !worldKey.isBlank();
        }
    }

    private static final AtomicBoolean XAERO_PROBED = new AtomicBoolean(false);
    private static volatile Method xaeroGetCurrentSession;
    private static volatile Method xaeroGetWaypointsManager;
    private static volatile Method xaeroGetCurrentMwId;
    private static volatile Object xaero25MinimapModule;
    private static volatile Method xaero25GetCurrentSession;

    private static WeakReference<Object> cachedLevelRef = new WeakReference<>(null);
    private static String cachedServerIp = null;
    private static WorldScope cachedScope = WorldScope.none();

    private WorldScopeResolver() {}

    /**
     * Zero-I/O cached world scope resolver for tick loops: reuses the resolved WorldScope
     * while the client remains in the same Level/Server, only refreshing Xaero multiworld ID
     * when {@code allowXaeroRefresh} is true and Xaero's Minimap is installed.
     */
    public static WorldScope resolveCached(Minecraft client, boolean allowXaeroRefresh) {
        if (client == null || client.level == null) {
            cachedLevelRef = new WeakReference<>(null);
            cachedServerIp = null;
            cachedScope = WorldScope.none();
            return WorldScope.none();
        }
        Object levelObj = client.level;
        boolean sameLevel = (cachedLevelRef.get() == levelObj);
        if (client.hasSingleplayerServer()) {
            if (sameLevel && cachedScope.isPresent() && "singleplayer".equals(cachedScope.scopeKind())) {
                return cachedScope;
            }
            WorldScope fresh = resolve(client);
            cachedLevelRef = new WeakReference<>(levelObj);
            cachedServerIp = null;
            cachedScope = fresh;
            return fresh;
        }
        ServerData sd = client.getCurrentServer();
        String ip = (sd != null && sd.ip != null) ? sd.ip.trim() : "";
        boolean xaeroInstalled = GraphicsCompatDetector.getCached().xaeroMinimap();
        if (sameLevel && ip.equals(cachedServerIp) && cachedScope.isPresent() && (!allowXaeroRefresh || !xaeroInstalled)) {
            return cachedScope;
        }
        WorldScope fresh = resolve(client);
        cachedLevelRef = new WeakReference<>(levelObj);
        cachedServerIp = ip;
        cachedScope = fresh;
        return fresh;
    }

    public static WorldScope resolve(Minecraft client) {
        if (client == null || client.level == null) {
            return WorldScope.none();
        }

        if (client.hasSingleplayerServer()) {
            String levelName = "Singleplayer World";
            String folderName = null;
            try {
                var server = client.getSingleplayerServer();
                if (server != null) {
                    if (server.getWorldData() != null && server.getWorldData().getLevelName() != null) {
                        String rawName = server.getWorldData().getLevelName().trim();
                        if (!rawName.isEmpty()) {
                            levelName = rawName;
                        }
                    }
                    Path rootPath = server.getWorldPath(LevelResource.ROOT);
                    if (rootPath != null) {
                        Path norm = rootPath.toAbsolutePath().normalize();
                        Path fn = norm.getFileName();
                        if (fn != null && ".".equals(fn.toString()) && norm.getParent() != null) {
                            fn = norm.getParent().getFileName();
                        }
                        if (fn != null && !fn.toString().isBlank()) {
                            folderName = fn.toString().trim();
                        }
                    }
                }
            } catch (Throwable ignored) {}

            String dirName = (folderName != null && !folderName.isBlank()) ? folderName : levelName;
            return new WorldScope(
                buildSingleplayerKey(dirName),
                levelName,
                "singleplayer",
                sanitizeXaeroFolderName(dirName)
            );
        }

        ServerData sd = client.getCurrentServer();
        String rawIp = (sd != null && sd.ip != null) ? sd.ip.trim() : "";
        String label = (sd != null && sd.name != null && !sd.name.isBlank())
            ? sd.name.trim()
            : (!rawIp.isEmpty() ? rawIp : "Multiplayer Server");

        String xaeroSubWorld = tryDetectXaeroCurrentMultiworldId();
        String normIp = normalizeServerAddress(rawIp);
        if (normIp.isEmpty()) {
            normIp = normalizeKeySegment(label);
        }
        String xaeroDir = !rawIp.isEmpty()
            ? "Multiplayer_" + toXaeroServerDirSegment(rawIp)
            : "Multiplayer_" + sanitizeXaeroFolderName(label);

        if (xaeroSubWorld != null && !xaeroSubWorld.isBlank()) {
            String cleanSub = normalizeKeySegment(xaeroSubWorld);
            return new WorldScope(
                "mp:" + normIp + "/" + cleanSub,
                label + " (" + xaeroSubWorld + ")",
                "server-world",
                xaeroDir
            );
        }

        return new WorldScope(
            "mp:" + normIp,
            label,
            "server",
            xaeroDir
        );
    }

    public static String buildSingleplayerKey(String folderOrName) {
        return "sp:" + normalizeKeySegment(folderOrName);
    }

    public static String buildMultiplayerKey(String rawIp, String subWorldId) {
        String normIp = normalizeServerAddress(rawIp);
        if (subWorldId != null && !subWorldId.isBlank()) {
            return "mp:" + normIp + "/" + normalizeKeySegment(subWorldId);
        }
        return "mp:" + normIp;
    }

    public static String normalizeServerAddress(String rawIp) {
        if (rawIp == null) return "";
        String clean = rawIp.trim().toLowerCase(Locale.ROOT);
        if (clean.endsWith(":25565")) {
            clean = clean.substring(0, clean.length() - ":25565".length());
        }
        return clean.replaceAll("[^a-z0-9._:-]+", "_");
    }

    public static String toXaeroServerDirSegment(String rawIp) {
        if (rawIp == null || rawIp.isBlank()) return "server";
        String clean = rawIp.trim();
        if (clean.toLowerCase(Locale.ROOT).endsWith(":25565")) {
            clean = clean.substring(0, clean.length() - ":25565".length());
        }
        // Xaero's Minimap replaces ':' with '§' or '_' depending on OS/version
        return clean.replace(":", "_").replaceAll("[<>\"/\\\\|?*]+", "_");
    }

    public static String sanitizeXaeroFolderName(String raw) {
        if (raw == null || raw.isBlank()) return "World";
        return raw.trim().replaceAll("[<>:\"/\\\\|?*]+", "_");
    }

    public static String normalizeKeySegment(String raw) {
        if (raw == null || raw.isBlank()) return "world";
        String trimmed = raw.trim();
        String norm = trimmed.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}._-]+", "_");
        if (norm.isEmpty() || norm.chars().allMatch(c -> c == '_' || c == '.' || c == '-')) {
            return "w_" + shortStableHash(trimmed);
        }
        return norm;
    }

    private static String shortStableHash(String input) {
        int hash = 0x811c9dc5;
        for (int i = 0; i < input.length(); i++) {
            hash ^= input.charAt(i);
            hash *= 0x01000193;
        }
        return String.format(Locale.ROOT, "%08x", hash);
    }

    /**
     * Reflective probe for Xaero's Minimap active multiworld/sub-world ID (supports legacy and 25.x+ APIs).
     */
    private static String tryDetectXaeroCurrentMultiworldId() {
        if (!GraphicsCompatDetector.getCached().xaeroMinimap()) {
            return null;
        }
        if (XAERO_PROBED.compareAndSet(false, true)) {
            try {
                Class<?> sessionCls = Class.forName("xaero.common.XaeroMinimapSession");
                xaeroGetCurrentSession = sessionCls.getMethod("getCurrentSession");
                xaeroGetWaypointsManager = sessionCls.getMethod("getWaypointsManager");
            } catch (Throwable ignored) {
                xaeroGetCurrentSession = null;
                xaeroGetWaypointsManager = null;
            }
            if (xaeroGetCurrentSession == null) {
                try {
                    Class<?> hudModulesCls = Class.forName("xaero.hud.minimap.BuiltInHudModules");
                    Field minimapField = hudModulesCls.getField("MINIMAP");
                    Object mod = minimapField.get(null);
                    if (mod != null) {
                        xaero25MinimapModule = mod;
                        xaero25GetCurrentSession = mod.getClass().getMethod("getCurrentSession");
                    }
                } catch (Throwable ignored) {
                    xaero25MinimapModule = null;
                    xaero25GetCurrentSession = null;
                }
            }
        }
        Method getCurrent = xaeroGetCurrentSession;
        if (getCurrent != null) {
            try {
                Object session = getCurrent.invoke(null);
                if (session == null) return null;
                Method getWm = xaeroGetWaypointsManager;
                if (getWm == null) {
                    getWm = session.getClass().getMethod("getWaypointsManager");
                    xaeroGetWaypointsManager = getWm;
                }
                Object wm = getWm.invoke(session);
                if (wm == null) return null;
                Method getMwId = xaeroGetCurrentMwId;
                if (getMwId == null) {
                    getMwId = wm.getClass().getMethod("getCurrentMWId");
                    xaeroGetCurrentMwId = getMwId;
                }
                return sanitizeXaeroMwId(getMwId.invoke(wm));
            } catch (Throwable ignored) {
                return null;
            }
        }

        Object mod25 = xaero25MinimapModule;
        Method getSession25 = xaero25GetCurrentSession;
        if (mod25 != null && getSession25 != null) {
            try {
                Object session = getSession25.invoke(mod25);
                if (session == null) return null;
                Object worldMgr = invokeNoArg(session, "getWorldManager");
                if (worldMgr != null) {
                    Object curWorld = invokeNoArg(worldMgr, "getCurrentWorld");
                    if (curWorld != null) {
                        String id = sanitizeXaeroMwId(invokeNoArg(curWorld, "getCurrentSubWorldId"));
                        if (id != null) return id;
                        id = sanitizeXaeroMwId(invokeNoArg(curWorld, "getId"));
                        if (id != null) return id;
                    }
                }
                Object wm = invokeNoArg(session, "getWaypointsManager");
                if (wm != null) {
                    return sanitizeXaeroMwId(invokeNoArg(wm, "getCurrentMWId"));
                }
            } catch (Throwable ignored) {
            }
        }
        return null;
    }

    private static Object invokeNoArg(Object target, String methodName) {
        if (target == null) return null;
        try {
            return target.getClass().getMethod(methodName).invoke(target);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static String sanitizeXaeroMwId(Object mwId) {
        if (!(mwId instanceof String s)) return null;
        String trimmed = s.trim();
        if (trimmed.isEmpty() || "mw$default_1".equalsIgnoreCase(trimmed) || "default".equalsIgnoreCase(trimmed)) {
            return null;
        }
        return trimmed.replaceFirst("^mw\\$", "");
    }
}

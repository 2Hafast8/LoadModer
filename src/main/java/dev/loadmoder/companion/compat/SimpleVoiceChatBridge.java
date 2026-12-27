package dev.loadmoder.companion.compat;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import dev.loadmoder.companion.platform.PlatformBridge;
import net.minecraft.client.Minecraft;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

/**
 * Reflective runtime integration for Simple Voice Chat (de.maxhenkel.voicechat).
 */
public final class SimpleVoiceChatBridge {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");

    public record SvcGroupSnapshot(String id, String name, String type, boolean hasPassword) {}

    public record SvcPlayerSnapshot(
        String uuid,
        String name,
        boolean talking,
        boolean whispering,
        boolean disabled,
        boolean disconnected,
        double volume
    ) {}

    public record SvcStateSnapshot(
        boolean installed,
        boolean connected,
        boolean muted,
        boolean deafened,
        boolean speakingSelf,
        double masterVolume,
        SvcGroupSnapshot group,
        List<String> speakers,
        List<SvcPlayerSnapshot> players
    ) {
        public static SvcStateSnapshot notInstalled() {
            return new SvcStateSnapshot(false, false, false, false, false, 1.0, null, List.of(), List.of());
        }

        public String diffSignature() {
            StringBuilder sb = new StringBuilder(128 + players.size() * 48);
            sb.append(installed).append('|')
                .append(connected).append('|')
                .append(muted).append('|')
                .append(deafened).append('|')
                .append(speakingSelf).append('|')
                .append(Math.round(masterVolume * 100.0)).append('|')
                .append(group != null ? group.id() + ":" + group.name() : "none").append('|')
                .append(String.join(",", speakers)).append('|')
                .append(players.size());
            for (SvcPlayerSnapshot pl : players) {
                int flags = (pl.talking() ? 1 : 0)
                    | (pl.whispering() ? 2 : 0)
                    | (pl.disabled() ? 4 : 0)
                    | (pl.disconnected() ? 8 : 0);
                sb.append(';').append(pl.uuid())
                    .append(':').append(flags)
                    .append(':').append(Math.round(pl.volume() * 100.0));
            }
            return sb.toString();
        }
    }

    private static volatile Boolean cachedInstalled = null;

    private SimpleVoiceChatBridge() {}

    public static void resetInstalledCache() {
        cachedInstalled = null;
    }

    public static boolean isInstalled() {
        Boolean cached = cachedInstalled;
        if (cached != null) return cached;
        boolean found = PlatformBridge.isModLoaded("voicechat")
            || isClassPresent("de.maxhenkel.voicechat.voice.client.ClientManager");
        cachedInstalled = found;
        return found;
    }

    private static boolean isClassPresent(String name) {
        try {
            Class.forName(name, false, SimpleVoiceChatBridge.class.getClassLoader());
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static SvcStateSnapshot captureSnapshot(Minecraft client) {
        if (!isInstalled()) {
            return SvcStateSnapshot.notInstalled();
        }
        try {
            Class<?> cmClass = Class.forName("de.maxhenkel.voicechat.voice.client.ClientManager");
            Object svcClient = invokeStatic(cmClass, "getClient");
            Object stateMgr = invokeStatic(cmClass, "getPlayerStateManager");

            // SVC 2.6.x uses getConnection().isConnected(); older 2.4.x/2.5.x expose ClientVoicechat.isConnected()
            Object conn = svcClient != null ? invokeNoArg(svcClient, "getConnection") : null;
            boolean connActive = conn != null && Boolean.TRUE.equals(invokeNoArg(conn, "isConnected"));
            boolean clientDirectConnected = svcClient != null && Boolean.TRUE.equals(invokeNoArg(svcClient, "isConnected"));
            boolean stateMgrOnline = stateMgr != null
                && !Boolean.TRUE.equals(invokeNoArg(stateMgr, "isDisconnected"))
                && svcClient != null;
            boolean connected = connActive || clientDirectConnected || stateMgrOnline;
            boolean muted = stateMgr != null && Boolean.TRUE.equals(invokeNoArg(stateMgr, "isMuted"));
            boolean deafened = stateMgr != null && Boolean.TRUE.equals(invokeNoArg(stateMgr, "isDisabled"));

            Object talkCache = svcClient != null ? invokeNoArg(svcClient, "getTalkCache") : null;
            UUID selfUuid = (client != null && client.player != null) ? client.player.getUUID() : null;
            boolean speakingSelf = selfUuid != null && talkCache != null
                && Boolean.TRUE.equals(invokeOneArg(talkCache, "isTalking", UUID.class, selfUuid));

            SvcGroupSnapshot groupSnap = null;
            if (stateMgr != null) {
                Object grp = invokeNoArg(stateMgr, "getGroup");
                if (grp != null) {
                    Object gid = invokeNoArg(grp, "getId");
                    Object gname = invokeNoArg(grp, "getName");
                    Object gtype = invokeNoArg(grp, "getType");
                    boolean hasPass = Boolean.TRUE.equals(invokeNoArg(grp, "hasPassword"));
                    groupSnap = new SvcGroupSnapshot(
                        gid != null ? gid.toString() : "",
                        gname != null ? gname.toString() : "Group",
                        gtype != null ? gtype.toString() : "NORMAL",
                        hasPass
                    );
                }
            }

            double masterVol = readMasterVolume();
            List<String> speakers = new ArrayList<>();
            List<SvcPlayerSnapshot> players = new ArrayList<>();

            if (stateMgr != null) {
                Object statesObj = invokeOneArg(stateMgr, "getPlayerStates", boolean.class, true);
                if (statesObj instanceof Collection<?> col) {
                    for (Object ps : col) {
                        if (ps == null) continue;
                        Object uuidObj = invokeNoArg(ps, "getUuid");
                        if (!(uuidObj instanceof UUID uuid)) continue;
                        Object nameObj = invokeNoArg(ps, "getName");
                        String name = nameObj != null ? nameObj.toString() : uuid.toString().substring(0, 8);
                        boolean disabled = Boolean.TRUE.equals(invokeNoArg(ps, "isDisabled"));
                        boolean disconnected = Boolean.TRUE.equals(invokeNoArg(ps, "isDisconnected"));
                        boolean talking = talkCache != null
                            && Boolean.TRUE.equals(invokeOneArg(talkCache, "isTalking", UUID.class, uuid));
                        boolean whispering = talkCache != null
                            && Boolean.TRUE.equals(invokeOneArg(talkCache, "isWhispering", UUID.class, uuid));
                        double pVol = readPlayerVolume(uuid);
                        if (talking && speakers.size() < 8) {
                            speakers.add(name);
                        }
                        if (players.size() < 32) {
                            players.add(new SvcPlayerSnapshot(
                                uuid.toString(),
                                name,
                                talking,
                                whispering,
                                disabled,
                                disconnected,
                                pVol
                            ));
                        }
                    }
                }
            }

            return new SvcStateSnapshot(
                true,
                connected,
                muted,
                deafened,
                speakingSelf,
                masterVol,
                groupSnap,
                speakers,
                players
            );
        } catch (Throwable ex) {
            LOGGER.debug("Simple Voice Chat reflection read skipped: {}", ex.getMessage());
            return new SvcStateSnapshot(true, false, false, false, false, 1.0, null, List.of(), List.of());
        }
    }

    public static JsonObject toStateJson(SvcStateSnapshot snap) {
        JsonObject obj = new JsonObject();
        obj.addProperty("installed", snap.installed());
        obj.addProperty("connected", snap.connected());
        obj.addProperty("muted", snap.muted());
        obj.addProperty("deafened", snap.deafened());
        obj.addProperty("speakingSelf", snap.speakingSelf());
        obj.addProperty("masterVolume", snap.masterVolume());

        if (snap.group() != null) {
            JsonObject g = new JsonObject();
            g.addProperty("id", snap.group().id());
            g.addProperty("name", snap.group().name());
            g.addProperty("type", snap.group().type());
            g.addProperty("hasPassword", snap.group().hasPassword());
            obj.add("group", g);
        } else {
            obj.add("group", com.google.gson.JsonNull.INSTANCE);
        }

        JsonArray spArr = new JsonArray();
        for (String sp : snap.speakers()) spArr.add(sp);
        obj.add("speakers", spArr);

        JsonArray plArr = new JsonArray();
        for (SvcPlayerSnapshot pl : snap.players()) {
            JsonObject p = new JsonObject();
            p.addProperty("uuid", pl.uuid());
            p.addProperty("name", pl.name());
            p.addProperty("talking", pl.talking());
            p.addProperty("whispering", pl.whispering());
            p.addProperty("disabled", pl.disabled());
            p.addProperty("disconnected", pl.disconnected());
            p.addProperty("volume", pl.volume());
            plArr.add(p);
        }
        obj.add("players", plArr);
        return obj;
    }

    /**
     * Executes a Simple Voice Chat control action on the Minecraft client thread.
     * Returns null on success or an error description on failure.
     */
    public static String executeAction(
        String action,
        Boolean boolVal,
        Double volumeVal,
        String playerUuidRaw
    ) {
        if (!isInstalled()) {
            return "Simple Voice Chat mod is not installed";
        }
        if (action == null || action.isBlank()) {
            return "Missing action";
        }
        try {
            Class<?> cmClass = Class.forName("de.maxhenkel.voicechat.voice.client.ClientManager");
            Object stateMgr = invokeStatic(cmClass, "getPlayerStateManager");
            if (stateMgr == null) {
                return "Simple Voice Chat player state manager unavailable";
            }

            switch (action) {
                case "toggle-mute" -> {
                    boolean cur = Boolean.TRUE.equals(invokeNoArg(stateMgr, "isMuted"));
                    invokeOneArg(stateMgr, "setMuted", boolean.class, !cur);
                    return null;
                }
                case "set-mute" -> {
                    invokeOneArg(stateMgr, "setMuted", boolean.class, Boolean.TRUE.equals(boolVal));
                    return null;
                }
                case "toggle-deafen" -> {
                    boolean cur = Boolean.TRUE.equals(invokeNoArg(stateMgr, "isDisabled"));
                    invokeOneArg(stateMgr, "setDisabled", boolean.class, !cur);
                    return null;
                }
                case "set-deafen" -> {
                    invokeOneArg(stateMgr, "setDisabled", boolean.class, Boolean.TRUE.equals(boolVal));
                    return null;
                }
                case "set-master-volume" -> {
                    double clamped = Math.max(0.0, Math.min(2.0, volumeVal != null ? volumeVal : 1.0));
                    return writeMasterVolume(clamped) ? null : "Could not update Simple Voice Chat master volume";
                }
                case "set-player-volume" -> {
                    if (playerUuidRaw == null || playerUuidRaw.isBlank()) return "Missing playerUuid";
                    UUID uuid = UUID.fromString(playerUuidRaw.trim());
                    double clamped = Math.max(0.0, Math.min(2.0, volumeVal != null ? volumeVal : 1.0));
                    return writePlayerVolume(uuid, clamped) ? null : "Could not update player volume";
                }
                case "leave-group" -> {
                    if (tryLeaveGroup()) {
                        return null;
                    }
                    return "Unable to leave voice group in this Simple Voice Chat version";
                }
                default -> {
                    return "Unsupported Simple Voice Chat action: " + action;
                }
            }
        } catch (Throwable ex) {
            return ex.getMessage() != null ? ex.getMessage() : "Simple Voice Chat action failed";
        }
    }

    private static double readMasterVolume() {
        try {
            Class<?> vcClass = Class.forName("de.maxhenkel.voicechat.VoicechatClient");
            Field cfgField = vcClass.getField("CLIENT_CONFIG");
            Object clientCfg = cfgField.get(null);
            if (clientCfg != null) {
                Field volField = clientCfg.getClass().getField("voiceChatVolume");
                Object entry = volField.get(clientCfg);
                Object val = invokeNoArg(entry, "get");
                if (val instanceof Number n) return n.doubleValue();
            }
        } catch (Throwable ignored) {
        }
        return 1.0;
    }

    private static boolean writeMasterVolume(double value) {
        try {
            Class<?> vcClass = Class.forName("de.maxhenkel.voicechat.VoicechatClient");
            Field cfgField = vcClass.getField("CLIENT_CONFIG");
            Object clientCfg = cfgField.get(null);
            if (clientCfg != null) {
                Field volField = clientCfg.getClass().getField("voiceChatVolume");
                Object entry = volField.get(clientCfg);
                if (entry != null) {
                    Method setMethod = findSingleArgMethod(entry.getClass(), "set");
                    if (setMethod != null) {
                        setMethod.invoke(entry, value);
                        invokeNoArg(entry, "save");
                        return true;
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    private static Object resolvePlayerVolumeConfig() {
        try {
            Class<?> vcClass = Class.forName("de.maxhenkel.voicechat.VoicechatClient");
            for (String fieldName : new String[]{"PLAYER_VOLUME_CONFIG", "VOLUME_CONFIG"}) {
                try {
                    Field f = vcClass.getField(fieldName);
                    Object val = f.get(null);
                    if (val != null) return val;
                } catch (NoSuchFieldException ignored) {
                }
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    private static double readPlayerVolume(UUID uuid) {
        try {
            Object volCfg = resolvePlayerVolumeConfig();
            if (volCfg != null) {
                Object val = invokeOneArg(volCfg, "getVolume", UUID.class, uuid);
                if (val instanceof Number n) return n.doubleValue();
            }
        } catch (Throwable ignored) {
        }
        return 1.0;
    }

    private static boolean writePlayerVolume(UUID uuid, double volume) {
        try {
            Object volCfg = resolvePlayerVolumeConfig();
            if (volCfg != null) {
                Method m = volCfg.getClass().getMethod("setVolume", UUID.class, double.class);
                m.invoke(volCfg, uuid, volume);
                invokeNoArg(volCfg, "save");
                return true;
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    private static boolean tryLeaveGroup() {
        String[] netManagerClasses = {
            "de.maxhenkel.voicechat.net.ClientServerNetManager",
            "de.maxhenkel.voicechat.net.ClientNetManager"
        };
        for (String clsName : netManagerClasses) {
            try {
                Class<?> netMgr = Class.forName(clsName);
                Class<?> packetCls = Class.forName("de.maxhenkel.voicechat.net.LeaveGroupPacket");
                Object packet = packetCls.getDeclaredConstructor().newInstance();
                for (Method m : netMgr.getMethods()) {
                    if ("sendToServer".equals(m.getName())
                        && m.getParameterCount() == 1
                        && Modifier.isStatic(m.getModifiers())) {
                        m.invoke(null, packet);
                        return true;
                    }
                }
            } catch (Throwable ignored) {
            }
        }
        return false;
    }

    private static Object invokeStatic(Class<?> cls, String name) {
        try {
            Method m = cls.getMethod(name);
            return m.invoke(null);
        } catch (Throwable ignored) {
            return null;
        }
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

    private static Method findSingleArgMethod(Class<?> cls, String name) {
        for (Method m : cls.getMethods()) {
            if (name.equals(m.getName()) && m.getParameterCount() == 1) {
                return m;
            }
        }
        return null;
    }
}

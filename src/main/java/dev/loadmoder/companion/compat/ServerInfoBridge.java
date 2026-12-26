package dev.loadmoder.companion.compat;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.mojang.authlib.GameProfile;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientPacketListener;
import net.minecraft.client.multiplayer.PlayerInfo;
import net.minecraft.client.multiplayer.ServerData;

import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/**
 * On-demand server and world info snapshot collector.
 */
public final class ServerInfoBridge {
    private ServerInfoBridge() {}

    public static JsonObject buildServerInfoPayload(Minecraft client, String requestId, double estimatedTps) {
        JsonObject root = new JsonObject();
        root.addProperty("type", "server:info");
        root.addProperty("requestId", requestId == null ? "" : requestId);

        JsonObject info = new JsonObject();
        boolean inWorld = client != null && client.level != null && client.player != null;
        info.addProperty("inWorld", inWorld);

        if (!inWorld) {
            info.addProperty("isSingleplayer", false);
            info.addProperty("name", "");
            info.addProperty("ip", "");
            info.addProperty("motd", "");
            info.addProperty("version", "");
            info.addProperty("serverBrand", "");
            info.addProperty("pingMs", -1);
            info.addProperty("estimatedTps", 20.0);
            info.addProperty("playerCount", 0);
            info.add("players", new JsonArray());
            root.add("info", info);
            return root;
        }

        boolean singleplayer = client.hasSingleplayerServer();
        info.addProperty("isSingleplayer", singleplayer);

        ServerData sd = client.getCurrentServer();
        String name = "";
        String ip = "";
        String motd = "";
        String version = dev.loadmoder.companion.platform.PlatformBridge.getMinecraftVersion();
        String iconBase64 = null;

        if (singleplayer) {
            try {
                if (client.getSingleplayerServer() != null && client.getSingleplayerServer().getWorldData() != null) {
                    name = client.getSingleplayerServer().getWorldData().getLevelName();
                }
            } catch (Throwable ignored) {}
            if (name == null || name.isBlank()) name = "Singleplayer World";
            motd = "Integrated Local Server";
        } else if (sd != null) {
            name = sd.name != null ? sd.name : "";
            ip = sd.ip != null ? sd.ip : "";
            motd = sd.motd != null ? sd.motd.getString() : "";
            if (sd.version != null && !sd.version.getString().isBlank()) {
                version = sd.version.getString();
            }
            try {
                byte[] iconBytes = sd.getIconBytes();
                if (iconBytes != null && iconBytes.length > 0 && iconBytes.length <= 128 * 1024) {
                    iconBase64 = Base64.getEncoder().encodeToString(iconBytes);
                }
            } catch (Throwable ignored) {}
        }

        String brand = "Vanilla";
        int selfPing = -1;
        int totalPlayerCount = 0;
        JsonArray playersArr = new JsonArray();
        ClientPacketListener conn = client.getConnection();
        if (conn != null) {
            try {
                //? if >=1.21 {
                String b = conn.serverBrand();
                //?} else {
                /*String b = client.player.getServerBrand();*/
                //?}
                if (b != null && !b.isBlank()) {
                    brand = b;
                }
            } catch (Throwable ignored) {}

            try {
                Collection<PlayerInfo> rawPlayers = conn.getListedOnlinePlayers();
                if (rawPlayers == null || rawPlayers.isEmpty()) {
                    rawPlayers = conn.getOnlinePlayers();
                }
                List<PlayerInfo> sorted = new ArrayList<>(rawPlayers != null ? rawPlayers : List.of());
                sorted.removeIf(p -> p == null || p.getProfile() == null);
                totalPlayerCount = sorted.size();
                sorted.sort(Comparator.comparing(p -> extractProfileName(p.getProfile()).toLowerCase(java.util.Locale.ROOT)));

                UUID selfId = client.player.getUUID();
                for (PlayerInfo pi : sorted) {
                    String pName = extractProfileName(pi.getProfile());
                    UUID pUuid = extractProfileId(pi.getProfile());
                    int lat = Math.max(0, pi.getLatency());
                    if (selfId != null && selfId.equals(pUuid) && !singleplayer) {
                        selfPing = lat;
                    }
                    JsonObject pObj = new JsonObject();
                    pObj.addProperty("name", pName);
                    pObj.addProperty("uuid", pUuid != null ? pUuid.toString() : "");
                    pObj.addProperty("pingMs", singleplayer ? 0 : lat);
                    if (pi.getGameMode() != null) {
                        pObj.addProperty("gameMode", pi.getGameMode().getName());
                    }
                    playersArr.add(pObj);
                    if (playersArr.size() >= 200) break;
                }
            } catch (Throwable ignored) {}
        }

        info.addProperty("name", name != null ? name : "");
        info.addProperty("ip", ip != null ? ip : "");
        info.addProperty("motd", motd != null ? motd : "");
        info.addProperty("version", version != null ? version : "");
        info.addProperty("serverBrand", brand);
        if (iconBase64 != null) {
            info.addProperty("iconBase64", iconBase64);
        }
        info.addProperty("pingMs", selfPing);
        info.addProperty("estimatedTps", Math.round(Math.max(0.0, Math.min(20.0, estimatedTps)) * 10.0) / 10.0);
        info.addProperty("playerCount", totalPlayerCount);
        info.add("players", playersArr);
        root.add("info", info);
        return root;
    }

    private static String extractProfileName(GameProfile profile) {
        if (profile == null) return "Player";
        //? if >=26.1 {
        return profile.name() != null ? profile.name() : "Player";
        //?} else {
        /*return profile.getName() != null ? profile.getName() : "Player";*/
        //?}
    }

    private static UUID extractProfileId(GameProfile profile) {
        if (profile == null) return null;
        //? if >=26.1 {
        return profile.id();
        //?} else {
        /*return profile.getId();*/
        //?}
    }
}

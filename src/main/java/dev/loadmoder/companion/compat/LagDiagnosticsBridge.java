package dev.loadmoder.companion.compat;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import dev.loadmoder.companion.platform.PlatformBridge;
import net.minecraft.client.Minecraft;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.chunk.LevelChunk;
//? if >=1.21 {
import net.minecraft.world.level.chunk.status.ChunkStatus;
//?} else {
/*import net.minecraft.world.level.chunk.ChunkStatus;*/
//?}

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * On-demand entity and block-entity lag scanner with optional Spark profiler bridge.
 */
public final class LagDiagnosticsBridge {
    private LagDiagnosticsBridge() {}

    public static boolean isSparkInstalled() {
        if (PlatformBridge.isModLoaded("spark")) {
            return true;
        }
        try {
            Class.forName("me.lucko.spark.api.SparkProvider", false, LagDiagnosticsBridge.class.getClassLoader());
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static JsonObject buildLagScanPayload(Minecraft client, String requestId, double estimatedTps) {
        JsonObject root = new JsonObject();
        root.addProperty("type", "diagnostics:scan-result");
        root.addProperty("requestId", requestId == null ? "" : requestId);

        JsonObject res = new JsonObject();
        boolean inWorld = client != null && client.level != null && client.player != null;
        res.addProperty("inWorld", inWorld);

        Runtime rt = Runtime.getRuntime();
        long maxBytes = Math.max(1L, rt.maxMemory());
        long usedBytes = Math.max(0L, rt.totalMemory() - rt.freeMemory());
        res.addProperty("fps", client != null ? client.getFps() : 0);
        res.addProperty("estimatedTps", Math.round(Math.max(0.0, Math.min(20.0, estimatedTps)) * 10.0) / 10.0);
        res.addProperty("memoryUsedMb", (int) (usedBytes / (1024L * 1024L)));
        res.addProperty("memoryMaxMb", (int) (maxBytes / (1024L * 1024L)));
        res.addProperty("memoryPercent", (int) Math.min(100L, Math.round((usedBytes * 100.0) / maxBytes)));
        res.add("spark", collectSparkMetrics());

        if (!inWorld) {
            res.addProperty("loadedChunksScanned", 0);
            res.addProperty("totalEntities", 0);
            res.addProperty("totalBlockEntities", 0);
            res.add("topEntities", new JsonArray());
            res.add("topEntityChunks", new JsonArray());
            res.add("topBlockEntities", new JsonArray());
            res.add("topBlockEntityChunks", new JsonArray());
            root.add("result", res);
            return root;
        }

        double px = client.player.getX();
        double pz = client.player.getZ();
        int playerCx = client.player.blockPosition().getX() >> 4;
        int playerCz = client.player.blockPosition().getZ() >> 4;

        Map<String, Integer> entityTypeCounts = new HashMap<>();
        Map<Long, Map<String, Integer>> entityChunkBuckets = new HashMap<>();
        int totalEntities = 0;
        try {
            for (Entity entity : client.level.entitiesForRendering()) {
                if (entity == null) continue;
                totalEntities++;
                String typeName = resolveEntityTypeName(entity.getType());
                entityTypeCounts.merge(typeName, 1, Integer::sum);
                int cx = entity.blockPosition().getX() >> 4;
                int cz = entity.blockPosition().getZ() >> 4;
                long key = packChunk(cx, cz);
                entityChunkBuckets.computeIfAbsent(key, k -> new HashMap<>()).merge(typeName, 1, Integer::sum);
            }
        } catch (Throwable ignored) {}

        // Scan only already-loaded chunks so no chunk loading or generation is triggered.
        Map<String, Integer> beTypeCounts = new HashMap<>();
        Map<Long, Map<String, Integer>> beChunkBuckets = new HashMap<>();
        int chunksScanned = 0;
        int totalBlockEntities = 0;
        int radius = 10;
        try {
            if (client.options != null) {
                radius = Math.max(4, Math.min(12, client.options.renderDistance().get()));
            }
            var chunkSource = client.level.getChunkSource();
            for (int dx = -radius; dx <= radius; dx++) {
                for (int dz = -radius; dz <= radius; dz++) {
                    int cx = playerCx + dx;
                    int cz = playerCz + dz;
                    LevelChunk chunk = chunkSource.getChunk(cx, cz, ChunkStatus.FULL, false);
                    if (chunk == null) continue;
                    chunksScanned++;
                    var beMap = chunk.getBlockEntities();
                    if (beMap == null || beMap.isEmpty()) continue;
                    long key = packChunk(cx, cz);
                    Map<String, Integer> bucket = beChunkBuckets.computeIfAbsent(key, k -> new HashMap<>());
                    for (BlockEntity be : beMap.values()) {
                        if (be == null) continue;
                        totalBlockEntities++;
                        String typeName = resolveBlockEntityTypeName(be);
                        beTypeCounts.merge(typeName, 1, Integer::sum);
                        bucket.merge(typeName, 1, Integer::sum);
                    }
                }
            }
        } catch (Throwable ignored) {}

        res.addProperty("loadedChunksScanned", chunksScanned);
        res.addProperty("totalEntities", totalEntities);
        res.addProperty("totalBlockEntities", totalBlockEntities);
        res.add("topEntities", toTopTypeArray(entityTypeCounts, 12));
        res.add("topEntityChunks", toTopChunkArray(entityChunkBuckets, px, pz, 6));
        res.add("topBlockEntities", toTopTypeArray(beTypeCounts, 12));
        res.add("topBlockEntityChunks", toTopChunkArray(beChunkBuckets, px, pz, 6));
        root.add("result", res);
        return root;
    }

    public static String runSparkClientCommand(Minecraft client, String rawCommand) {
        if (client == null || client.player == null || client.getConnection() == null) {
            return "Enter a world first to run Spark commands";
        }
        String clean = rawCommand == null ? "" : rawCommand.trim();
        if (clean.startsWith("/")) clean = clean.substring(1).trim();
        String lower = clean.toLowerCase(java.util.Locale.ROOT);
        if (!lower.startsWith("spark ") && !lower.equals("spark") && !lower.startsWith("sparkc ") && !lower.equals("sparkc")) {
            return "Only /spark and /sparkc diagnostic commands are permitted";
        }
        try {
            client.getConnection().sendCommand(clean);
            return null;
        } catch (Throwable ex) {
            return ex.getMessage() != null ? ex.getMessage() : "Failed to dispatch Spark command";
        }
    }

    public static boolean addFiniteNonNegative(JsonObject target, String key, Object rawValue, double scale) {
        if (target == null || key == null || !(rawValue instanceof Number n)) {
            return false;
        }
        double v = n.doubleValue() * scale;
        if (!Double.isFinite(v) || v < 0.0) {
            return false;
        }
        target.addProperty(key, v);
        return true;
    }

    private static JsonObject collectSparkMetrics() {
        JsonObject sp = new JsonObject();
        boolean installed = isSparkInstalled();
        sp.addProperty("installed", installed);
        boolean apiAvailable = false;

        if (installed) {
            try {
                Class<?> providerCls = Class.forName("me.lucko.spark.api.SparkProvider");
                Class<?> sparkApi = Class.forName("me.lucko.spark.api.Spark");
                Class<?> doubleStatApi = Class.forName("me.lucko.spark.api.statistic.types.DoubleStatistic");
                Class<?> genericStatApi = Class.forName("me.lucko.spark.api.statistic.types.GenericStatistic");
                Class<?> avgInfoApi = Class.forName("me.lucko.spark.api.statistic.misc.DoubleAverageInfo");
                Method getMethod = providerCls.getMethod("get");
                Object spark = getMethod.invoke(null);
                if (spark != null) {
                    apiAvailable = true;
                    try {
                        Object tpsStat = sparkApi.getMethod("tps").invoke(spark);
                        if (tpsStat != null) {
                            Class<?> tpsWin = Class.forName("me.lucko.spark.api.statistic.StatisticWindow$TicksPerSecond");
                            Object sec10 = Enum.valueOf((Class) tpsWin, "SECONDS_10");
                            Object min1 = Enum.valueOf((Class) tpsWin, "MINUTES_1");
                            Method poll = doubleStatApi.getMethod("poll", Enum.class);
                            addFiniteNonNegative(sp, "tps10s", poll.invoke(tpsStat, sec10), 1.0);
                            addFiniteNonNegative(sp, "tps1m", poll.invoke(tpsStat, min1), 1.0);
                        }
                    } catch (Throwable ignored) {}

                    try {
                        Object msptStat = sparkApi.getMethod("mspt").invoke(spark);
                        if (msptStat != null) {
                            Class<?> msptWin = Class.forName("me.lucko.spark.api.statistic.StatisticWindow$MillisPerTick");
                            Object sec10 = Enum.valueOf((Class) msptWin, "SECONDS_10");
                            Method poll = genericStatApi.getMethod("poll", Enum.class);
                            Object avg = poll.invoke(msptStat, sec10);
                            if (avg != null) {
                                addFiniteNonNegative(sp, "msptMean", avgInfoApi.getMethod("mean").invoke(avg), 1.0);
                                addFiniteNonNegative(sp, "mspt95th", avgInfoApi.getMethod("percentile95th").invoke(avg), 1.0);
                            }
                        }
                    } catch (Throwable ignored) {}

                    try {
                        Object cpuStat = sparkApi.getMethod("cpuProcess").invoke(spark);
                        if (cpuStat != null) {
                            Class<?> cpuWin = Class.forName("me.lucko.spark.api.statistic.StatisticWindow$CpuUsage");
                            Object sec10 = Enum.valueOf((Class) cpuWin, "SECONDS_10");
                            Method poll = doubleStatApi.getMethod("poll", Enum.class);
                            addFiniteNonNegative(sp, "cpuProcessPercent", poll.invoke(cpuStat, sec10), 100.0);
                        }
                    } catch (Throwable ignored) {}
                }
            } catch (Throwable ignored) {}
        }

        sp.addProperty("apiAvailable", apiAvailable);
        return sp;
    }

    private static String resolveEntityTypeName(EntityType<?> type) {
        try {
            var key = EntityType.getKey(type);
            if (key != null) {
                String raw = key.toString();
                return raw.startsWith("minecraft:") ? raw.substring("minecraft:".length()) : raw;
            }
        } catch (Throwable ignored) {}
        return type.getDescriptionId();
    }

    private static String resolveBlockEntityTypeName(BlockEntity be) {
        try {
            var key = BuiltInRegistries.BLOCK_ENTITY_TYPE.getKey(be.getType());
            if (key != null) {
                String raw = key.toString();
                return raw.startsWith("minecraft:") ? raw.substring("minecraft:".length()) : raw;
            }
        } catch (Throwable ignored) {}
        return be.getClass().getSimpleName();
    }

    private static JsonArray toTopTypeArray(Map<String, Integer> counts, int limit) {
        List<Map.Entry<String, Integer>> list = new ArrayList<>(counts.entrySet());
        list.sort(Map.Entry.<String, Integer>comparingByValue(Comparator.reverseOrder())
            .thenComparing(Map.Entry.comparingByKey()));
        JsonArray arr = new JsonArray();
        for (int i = 0; i < Math.min(limit, list.size()); i++) {
            JsonObject o = new JsonObject();
            o.addProperty("type", list.get(i).getKey());
            o.addProperty("count", list.get(i).getValue());
            arr.add(o);
        }
        return arr;
    }

    private static JsonArray toTopChunkArray(
        Map<Long, Map<String, Integer>> chunkBuckets,
        double playerX,
        double playerZ,
        int limit
    ) {
        record ChunkSummary(int cx, int cz, int total, String topType, int dist) {}
        List<ChunkSummary> summaries = new ArrayList<>();
        for (Map.Entry<Long, Map<String, Integer>> e : chunkBuckets.entrySet()) {
            long packed = e.getKey();
            int cx = unpackChunkX(packed);
            int cz = unpackChunkZ(packed);
            int total = 0;
            String topType = "";
            int topVal = 0;
            for (Map.Entry<String, Integer> t : e.getValue().entrySet()) {
                int c = t.getValue();
                total += c;
                if (c > topVal) {
                    topVal = c;
                    topType = t.getKey();
                }
            }
            if (total <= 0) continue;
            int bx = (cx << 4) + 8;
            int bz = (cz << 4) + 8;
            int dist = (int) Math.round(Math.hypot(bx - playerX, bz - playerZ));
            summaries.add(new ChunkSummary(cx, cz, total, topType, dist));
        }
        summaries.sort(Comparator.comparingInt(ChunkSummary::total).reversed());
        JsonArray arr = new JsonArray();
        for (int i = 0; i < Math.min(limit, summaries.size()); i++) {
            ChunkSummary s = summaries.get(i);
            JsonObject o = new JsonObject();
            o.addProperty("chunkX", s.cx());
            o.addProperty("chunkZ", s.cz());
            o.addProperty("blockX", (s.cx() << 4) + 8);
            o.addProperty("blockZ", (s.cz() << 4) + 8);
            o.addProperty("count", s.total());
            o.addProperty("distanceBlocks", s.dist());
            o.addProperty("topType", s.topType());
            arr.add(o);
        }
        return arr;
    }

    private static long packChunk(int cx, int cz) {
        return (cx & 0xFFFFFFFFL) | ((cz & 0xFFFFFFFFL) << 32);
    }

    private static int unpackChunkX(long packed) {
        return (int) packed;
    }

    private static int unpackChunkZ(long packed) {
        return (int) (packed >>> 32);
    }
}

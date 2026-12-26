package dev.loadmoder.companion.compat;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import dev.loadmoder.companion.config.OverlayClientConfig;
import net.minecraft.client.Minecraft;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Bounded per-world/server client-side in-game chat ring buffer.
 * Keeps up to 8 recent worlds/servers x 250 messages (~180 KB max total memory cap)
 * so chat history never leaks across different worlds or servers.
 */
public final class ChatHistoryBuffer {
    public static final int MAX_ENTRIES_PER_WORLD = 250;
    public static final int MAX_WORLDS = 8;
    private static final Pattern ANGLE_SENDER = Pattern.compile("^<([^>]{1,32})>\\s+(.+)$", Pattern.DOTALL);
    private static final Pattern WHISPER_PATTERN = Pattern.compile(
        "(?i)(whispers to you:|you whisper to|\\[.*->.*\\]|\\(from\\s+|\\(to\\s+)"
    );
    private static final AtomicLong SEQ = new AtomicLong(1L);

    public record ChatEntry(
        String id,
        long timestampMs,
        String text,
        String sender,
        String category,
        boolean mentioned,
        String worldKey
    ) {}

    private static final class WorldChatBucket {
        final String worldKey;
        String worldLabel;
        final Deque<ChatEntry> entries = new ArrayDeque<>(MAX_ENTRIES_PER_WORLD + 4);

        WorldChatBucket(String worldKey, String worldLabel) {
            this.worldKey = worldKey;
            this.worldLabel = (worldLabel != null && !worldLabel.isBlank()) ? worldLabel : worldKey;
        }
    }

    private static final LinkedHashMap<String, WorldChatBucket> BUCKETS =
        new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, WorldChatBucket> eldest) {
                return size() > MAX_WORLDS;
            }
        };

    private ChatHistoryBuffer() {}

    public static synchronized ChatEntry record(
        String rawText,
        boolean isPlayerMessage,
        WorldScopeResolver.WorldScope scope
    ) {
        if (rawText == null || scope == null || !scope.isPresent()) {
            return null;
        }
        String clean = rawText.replaceAll("§[0-9a-fk-orA-FK-OR]", "").trim();
        if (clean.isEmpty()) return null;

        String sender = "";
        String category = isPlayerMessage ? "player" : "system";
        String bodyForMention = clean;

        Matcher m = ANGLE_SENDER.matcher(clean);
        if (m.matches()) {
            sender = m.group(1).trim();
            bodyForMention = m.group(2);
            category = "player";
        } else if (WHISPER_PATTERN.matcher(clean).find()) {
            category = "whisper";
        }

        boolean mentioned = detectMention(bodyForMention, sender);
        String worldKey = scope.worldKey();
        ChatEntry entry = new ChatEntry(
            "chat-" + SEQ.getAndIncrement(),
            System.currentTimeMillis(),
            clean.length() > 512 ? clean.substring(0, 512) : clean,
            sender,
            category,
            mentioned,
            worldKey
        );

        WorldChatBucket bucket = BUCKETS.get(worldKey);
        if (bucket == null) {
            bucket = new WorldChatBucket(worldKey, scope.worldLabel());
            BUCKETS.put(worldKey, bucket);
        } else if (scope.worldLabel() != null && !scope.worldLabel().isBlank()) {
            bucket.worldLabel = scope.worldLabel();
        }

        if (bucket.entries.size() >= MAX_ENTRIES_PER_WORLD) {
            bucket.entries.removeFirst();
        }
        bucket.entries.addLast(entry);
        return entry;
    }

    public static synchronized List<ChatEntry> snapshot(String worldKey) {
        if (worldKey == null || worldKey.isBlank()) {
            return List.of();
        }
        WorldChatBucket bucket = BUCKETS.get(worldKey);
        return bucket != null ? new ArrayList<>(bucket.entries) : List.of();
    }

    public static synchronized void clear(String worldKey) {
        if (worldKey == null || worldKey.isBlank()) {
            BUCKETS.clear();
            return;
        }
        BUCKETS.remove(worldKey);
    }

    public static synchronized void clearAll() {
        BUCKETS.clear();
    }

    public static JsonObject toEntryJson(ChatEntry e) {
        JsonObject obj = new JsonObject();
        obj.addProperty("id", e.id());
        obj.addProperty("timestampMs", e.timestampMs());
        obj.addProperty("text", e.text());
        if (e.sender() != null && !e.sender().isBlank()) {
            obj.addProperty("sender", e.sender());
        }
        obj.addProperty("category", e.category());
        obj.addProperty("mentioned", e.mentioned());
        if (e.worldKey() != null && !e.worldKey().isBlank()) {
            obj.addProperty("worldKey", e.worldKey());
        }
        return obj;
    }

    public static synchronized JsonObject buildHistoryListPayload(
        String requestId,
        String requestedWorldKey,
        WorldScopeResolver.WorldScope activeScope
    ) {
        String activeKey = (activeScope != null && activeScope.isPresent()) ? activeScope.worldKey() : "";
        String activeLabel = (activeScope != null && activeScope.isPresent()) ? activeScope.worldLabel() : "";
        String selectedKey = (requestedWorldKey != null && !requestedWorldKey.isBlank())
            ? requestedWorldKey.trim()
            : activeKey;

        JsonObject root = new JsonObject();
        root.addProperty("type", "chat:history-list");
        root.addProperty("requestId", requestId == null ? "" : requestId);
        root.addProperty("activeWorldKey", activeKey);
        root.addProperty("activeWorldLabel", activeLabel);
        root.addProperty("selectedWorldKey", selectedKey);

        JsonArray worldsArr = new JsonArray();
        boolean activeIncluded = false;
        for (WorldChatBucket b : BUCKETS.values()) {
            JsonObject w = new JsonObject();
            w.addProperty("worldKey", b.worldKey);
            w.addProperty("worldLabel", b.worldLabel);
            w.addProperty("count", b.entries.size());
            worldsArr.add(w);
            if (b.worldKey.equals(activeKey)) {
                activeIncluded = true;
            }
        }
        if (!activeKey.isEmpty() && !activeIncluded) {
            JsonObject w = new JsonObject();
            w.addProperty("worldKey", activeKey);
            w.addProperty("worldLabel", activeLabel.isEmpty() ? activeKey : activeLabel);
            w.addProperty("count", 0);
            worldsArr.add(w);
        }
        root.add("availableWorlds", worldsArr);

        JsonArray arr = new JsonArray();
        if (!selectedKey.isEmpty()) {
            WorldChatBucket target = BUCKETS.get(selectedKey);
            if (target != null) {
                for (ChatEntry e : target.entries) {
                    arr.add(toEntryJson(e));
                }
            }
        }
        root.add("entries", arr);
        return root;
    }

    public static JsonObject buildLiveMessagePayload(ChatEntry e) {
        JsonObject root = new JsonObject();
        root.addProperty("type", "chat:message");
        root.add("entry", toEntryJson(e));
        return root;
    }

    private static boolean detectMention(String messageBody, String sender) {
        OverlayClientConfig.ChatHistoryConfig cfg = OverlayClientConfig.getInstance().getChatHistory();
        if (cfg == null || !cfg.mentionAlertEnabled()) {
            return false;
        }
        String lowerBody = messageBody.toLowerCase(Locale.ROOT);
        Minecraft client = null;
        try {
            client = Minecraft.getInstance();
        } catch (Throwable ignored) {}
        String selfName = null;
        if (client != null && client.getUser() != null) {
            selfName = client.getUser().getName();
        }
        if (selfName != null && !selfName.isBlank()) {
            if (sender != null && sender.equalsIgnoreCase(selfName)) {
                return false;
            }
            if (containsWord(lowerBody, selfName.toLowerCase(Locale.ROOT))) {
                return true;
            }
        }
        if (cfg.mentionKeywords() != null) {
            for (String kw : cfg.mentionKeywords()) {
                if (kw == null || kw.isBlank()) continue;
                if (lowerBody.contains(kw.trim().toLowerCase(Locale.ROOT))) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean containsWord(String haystack, String needle) {
        int idx = haystack.indexOf(needle);
        while (idx >= 0) {
            boolean leftOk = idx == 0 || !Character.isLetterOrDigit(haystack.charAt(idx - 1));
            int end = idx + needle.length();
            boolean rightOk = end >= haystack.length() || !Character.isLetterOrDigit(haystack.charAt(end));
            if (leftOk && rightOk) return true;
            idx = haystack.indexOf(needle, idx + 1);
        }
        return false;
    }
}

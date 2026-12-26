package dev.loadmoder.companion.compat;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.server.packs.repository.Pack;
import net.minecraft.server.packs.repository.PackRepository;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * On-demand ResourcePackRepository bridge supporting live toggle, priority ordering, and reloadResourcePacks().
 * Filters hidden internal loader packs (Fabric/NeoForge/Forge mod resource packs) so the Overlay matches
 * Minecraft's native Resource Packs screen while preserving hidden packs automatically when applying changes.
 */
public final class ResourcePackBridge {
    private ResourcePackBridge() {}

    public static boolean isHiddenInternalPack(Pack pack) {
        if (pack == null) {
            return true;
        }
        String id = pack.getId();
        if (id == null || id.isBlank()) {
            return true;
        }
        if ("vanilla".equals(id)) {
            return false;
        }
        // Fabric API Resource Loader marks bundled mod resource packs & internal overlays with fabric_isHidden()
        try {
            Method fabricHidden = pack.getClass().getMethod("fabric_isHidden");
            if (Boolean.TRUE.equals(fabricHidden.invoke(pack))) {
                return true;
            }
        } catch (Throwable ignored) {
        }
        // NeoForge / Forge expose Pack.isHidden() for hidden internal mod resource packs
        try {
            Method isHidden = pack.getClass().getMethod("isHidden");
            if (Boolean.TRUE.equals(isHidden.invoke(pack))) {
                return true;
            }
        } catch (Throwable ignored) {
        }
        // Safe fallback for loader-synthesized internal aggregate packs
        if ("fabric".equals(id) || "mod_resources".equals(id)) {
            return true;
        }
        return pack.isRequired() && pack.isFixedPosition();
    }

    public static JsonObject buildResourcePacksPayload(Minecraft client, String requestId) {
        JsonObject root = new JsonObject();
        root.addProperty("type", "resourcepacks:list");
        root.addProperty("requestId", requestId == null ? "" : requestId);

        JsonArray arr = new JsonArray();
        if (client != null && client.getResourcePackRepository() != null) {
            PackRepository repo = client.getResourcePackRepository();
            try {
                repo.reload();
            } catch (Throwable ignored) {
            }
            List<String> visibleSelectedIds = new ArrayList<>();
            Map<String, Pack> availableMap = new LinkedHashMap<>();
            for (Pack pack : repo.getAvailablePacks()) {
                if (pack == null) continue;
                availableMap.put(pack.getId(), pack);
            }
            for (String selId : repo.getSelectedIds()) {
                Pack p = availableMap.get(selId);
                if (p != null && !isHiddenInternalPack(p)) {
                    visibleSelectedIds.add(selId);
                }
            }

            for (Pack pack : availableMap.values()) {
                if (isHiddenInternalPack(pack)) {
                    continue;
                }
                String id = pack.getId();
                int orderIdx = visibleSelectedIds.indexOf(id);
                JsonObject obj = new JsonObject();
                obj.addProperty("id", id);
                obj.addProperty("title", pack.getTitle() != null ? pack.getTitle().getString() : id);
                obj.addProperty("description", pack.getDescription() != null ? pack.getDescription().getString() : "");
                obj.addProperty("selected", orderIdx >= 0);
                obj.addProperty("required", pack.isRequired());
                obj.addProperty("fixedPosition", pack.isFixedPosition());
                obj.addProperty("compatible", pack.getCompatibility() == null || pack.getCompatibility().isCompatible());
                obj.addProperty("orderIndex", orderIdx);
                arr.add(obj);
            }
        }

        root.add("packs", arr);
        return root;
    }

    public static String applyResourcePacks(Minecraft client, List<String> requestedIds) {
        if (client == null || client.getResourcePackRepository() == null) {
            return "Minecraft resource pack repository is unavailable";
        }
        try {
            PackRepository repo = client.getResourcePackRepository();
            repo.reload();

            Map<String, Pack> availableMap = new LinkedHashMap<>();
            List<String> fixedRequiredVisibleIds = new ArrayList<>();
            for (Pack pack : repo.getAvailablePacks()) {
                if (pack == null) continue;
                String id = pack.getId();
                availableMap.put(id, pack);
                if (!"vanilla".equals(id) && !isHiddenInternalPack(pack) && pack.isRequired()) {
                    fixedRequiredVisibleIds.add(id);
                }
            }

            // Preserve currently-selected hidden internal mod packs so mod assets remain active.
            Set<String> preservedHiddenSelected = new LinkedHashSet<>();
            for (String curId : repo.getSelectedIds()) {
                Pack p = availableMap.get(curId);
                if (p != null && isHiddenInternalPack(p)) {
                    preservedHiddenSelected.add(curId);
                }
            }

            // Order: vanilla -> required/fixed visible packs -> preserved hidden packs -> non-fixed requested packs.
            List<String> finalIds = new ArrayList<>();
            if (availableMap.containsKey("vanilla")) {
                finalIds.add("vanilla");
            }
            for (String req : fixedRequiredVisibleIds) {
                if (!finalIds.contains(req)) {
                    finalIds.add(req);
                }
            }
            if (requestedIds != null) {
                for (String id : requestedIds) {
                    if (id == null || id.isBlank()) continue;
                    Pack p = availableMap.get(id);
                    if (p != null && !isHiddenInternalPack(p) && p.isFixedPosition() && !finalIds.contains(id)) {
                        finalIds.add(id);
                    }
                }
            }
            for (String hiddenId : preservedHiddenSelected) {
                if (!finalIds.contains(hiddenId)) {
                    finalIds.add(hiddenId);
                }
            }
            if (requestedIds != null) {
                for (String id : requestedIds) {
                    if (id == null || id.isBlank()) continue;
                    Pack p = availableMap.get(id);
                    if (p == null || "vanilla".equals(id) || isHiddenInternalPack(p) || p.isFixedPosition()) {
                        continue;
                    }
                    finalIds.remove(id);
                    finalIds.add(id);
                }
            }

            repo.setSelected(finalIds);
            if (client.options != null) {
                client.options.resourcePacks.clear();
                client.options.incompatibleResourcePacks.clear();
                for (Pack selectedPack : repo.getSelectedPacks()) {
                    if (selectedPack == null) continue;
                    String id = selectedPack.getId();
                    if ("vanilla".equals(id) || selectedPack.isFixedPosition() || isHiddenInternalPack(selectedPack)) {
                        continue;
                    }
                    client.options.resourcePacks.add(id);
                    if (selectedPack.getCompatibility() != null && !selectedPack.getCompatibility().isCompatible()) {
                        client.options.incompatibleResourcePacks.add(id);
                    }
                }
                client.options.save();
            }
            client.reloadResourcePacks();
            return null;
        } catch (Throwable ex) {
            return ex.getMessage() != null ? ex.getMessage() : "Failed to reload resource packs";
        }
    }
}

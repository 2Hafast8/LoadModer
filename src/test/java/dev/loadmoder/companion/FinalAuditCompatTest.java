package dev.loadmoder.companion;

import com.google.gson.JsonObject;
import dev.loadmoder.companion.compat.ChatHistoryBuffer;
import dev.loadmoder.companion.compat.LagDiagnosticsBridge;
import dev.loadmoder.companion.compat.SimpleVoiceChatBridge;
import dev.loadmoder.companion.compat.WorldScopeResolver;
import dev.loadmoder.companion.config.CompanionI18n;
import dev.loadmoder.companion.config.OverlayClientConfig;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FinalAuditCompatTest {
    @AfterEach
    void cleanupChatBuffer() {
        ChatHistoryBuffer.clearAll();
    }

    @Test
    void worldScopeResolverPreservesUniqueNonAsciiKeys() {
        assertEquals("sp:survival_one", WorldScopeResolver.buildSingleplayerKey("Survival One"));

        String jp1 = WorldScopeResolver.buildSingleplayerKey("サバイバル1");
        String jp2 = WorldScopeResolver.buildSingleplayerKey("サバイバル2");
        String kr = WorldScopeResolver.buildSingleplayerKey("한국어월드");
        String sym1 = WorldScopeResolver.buildSingleplayerKey("!!!");
        String sym2 = WorldScopeResolver.buildSingleplayerKey("???");

        assertNotEquals("sp:_", jp1);
        assertNotEquals(jp1, jp2);
        assertNotEquals(jp1, kr);
        assertNotEquals(sym1, sym2);
        assertTrue(sym1.startsWith("sp:w_"));
        assertEquals(sym1, WorldScopeResolver.buildSingleplayerKey("!!!"));
    }

    @Test
    void chatHistoryBufferEnforcesLruWorldCapAndPerWorldRingBuffer() {
        ChatHistoryBuffer.clearAll();

        for (int w = 1; w <= 10; w++) {
            var scope = new WorldScopeResolver.WorldScope("sp:world_" + w, "World " + w, "singleplayer", "World_" + w);
            ChatHistoryBuffer.record("<Steve> hello " + w, true, scope);
        }

        // Oldest 2 worlds evicted when MAX_WORLDS (8) is exceeded.
        assertTrue(ChatHistoryBuffer.snapshot("sp:world_1").isEmpty());
        assertTrue(ChatHistoryBuffer.snapshot("sp:world_2").isEmpty());
        for (int w = 3; w <= 10; w++) {
            assertEquals(1, ChatHistoryBuffer.snapshot("sp:world_" + w).size());
        }

        // Clear removes bucket from LRU map instead of retaining an empty entry.
        ChatHistoryBuffer.clear("sp:world_3");
        assertTrue(ChatHistoryBuffer.snapshot("sp:world_3").isEmpty());

        var busyScope = new WorldScopeResolver.WorldScope("sp:busy", "Busy", "singleplayer", "Busy");
        for (int i = 1; i <= 265; i++) {
            ChatHistoryBuffer.record("<Alex> msg " + i, true, busyScope);
        }
        List<ChatHistoryBuffer.ChatEntry> entries = ChatHistoryBuffer.snapshot("sp:busy");
        assertEquals(ChatHistoryBuffer.MAX_ENTRIES_PER_WORLD, entries.size());
        assertEquals("<Alex> msg 16", entries.get(0).text());
        assertEquals("<Alex> msg 265", entries.get(entries.size() - 1).text());

        // Multiline angle-bracket messages still extract sender (Pattern.DOTALL).
        ChatHistoryBuffer.ChatEntry multi = ChatHistoryBuffer.record("<Steve> line1\nline2", true, busyScope);
        assertEquals("Steve", multi.sender());
        assertEquals("player", multi.category());
    }

    @Test
    void simpleVoiceChatDiffSignatureDetectsPerPlayerStateChanges() {
        var basePlayer = new SimpleVoiceChatBridge.SvcPlayerSnapshot(
            "11111111-1111-1111-1111-111111111111", "Steve", false, false, false, false, 1.0
        );
        var volChanged = new SimpleVoiceChatBridge.SvcPlayerSnapshot(
            "11111111-1111-1111-1111-111111111111", "Steve", false, false, false, false, 0.5
        );
        var flagChanged = new SimpleVoiceChatBridge.SvcPlayerSnapshot(
            "11111111-1111-1111-1111-111111111111", "Steve", false, false, true, false, 1.0
        );
        var otherPlayer = new SimpleVoiceChatBridge.SvcPlayerSnapshot(
            "22222222-2222-2222-2222-222222222222", "Alex", false, false, false, false, 1.0
        );

        var snapBase = new SimpleVoiceChatBridge.SvcStateSnapshot(
            true, true, false, false, false, 1.0, null, List.of(), List.of(basePlayer)
        );
        var snapVol = new SimpleVoiceChatBridge.SvcStateSnapshot(
            true, true, false, false, false, 1.0, null, List.of(), List.of(volChanged)
        );
        var snapFlag = new SimpleVoiceChatBridge.SvcStateSnapshot(
            true, true, false, false, false, 1.0, null, List.of(), List.of(flagChanged)
        );
        var snapOther = new SimpleVoiceChatBridge.SvcStateSnapshot(
            true, true, false, false, false, 1.0, null, List.of(), List.of(otherPlayer)
        );

        assertNotEquals(snapBase.diffSignature(), snapVol.diffSignature());
        assertNotEquals(snapBase.diffSignature(), snapFlag.diffSignature());
        assertNotEquals(snapBase.diffSignature(), snapOther.diffSignature());
    }

    @Test
    void lagDiagnosticsFiltersNonFiniteAndNegativeSparkMetrics() {
        JsonObject sp = new JsonObject();

        assertTrue(LagDiagnosticsBridge.addFiniteNonNegative(sp, "tps10s", 20.0, 1.0));
        assertTrue(LagDiagnosticsBridge.addFiniteNonNegative(sp, "cpuProcessPercent", 0.25, 100.0));
        assertTrue(LagDiagnosticsBridge.addFiniteNonNegative(sp, "zeroVal", 0.0, 1.0));

        assertFalse(LagDiagnosticsBridge.addFiniteNonNegative(sp, "nanVal", Double.NaN, 1.0));
        assertFalse(LagDiagnosticsBridge.addFiniteNonNegative(sp, "posInf", Double.POSITIVE_INFINITY, 1.0));
        assertFalse(LagDiagnosticsBridge.addFiniteNonNegative(sp, "negInf", Double.NEGATIVE_INFINITY, 1.0));
        assertFalse(LagDiagnosticsBridge.addFiniteNonNegative(sp, "negVal", -0.1, 1.0));
        assertFalse(LagDiagnosticsBridge.addFiniteNonNegative(sp, "nullVal", null, 1.0));
        assertFalse(LagDiagnosticsBridge.addFiniteNonNegative(sp, "strVal", "20.0", 1.0));

        assertEquals(20.0, sp.get("tps10s").getAsDouble(), 1e-9);
        assertEquals(25.0, sp.get("cpuProcessPercent").getAsDouble(), 1e-9);
        assertEquals(0.0, sp.get("zeroVal").getAsDouble(), 1e-9);
        assertFalse(sp.has("nanVal"));
        assertFalse(sp.has("posInf"));
        assertFalse(sp.has("negInf"));
        assertFalse(sp.has("negVal"));
        assertFalse(sp.has("nullVal"));
        assertFalse(sp.has("strVal"));
    }

    @Test
    void companionI18nDefaultsToEnglishAndDetectsIndonesianLocale() {
        assertTrue(CompanionI18n.isIndonesianCode("id_id"));
        assertTrue(CompanionI18n.isIndonesianCode("ID"));
        assertTrue(CompanionI18n.isIndonesianCode(" id_ID "));
        assertFalse(CompanionI18n.isIndonesianCode("en_us"));
        assertFalse(CompanionI18n.isIndonesianCode("fr_fr"));
        assertFalse(CompanionI18n.isIndonesianCode(null));
        assertFalse(CompanionI18n.isIndonesianCode(""));

        assertFalse(CompanionI18n.isIndonesian());
        assertEquals("English", CompanionI18n.tr("English", "Indonesia"));
        assertEquals("Direct Sub-Rect (Fast)", OverlayClientConfig.GpuUploadMode.DIRECT_SUBRECT.label());
        assertEquals("Automatic", OverlayClientConfig.ShaderCompatMode.AUTO.label());
        assertEquals("Force Native", OverlayClientConfig.RenderModePref.NATIVE.label());
        assertEquals("Force OSR", OverlayClientConfig.RenderModePref.OSR.label());
        assertEquals("Disable Blur (Light)", OverlayClientConfig.BlurModePref.REDUCED.label());
        assertEquals("Full Blur", OverlayClientConfig.BlurModePref.FULL.label());
    }
}

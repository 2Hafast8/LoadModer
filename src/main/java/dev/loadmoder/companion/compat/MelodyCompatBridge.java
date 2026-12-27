package dev.loadmoder.companion.compat;

import dev.loadmoder.companion.platform.PlatformBridge;
import net.minecraft.client.Minecraft;
import net.minecraft.client.OptionInstance;
import net.minecraft.sounds.SoundSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

/**
 * Zero-hard-dependency integration for Keksuccino's Melody mod + Vanilla Minecraft background music.
 * Automatically ducks/pauses in-game background music while LoadModer Overlay Music Player is playing
 * and cleanly restores the player's exact original volume/playback state when paused, stopped, or disconnected.
 */
public final class MelodyCompatBridge {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");

    private static boolean currentlyDucked = false;
    private static Double savedVanillaMusicVolume = null;
    private static final List<Object> pausedMelodyClips = new ArrayList<>();

    private MelodyCompatBridge() {}

    public static boolean isMelodyInstalled() {
        if (PlatformBridge.isModLoaded("melody")) {
            return true;
        }
        try {
            Class.forName("de.keksuccino.melody.Melody", false, MelodyCompatBridge.class.getClassLoader());
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    /**
     * Must be invoked on Minecraft's main client thread.
     */
    public static void applyOverlayMusicState(Minecraft client, boolean overlayMusicPlaying, boolean autoMuteEnabled) {
        if (client == null) return;
        boolean shouldDuck = overlayMusicPlaying && autoMuteEnabled;
        if (shouldDuck == currentlyDucked) {
            return;
        }
        if (shouldDuck) {
            duckGameAndMelodyMusic(client);
        } else {
            restoreGameAndMelodyMusic(client);
        }
    }

    public static void restoreIfDucked(Minecraft client) {
        if (!currentlyDucked) return;
        restoreGameAndMelodyMusic(client);
    }

    private static void duckGameAndMelodyMusic(Minecraft client) {
        currentlyDucked = true;
        try {
            if (client.getMusicManager() != null) {
                client.getMusicManager().stopPlaying();
            }
        } catch (Throwable ignored) {
        }
        try {
            if (client.getSoundManager() != null) {
                client.getSoundManager().stop(null, SoundSource.MUSIC);
            }
        } catch (Throwable ignored) {
        }
        try {
            if (client.options != null) {
                OptionInstance<Double> musicOpt = client.options.getSoundSourceOptionInstance(SoundSource.MUSIC);
                if (musicOpt != null) {
                    if (savedVanillaMusicVolume == null) {
                        savedVanillaMusicVolume = musicOpt.get();
                    }
                    if (savedVanillaMusicVolume != null && savedVanillaMusicVolume > 0.0) {
                        musicOpt.set(0.0);
                    }
                }
            }
        } catch (Throwable ex) {
            LOGGER.debug("Vanilla music duck skipped: {}", ex.getMessage());
        }

        if (isMelodyInstalled()) {
            notifyMelodyVolumeListeners(SoundSource.MUSIC, 0.0f);
            pauseActiveMelodyClips();
        }
    }

    private static void restoreGameAndMelodyMusic(Minecraft client) {
        currentlyDucked = false;
        Float restoreVol = savedVanillaMusicVolume != null ? savedVanillaMusicVolume.floatValue() : null;
        try {
            if (savedVanillaMusicVolume != null && client != null && client.options != null) {
                OptionInstance<Double> musicOpt = client.options.getSoundSourceOptionInstance(SoundSource.MUSIC);
                if (musicOpt != null) {
                    musicOpt.set(savedVanillaMusicVolume);
                }
            }
        } catch (Throwable ex) {
            LOGGER.debug("Vanilla music restore skipped: {}", ex.getMessage());
        } finally {
            savedVanillaMusicVolume = null;
        }

        if (restoreVol != null && isMelodyInstalled()) {
            notifyMelodyVolumeListeners(SoundSource.MUSIC, restoreVol);
        }
        resumePausedMelodyClips();
    }

    @SuppressWarnings("unchecked")
    private static void notifyMelodyVolumeListeners(SoundSource source, float volume) {
        try {
            Class<?> observerCls = Class.forName(
                "de.keksuccino.melody.resources.audio.MinecraftSoundSettingsObserver"
            );
            Method getListeners = observerCls.getMethod("getVolumeListeners");
            Object result = getListeners.invoke(null);
            if (result instanceof Collection<?> listeners) {
                for (Object item : new ArrayList<>(listeners)) {
                    if (item instanceof java.util.function.BiConsumer consumer) {
                        try {
                            consumer.accept(source, volume);
                        } catch (Throwable ignored) {
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private static void pauseActiveMelodyClips() {
        pausedMelodyClips.clear();
        String[] candidateManagers = {
            "de.keksuccino.melody.resources.audio.openal.ALAudioClip",
            "de.keksuccino.fancymenu.customization.layout.editor.AudioHandler",
            "de.keksuccino.fancymenu.util.rendering.ui.AudioHandler"
        };
        for (String clsName : candidateManagers) {
            try {
                Class<?> cls = Class.forName(clsName);
                for (Field f : cls.getDeclaredFields()) {
                    if (!java.lang.reflect.Modifier.isStatic(f.getModifiers())) continue;
                    f.setAccessible(true);
                    Object val = f.get(null);
                    if (val instanceof Collection<?> col) {
                        for (Object item : new ArrayList<>(col)) {
                            tryPauseClip(item);
                        }
                    } else if (val instanceof java.util.Map<?, ?> map) {
                        for (Object item : new ArrayList<>(map.values())) {
                            tryPauseClip(item);
                        }
                    }
                }
            } catch (Throwable ignored) {
            }
        }
    }

    private static void tryPauseClip(Object clip) {
        if (clip == null) return;
        try {
            Method isPlaying = clip.getClass().getMethod("isPlaying");
            if (Boolean.TRUE.equals(isPlaying.invoke(clip))) {
                Method pause = clip.getClass().getMethod("pause");
                pause.invoke(clip);
                pausedMelodyClips.add(clip);
            }
        } catch (Throwable ignored) {
        }
    }

    private static void resumePausedMelodyClips() {
        if (pausedMelodyClips.isEmpty()) return;
        for (Object clip : pausedMelodyClips) {
            try {
                Method resume = clip.getClass().getMethod("resume");
                resume.invoke(clip);
            } catch (Throwable ignored) {
                try {
                    Method play = clip.getClass().getMethod("play");
                    play.invoke(clip);
                } catch (Throwable ignored2) {
                }
            }
        }
        pausedMelodyClips.clear();
    }
}

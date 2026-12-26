import { describe, it, expect, afterEach } from "vitest";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import {
  detectHardwareProfile,
  getPowerProfilePreset,
  isDiscreteGpuDevice,
  readStartupPowerProfileHint,
} from "../src/desktop/main/hardwareProfile.js";
import {
  applyAutoHardwarePowerProfileIfUnset,
  applyPowerProfilePreset,
  loadDesktopSettings,
  normalizeDesktopSettings,
  updateDesktopSettings,
} from "../src/desktop/main/desktopSettings.js";
import { computeOverlayRenderGeometry } from "../src/desktop/overlay/protocol.js";
import { resolveEffectiveOverlayRenderMode } from "../src/desktop/overlay/service.js";
import { OverlayBridgeServer } from "../src/desktop/overlay/bridgeServer.js";

describe("Phase 0 Extreme Lightweight, Zero-Tax Idle & iGPU Optimization", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  describe("Hardware Auto-Detect & 3 Power Profiles", () => {
    it("classifies integrated vs discrete GPUs accurately", () => {
      expect(isDiscreteGpuDevice({ description: "Intel(R) Iris(R) Xe Graphics", vendorId: 0x8086 })).toBe(false);
      expect(isDiscreteGpuDevice({ description: "Intel(R) UHD Graphics 770", vendorId: 0x8086 })).toBe(false);
      expect(isDiscreteGpuDevice({ description: "AMD Radeon(TM) Graphics", vendorId: 0x1002 })).toBe(false);
      expect(isDiscreteGpuDevice({ description: "AMD Radeon 780M Graphics", vendorId: 0x1002 })).toBe(false);
      expect(isDiscreteGpuDevice({ description: "Microsoft Basic Render Driver" })).toBe(false);

      expect(isDiscreteGpuDevice({ description: "NVIDIA GeForce RTX 4060", vendorId: 0x10de })).toBe(true);
      expect(isDiscreteGpuDevice({ description: "AMD Radeon RX 7700 XT", vendorId: 0x1002 })).toBe(true);
      expect(isDiscreteGpuDevice({ description: "Intel(R) Arc(TM) A750 Graphics", vendorId: 0x8086 })).toBe(true);
    });

    it("recommends Eco / iGPU Safe for iGPU-only laptops or RAM <= 16 GB", () => {
      const i5Laptop = detectHardwareProfile(16 * 1024 ** 3, {
        gpuDevice: [{ description: "Intel(R) Iris(R) Xe Graphics", vendorId: 0x8086 }],
      });
      expect(i5Laptop.hasDiscreteGpu).toBe(false);
      expect(i5Laptop.recommendedProfile).toBe("eco");

      const dgpu16Gb = detectHardwareProfile(16 * 1024 ** 3, {
        gpuDevice: [{ description: "NVIDIA GeForce RTX 3060", vendorId: 0x10de }],
      });
      expect(dgpu16Gb.hasDiscreteGpu).toBe(true);
      expect(dgpu16Gb.recommendedProfile).toBe("eco");

      const dgpu20Gb = detectHardwareProfile(20 * 1024 ** 3, {
        gpuDevice: [{ description: "NVIDIA GeForce RTX 4060", vendorId: 0x10de }],
      });
      expect(dgpu20Gb.recommendedProfile).toBe("balanced");

      const highEndRig = detectHardwareProfile(32 * 1024 ** 3, {
        gpuDevice: [{ description: "NVIDIA GeForce RTX 4080", vendorId: 0x10de }],
      });
      expect(highEndRig.recommendedProfile).toBe("high-end");
    });

    it("provides Eco preset with blur off, 0.75 OSR scale, 1.0 DPR cap, 30 FPS / 6 Mbps recorder, and hibernate on", () => {
      const eco = getPowerProfilePreset("eco");
      expect(eco.hibernateOnPlay).toBe(true);
      expect(eco.preferNativeOverlay).toBe(true);
      expect(eco.performanceMode.mode).toBe("on");
      expect(eco.performanceMode.reduceBlur).toBe(true);
      expect(eco.performanceMode.osrScaleFactor).toBe(0.75);
      expect(eco.performanceMode.maxOsrDpr).toBe(1.0);
      expect(eco.recorderDefaults.fps).toBe(30);
      expect(eco.recorderDefaults.bitrateMbps).toBe(6);

      const highEnd = getPowerProfilePreset("high-end");
      expect(highEnd.hibernateOnPlay).toBe(false);
      expect(highEnd.performanceMode.reduceBlur).toBe(false);
      expect(highEnd.recorderDefaults.fps).toBe(60);
    });

    it("persists auto-detected Eco profile atomically and never overwrites a manual user choice", async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), "lm-hw-prof-"));
      tempDirs.push(dir);
      const filePath = path.join(dir, "desktop-settings.json");

      const base = await loadDesktopSettings(filePath);
      expect(base.powerProfileSource).toBe("auto");

      const hwEco = detectHardwareProfile(8 * 1024 ** 3, {
        gpuDevice: [{ description: "Intel(R) Iris(R) Xe Graphics", vendorId: 0x8086 }],
      });
      const applied = await applyAutoHardwarePowerProfileIfUnset(hwEco, filePath);
      expect(applied.powerProfile).toBe("eco");
      expect(applied.powerProfileSource).toBe("auto");
      expect(applied.recorder.fps).toBe(30);
      expect(applied.recorder.bitrateMbps).toBe(6);
      expect(readStartupPowerProfileHint(filePath)).toBe("eco");

      // User manually switches to high-end
      const manual = applyPowerProfilePreset(applied, "high-end", "manual");
      await updateDesktopSettings(manual, filePath);
      const rawJson = JSON.parse(await readFile(filePath, "utf8"));
      expect(rawJson.powerProfile).toBe("high-end");
      expect(rawJson.powerProfileSource).toBe("manual");

      // Next startup auto-detect must respect manual preference
      const afterRestart = await applyAutoHardwarePowerProfileIfUnset(hwEco, filePath);
      expect(afterRestart.powerProfile).toBe("high-end");
      expect(afterRestart.powerProfileSource).toBe("manual");
    });

    it("normalizes partial/legacy desktop settings without losing Fase 0 defaults", () => {
      const normalized = normalizeDesktopSettings({ minimizeToTray: false });
      expect(normalized.minimizeToTray).toBe(false);
      expect(normalized.hibernateOnPlay).toBe(true);
      expect(normalized.preferNativeOverlay).toBe(true);
      expect(normalized.performanceMode.maxOsrDpr).toBe(1.0);
    });
  });

  describe("Native Overlay Mode & OSR DPR Cap", () => {
    it("selects Native Overlay in Borderless/Windowed and Clean Capture, and OSR only in Exclusive Fullscreen", () => {
      expect(
        resolveEffectiveOverlayRenderMode({
          preferNativeOverlay: true,
          fullscreen: false,
          cleanCaptureActive: false,
        })
      ).toBe("native");

      expect(
        resolveEffectiveOverlayRenderMode({
          preferNativeOverlay: true,
          fullscreen: true,
          cleanCaptureActive: false,
        })
      ).toBe("osr");

      expect(
        resolveEffectiveOverlayRenderMode({
          preferNativeOverlay: false,
          fullscreen: false,
          cleanCaptureActive: true,
        })
      ).toBe("native");

      expect(
        resolveEffectiveOverlayRenderMode({
          preferNativeOverlay: false,
          fullscreen: false,
          cleanCaptureActive: false,
        })
      ).toBe("osr");
    });

    it("caps OSR backing bitmap resolution when maxOsrDpr=1.0 on HiDPI (150%) laptops", () => {
      const uncapped = computeOverlayRenderGeometry(1920, 1080, 1.0, 1.5);
      const capped = computeOverlayRenderGeometry(1920, 1080, 1.0, 1.5, 1.0);
      // At 150% DPI, uncapped dipWidth is 1280 (renders 1920px bitmap); capped reduces bitmap to 1280px
      expect(uncapped.dipWidth).toBe(1280);
      expect(capped.dipWidth).toBeLessThan(uncapped.dipWidth);
      expect(Math.round(capped.dipWidth * 1.5)).toBe(1280);
      expect(Math.round(capped.dipHeight * 1.5)).toBe(720);
    });

    it("tracks renderMode and powerProfile cleanly on OverlayBridgeServer", () => {
      const bridge = new OverlayBridgeServer({ port: 0 });
      expect(bridge.currentRenderMode).toBe("native");
      expect(bridge.currentPowerProfile).toBe("balanced");

      let changedCount = 0;
      bridge.on("render-mode-changed", () => {
        changedCount++;
      });

      bridge.setRenderMode("osr", "eco");
      expect(bridge.currentRenderMode).toBe("osr");
      expect(bridge.currentPowerProfile).toBe("eco");
      expect(changedCount).toBe(1);

      // Idempotent duplicate update does not re-emit
      bridge.setRenderMode("osr", "eco");
      expect(changedCount).toBe(1);
    });
  });
});

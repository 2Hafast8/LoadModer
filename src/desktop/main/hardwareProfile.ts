import os from 'node:os';
import { readFileSync } from 'node:fs';
import type {
  LitematicaDefaultMode,
  OverlayBlurMode,
  OverlayIdleUnloadSec,
  OverlayRenderModePreference,
  PerformanceModeConfig,
  PowerProfileId,
  SmtcSyncMode,
} from '../overlay/protocol.js';

export type { PowerProfileId };

export interface GpuDeviceInfoLike {
  vendorId?: number;
  deviceId?: number;
  active?: boolean;
  description?: string;
  deviceString?: string;
  driverVendor?: string;
}

export interface GpuInfoLike {
  gpuDevice?: GpuDeviceInfoLike[];
  auxAttributes?: Record<string, unknown>;
}

export interface HardwareProfileReport {
  totalRamGb: number;
  gpuNames: string[];
  hasDiscreteGpu: boolean;
  recommendedProfile: PowerProfileId;
  reason: string;
}

export interface PowerProfilePreset {
  profile: PowerProfileId;
  hibernateOnPlay: boolean;
  preferNativeOverlay: boolean;
  overlayRenderMode: OverlayRenderModePreference;
  overlayIdleUnloadSec: OverlayIdleUnloadSec;
  blurMode: OverlayBlurMode;
  litematicaDefaultMode: LitematicaDefaultMode;
  world3dLyricsEnabled: boolean;
  smtcSyncMode: SmtcSyncMode;
  performanceMode: PerformanceModeConfig;
  recorderDefaults: {
    fps: 30 | 60;
    bitrateMbps: number;
  };
  chromium: {
    diskCacheSizeBytes: number;
    mediaCacheSizeBytes: number;
    maxOldSpaceSizeMb: number;
  };
}

const NVIDIA_VENDOR_ID = 0x10de;
const AMD_VENDOR_ID = 0x1002;
const INTEL_VENDOR_ID = 0x8086;

const INTEGRATED_GPU_RE =
  /intel.*(?:uhd|hd graphics|iris|integrated)|amd.*(?:radeon\(tm\) graphics|radeon graphics|vega\s*\d|680m|780m|660m|760m|610m|apu)|microsoft basic render|vmware|virtualbox|llvmpipe|swiftshader/i;

const DISCRETE_GPU_RE =
  /nvidia|geforce|rtx\s*\d|gtx\s*\d|quadro|radeon\s+rx\s*\d|radeon\s+pro\s+w|intel.*arc(?:\(tm\))?\s+[ab]\d/i;

export function isDiscreteGpuDevice(dev: GpuDeviceInfoLike): boolean {
  const name = `${dev.description ?? ''} ${dev.deviceString ?? ''} ${dev.driverVendor ?? ''}`.trim();
  if (name) {
    if (INTEGRATED_GPU_RE.test(name)) return false;
    if (DISCRETE_GPU_RE.test(name)) return true;
  }
  if (dev.vendorId === NVIDIA_VENDOR_ID) {
    return true;
  }
  if (dev.vendorId === AMD_VENDOR_ID && !name) {
    // Unknown unnamed AMD device could be integrated Radeon Graphics on Ryzen laptops; stay conservative
    return false;
  }
  if (dev.vendorId === INTEL_VENDOR_ID) {
    return /arc(?:\(tm\))?\s+[ab]\d/i.test(name);
  }
  return false;
}

export function detectHardwareProfile(
  totalMemoryBytes: number = os.totalmem(),
  gpuInfo?: GpuInfoLike | null
): HardwareProfileReport {
  const totalRamGb = Math.max(1, Math.round((totalMemoryBytes / (1024 * 1024 * 1024)) * 10) / 10);
  const devices = Array.isArray(gpuInfo?.gpuDevice) ? gpuInfo.gpuDevice : [];

  const gpuNames: string[] = [];
  let hasDiscreteGpu = false;

  for (const dev of devices) {
    const label = (dev.description || dev.deviceString || '').trim();
    if (label && !gpuNames.includes(label)) {
      gpuNames.push(label);
    } else if (!label && typeof dev.vendorId === 'number') {
      const vendorHex = `0x${dev.vendorId.toString(16)}`;
      if (!gpuNames.includes(vendorHex)) gpuNames.push(vendorHex);
    }
    if (isDiscreteGpuDevice(dev)) {
      hasDiscreteGpu = true;
    }
  }

  let recommendedProfile: PowerProfileId;
  let reason: string;

  if (!hasDiscreteGpu || totalRamGb <= 16) {
    recommendedProfile = 'eco';
    if (!hasDiscreteGpu && totalRamGb <= 16) {
      reason = `iGPU-only & RAM ${totalRamGb} GB (<= 16 GB)`;
    } else if (!hasDiscreteGpu) {
      reason = `iGPU-only (${gpuNames[0] || 'Integrated GPU'})`;
    } else {
      reason = `RAM ${totalRamGb} GB (<= 16 GB)`;
    }
  } else if (totalRamGb >= 24) {
    recommendedProfile = 'high-end';
    reason = `dGPU (${gpuNames[0] || 'Discrete GPU'}) & RAM ${totalRamGb} GB`;
  } else {
    recommendedProfile = 'balanced';
    reason = `dGPU (${gpuNames[0] || 'Discrete GPU'}) & RAM ${totalRamGb} GB`;
  }

  return {
    totalRamGb,
    gpuNames,
    hasDiscreteGpu,
    recommendedProfile,
    reason,
  };
}

export function getPowerProfilePreset(profile: PowerProfileId): PowerProfilePreset {
  switch (profile) {
    case 'eco':
      return {
        profile: 'eco',
        hibernateOnPlay: true,
        preferNativeOverlay: true,
        overlayRenderMode: 'auto',
        overlayIdleUnloadSec: 30,
        blurMode: 'reduced',
        litematicaDefaultMode: '2d',
        world3dLyricsEnabled: false,
        smtcSyncMode: 'on-demand',
        performanceMode: {
          mode: 'on',
          autoFpsThreshold: 45,
          reduceBlur: true,
          osrScaleFactor: 0.75,
          maxOsrDpr: 1.0,
        },
        recorderDefaults: {
          fps: 30,
          bitrateMbps: 6,
        },
        chromium: {
          diskCacheSizeBytes: 32 * 1024 * 1024,
          mediaCacheSizeBytes: 16 * 1024 * 1024,
          maxOldSpaceSizeMb: 256,
        },
      };
    case 'high-end':
      return {
        profile: 'high-end',
        hibernateOnPlay: false,
        preferNativeOverlay: true,
        overlayRenderMode: 'auto',
        overlayIdleUnloadSec: 0,
        blurMode: 'full',
        litematicaDefaultMode: '3d',
        world3dLyricsEnabled: false,
        smtcSyncMode: 'persistent',
        performanceMode: {
          mode: 'off',
          autoFpsThreshold: 40,
          reduceBlur: false,
          osrScaleFactor: 1.0,
          maxOsrDpr: 2.0,
        },
        recorderDefaults: {
          fps: 60,
          bitrateMbps: 14,
        },
        chromium: {
          diskCacheSizeBytes: 128 * 1024 * 1024,
          mediaCacheSizeBytes: 64 * 1024 * 1024,
          maxOldSpaceSizeMb: 512,
        },
      };
    case 'custom':
    case 'balanced':
    default:
      return {
        profile: 'balanced',
        hibernateOnPlay: true,
        preferNativeOverlay: true,
        overlayRenderMode: 'auto',
        overlayIdleUnloadSec: 60,
        blurMode: 'auto',
        litematicaDefaultMode: '2d',
        world3dLyricsEnabled: false,
        smtcSyncMode: 'persistent',
        performanceMode: {
          mode: 'auto',
          autoFpsThreshold: 45,
          reduceBlur: true,
          osrScaleFactor: 0.85,
          maxOsrDpr: 1.25,
        },
        recorderDefaults: {
          fps: 60,
          bitrateMbps: 10,
        },
        chromium: {
          diskCacheSizeBytes: 64 * 1024 * 1024,
          mediaCacheSizeBytes: 32 * 1024 * 1024,
          maxOldSpaceSizeMb: 384,
        },
      };
  }
}

/**
 * Fast synchronous power-profile hint for pre-ready Chromium commandLine switches
 * (app.commandLine.appendSwitch must run before app.whenReady()).
 */
export function readStartupPowerProfileHint(settingsFilePath: string): PowerProfileId {
  try {
    const raw = JSON.parse(readFileSync(settingsFilePath, 'utf8')) as { powerProfile?: unknown };
    if (raw.powerProfile === 'eco' || raw.powerProfile === 'balanced' || raw.powerProfile === 'high-end') {
      return raw.powerProfile;
    }
    if (raw.powerProfile === 'custom') {
      const totalRamGb = os.totalmem() / (1024 * 1024 * 1024);
      return totalRamGb <= 16.5 ? 'eco' : 'balanced';
    }
  } catch {}
  const totalRamGb = os.totalmem() / (1024 * 1024 * 1024);
  return totalRamGb <= 16.5 ? 'eco' : 'balanced';
}

# LoadModer Companion Mod (`v2.0.0`)

Client-side multi-loader mod powering the **LoadModer Fullscreen In-Game Overlay (`Shift+Tab`)**, **Pinned Telemetry HUD**, **Context-Guarded Live Shader/Resource Reload**, and **Homescreen Mod Hot-Swap (`3B` / `3A`)** across Minecraft **`1.20.1` – `26.4.1`** (unified `26.4` JAR for both `26.4` & `26.4.1`).

## Key Features

- **Fullscreen-Safe In-Game Overlay (`Shift+Tab`)**: Connects to LoadModer Desktop over `127.0.0.1` WebSocket (`~/.loadmoder/overlay-bridge.json`), receives RGBA frames from Electron Offscreen Rendering (OSR), and composites them inside `GameRenderer`. Works in **Exclusive Fullscreen**, **Borderless**, and **Windowed** modes without DLL injection.
- **Pinned Telemetry HUD (2-Way Sync)**: Displays customizable FPS, XYZ coordinates, Biome, JVM RAM, World Clock, and Ping in any corner even when the overlay is closed (auto-hides with `F1`/`F3`), synced live with LoadModer Desktop.
- **5-Tab In-Game Config Screen**: Includes official LoadModer icon, Overlay & Frame Queue controls, Pinned HUD customization, Performance controls (Power Profile / Render Mode / Blur), Info & Guide, and Creator Attribution / Credits (`Hafast2008`).
- **Context-Guarded Live Actions (`GameContextGuard`)**:
  - **Shader Packs & Resource Packs**: Always reloaded live (`client.reloadResources()` + Sodium/Iris/Embeddium/Oculus pipeline refresh).
  - **Homescreen Mod Hot-Swap (3B / 3A)**: Mod JAR additions/toggles apply directly on the Homescreen (`client.world == null`) with optional JBR DCEVM class retransformation, or stage cleanly for 1-click relaunch when In-World.
- **10-Target Stonecutter Matrix (`1.20.1` – `26.4.1`)**: Supports **Fabric**, **Forge**, and **NeoForge** via **Stonecutter `0.10.1`** and **Gradle `9.x`** (`JDK 25` toolchain targeting Java 17/21/25 bytecode per version). The `26.4` JARs serve both `26.4` and `26.4.1`.

## Building & Testing

```bash
# Run unit tests across all active targets
./gradlew chiseledTest

# Build all 10 loader/version JARs
./gradlew chiseledBuild
```

## License, Attribution (`Hafast2008`) & Standard GPLv3 Fork Rules

Released under **[GNU General Public License v3.0 or later (`GPL-3.0-or-later`)](LICENSE)** with **Section 7 Additional Terms**. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).

- In accordance with standard GNU GPLv3 terms (Sections 4, 5, 6, 7, 10), anyone may fork, modify, and redistribute this mod without prior permission, provided all distributed builds remain licensed under `GPL-3.0-or-later` with complete Corresponding Source Code publicly available.
- Forks and derivatives MUST preserve credit to original creator **`Hafast2008` (Hafiz Noval Rianto / `@2Hafast8`)** and <https://github.com/2Hafast8/LoadModer>, include modification notices with dates, and clearly distinguish themselves from official releases.
- As a voluntary community courtesy (not an extra legal restriction), fork maintainers are welcome to share their public repository link via [GitHub Discussions](https://github.com/2Hafast8/LoadModer/discussions) or [Issues](https://github.com/2Hafast8/LoadModer/issues).

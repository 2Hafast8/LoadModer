# LoadModer Companion Mod

Clean-room MIT Fabric client-side mod powering the **LoadModer In-Game Overlay** and **Context-Guarded Live Reload / Hot-Swap** across Minecraft **`1.20.1` through `26.3`**.

## Key Features (Milestone 1)

- **Fullscreen-Safe In-Game Overlay (`Shift + Tab`)**: Connects to LoadModer Desktop over `127.0.0.1` WebSocket (`~/.loadmoder/overlay-bridge.json`), receives RGBA frames from Electron Offscreen Rendering, and composites them as an OpenGL quad inside `GameRenderer`. Works in **Exclusive Fullscreen**, **Borderless**, and **Windowed** modes without OS/C++ DLL injection.
- **Input Capture & Forwarding**: Captures mouse movement, clicks, scroll wheel, and keyboard/text input while the overlay is open and forwards them to LoadModer Desktop.
- **Context Guard**:
  - **Shader Packs & Resource Packs**: Always reloaded live without restarting Minecraft (`client.reloadResources()` + Iris pipeline refresh when present), both on the Homescreen and In-World.
  - **Mod `.jar` Actions**: Permitted for hot-swap only at the **Homescreen** (`client.world == null`). Actions initiated while **In-World** are staged and automatically flushed when returning to the Homescreen.
- **Multi-Version Build (`1.20.1` – `26.3`)**: Managed via **Stonecutter `0.10.1`** and **Gradle `9.1+`** using a **JDK 25** toolchain with per-target bytecode release (`17` for `1.20.1`, `21` for `1.21.x`, `25` for `26.3+`).

## Requirements

- **JDK 25** (`JAVA_HOME` pointing to Temurin/Adoptium JDK 25 or equivalent)
- **Gradle 9.1+** (configured in `gradle/wrapper/gradle-wrapper.properties` and GitHub Actions)

## Building & Testing

```bash
# Run unit tests across active Stonecutter target
gradle test

# Build jars for all Minecraft targets (1.20.1, 1.21.1, 1.21.4, 26.3)
gradle chiseledBuild
```

## License

Released under the [MIT License](LICENSE). All source code in this branch is written clean-room from scratch.

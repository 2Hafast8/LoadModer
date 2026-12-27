import net.fabricmc.loom.api.LoomGradleExtensionAPI
import net.neoforged.moddevgradle.dsl.NeoForgeExtension
import net.neoforged.moddevgradle.legacyforge.dsl.LegacyForgeExtension
import net.neoforged.moddevgradle.legacyforge.dsl.MixinExtension

plugins {
    java
}

val mcVersion = property("minecraft_version").toString()
val modLoader = property("mod_loader").toString()
val modId = property("mod_id").toString()
val modVersion = property("mod_version").toString()
val javaRelease = property("java_release").toString().toInt()
val isUnobfuscated = findProperty("unobfuscated")?.toString()?.toBoolean() ?: false
val junitVersion = property("junit_version").toString()

stonecutter {
    constants.match(modLoader, "fabric", "neoforge", "forge")
}

when (modLoader) {
    "fabric" -> apply(plugin = if (isUnobfuscated) "net.fabricmc.fabric-loom" else "net.fabricmc.fabric-loom-remap")
    "neoforge" -> apply(plugin = "net.neoforged.moddev")
    "forge" -> apply(plugin = "net.neoforged.moddev.legacyforge")
    else -> error("Unsupported mod_loader: $modLoader")
}

version = "$modVersion-$modLoader+mc$mcVersion"
group = property("maven_group").toString()

base {
    archivesName.set("${property("archives_base_name")}")
}

repositories {
    maven("https://maven.fabricmc.net/") { name = "Fabric" }
    maven("https://maven.neoforged.net/releases/") { name = "NeoForged" }
    maven("https://maven.minecraftforge.net/") { name = "MinecraftForge" }
    mavenCentral()
}

java {
    toolchain {
        languageVersion.set(JavaLanguageVersion.of(25))
    }
    withSourcesJar()
}

sourceSets {
    main {
        if (modLoader == "fabric" || modLoader == "neoforge") {
            java.srcDir(rootProject.file("src/compileOnlyStubs/java"))
            if (isUnobfuscated) {
                java.srcDir(rootProject.file("src/compileOnlyStubsSodium26/java"))
            } else {
                java.srcDir(rootProject.file("src/compileOnlyStubsSodiumLegacy/java"))
            }
        }
    }
}

when (modLoader) {
    "fabric" -> {
        val loaderVersion = property("loader_version").toString()
        val fabricApiVersion = property("fabric_api_version").toString()
        dependencies {
            add("minecraft", "com.mojang:minecraft:$mcVersion")
            if (isUnobfuscated) {
                add("implementation", "net.fabricmc:fabric-loader:$loaderVersion")
                add("implementation", "net.fabricmc.fabric-api:fabric-api:$fabricApiVersion")
            } else {
                val loom = project.extensions.getByName("loom") as LoomGradleExtensionAPI
                add("mappings", loom.officialMojangMappings())
                add("modImplementation", "net.fabricmc:fabric-loader:$loaderVersion")
                add("modImplementation", "net.fabricmc.fabric-api:fabric-api:$fabricApiVersion")
            }
        }
    }
    "neoforge" -> {
        val neoForgeVersion = property("neoforge_version").toString()
        extensions.configure<NeoForgeExtension>("neoForge") {
            version = neoForgeVersion
            mods {
                create("loadmoder_companion") {
                    sourceSet(sourceSets.main.get())
                }
            }
        }
    }
    "forge" -> {
        val forgeVersion = property("forge_version").toString()
        extensions.configure<LegacyForgeExtension>("legacyForge") {
            version = forgeVersion
            mods {
                create("loadmoder_companion") {
                    sourceSet(sourceSets.main.get())
                }
            }
        }
        extensions.configure<MixinExtension>("mixin") {
            add(sourceSets.main.get(), "loadmoder-companion.refmap.json")
            config("loadmoder-companion.mixins.json")
        }
        dependencies {
            add("annotationProcessor", "org.spongepowered:mixin:0.8.5:processor")
        }
    }
}

dependencies {
    testImplementation("org.junit.jupiter:junit-jupiter:$junitVersion")
    testImplementation("com.google.code.gson:gson:2.11.0")
    testImplementation("org.slf4j:slf4j-api:2.0.16")
    testImplementation("org.ow2.asm:asm:9.9")
    testImplementation("org.ow2.asm:asm-tree:9.9")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.withType<JavaCompile>().configureEach {
    options.encoding = "UTF-8"
    options.release.set(javaRelease)
}

tasks.processResources {
    val loaderVersion = findProperty("loader_version")?.toString() ?: "0.16.0"
    val props = mapOf(
        "version" to project.version.toString(),
        "mod_id" to modId,
        "minecraft_version" to mcVersion,
        "loader_version" to loaderVersion,
        "java_release" to javaRelease.toString()
    )
    inputs.properties(props)

    when (modLoader) {
        "fabric" -> {
            exclude("META-INF/neoforge.mods.toml", "META-INF/mods.toml")
            filesMatching("fabric.mod.json") { expand(props) }
        }
        "neoforge" -> {
            exclude("fabric.mod.json", "META-INF/mods.toml")
            filesMatching("META-INF/neoforge.mods.toml") { expand(props) }
            filesMatching("loadmoder-companion.mixins.json") {
                filter { line ->
                    if (line.contains("KeyMappingBypassMixin")) null else line
                }
            }
        }
        "forge" -> {
            exclude("fabric.mod.json", "META-INF/neoforge.mods.toml")
            filesMatching("META-INF/mods.toml") { expand(props) }
            filesMatching("loadmoder-companion.mixins.json") {
                filter { line ->
                    if (line.contains("KeyMappingBypassMixin")) {
                        null
                    } else if (line.trim().startsWith("\"package\":")) {
                        "$line\n  \"refmap\": \"loadmoder-companion.refmap.json\","
                    } else {
                        line
                    }
                }
            }
        }
    }
}

tasks.test {
    useJUnitPlatform()
}

tasks.jar {
    exclude("com/terraformersmc/**", "net/caffeinemc/**")
    if (modLoader == "forge") {
        manifest {
            attributes(
                "MixinConfigs" to "loadmoder-companion.mixins.json"
            )
        }
    }
    from(rootProject.file("LICENSE")) {
        rename { "${it}_$modId" }
    }
}

tasks.named<Jar>("sourcesJar") {
    exclude("com/terraformersmc/**", "net/caffeinemc/**")
}

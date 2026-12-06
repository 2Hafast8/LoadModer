plugins {
    id("fabric-loom")
}

val mcVersion = property("minecraft_version").toString()
val modId = property("mod_id").toString()
val modVersion = property("mod_version").toString()
val loaderVersion = property("loader_version").toString()
val fabricApiVersion = property("fabric_api_version").toString()
val javaRelease = property("java_release").toString().toInt()
val isUnobfuscated = property("unobfuscated").toString().toBoolean()
val junitVersion = property("junit_version").toString()

version = "$modVersion+mc$mcVersion"
group = property("maven_group").toString()

base {
    archivesName.set("${property("archives_base_name")}")
}

repositories {
    maven("https://maven.fabricmc.net/") { name = "Fabric" }
    mavenCentral()
}

java {
    toolchain {
        languageVersion.set(JavaLanguageVersion.of(25))
    }
    withSourcesJar()
}

dependencies {
    minecraft("com.mojang:minecraft:$mcVersion")
    if (!isUnobfuscated) {
        mappings("net.fabricmc:yarn:${property("yarn_mappings")}:v2")
    }
    modImplementation("net.fabricmc:fabric-loader:$loaderVersion")
    modImplementation("net.fabricmc.fabric-api:fabric-api:$fabricApiVersion")

    testImplementation("org.junit.jupiter:junit-jupiter:$junitVersion")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.withType<JavaCompile>().configureEach {
    options.encoding = "UTF-8"
    options.release.set(javaRelease)
}

tasks.processResources {
    val props = mapOf(
        "version" to project.version.toString(),
        "mod_id" to modId,
        "minecraft_version" to mcVersion,
        "loader_version" to loaderVersion,
        "java_release" to javaRelease.toString()
    )
    inputs.properties(props)
    filesMatching("fabric.mod.json") {
        expand(props)
    }
}

tasks.test {
    useJUnitPlatform()
}

tasks.jar {
    from(rootProject.file("LICENSE")) {
        rename { "${it}_$modId" }
    }
}

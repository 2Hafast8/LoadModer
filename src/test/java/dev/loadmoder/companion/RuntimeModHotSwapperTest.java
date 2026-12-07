package dev.loadmoder.companion;

import dev.loadmoder.companion.hotswap.RuntimeModHotSwapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.objectweb.asm.AnnotationVisitor;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.FieldVisitor;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.Type;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RuntimeModHotSwapperTest {
    @TempDir
    Path tempDir;

    @Test
    void parsesFabricModMetadataEntrypointsMixinsAndNestedJars() throws IOException {
        Path modJar = tempDir.resolve("sample-mod.jar");
        String fabricModJson = """
            {
              "schemaVersion": 1,
              "id": "sample_hud",
              "version": "1.2.3",
              "name": "Sample HUD",
              "environment": "client",
              "entrypoints": {
                "main": ["com.example.SampleMain"],
                "client": [{"value": "com.example.SampleClient"}]
              },
              "mixins": [
                "sample.mixins.json",
                {"config": "sample-client.mixins.json", "environment": "client"},
                {"config": "sample-server.mixins.json", "environment": "server"}
              ],
              "jars": [
                {"file": "META-INF/jars/helper-1.0.jar"}
              ]
            }
            """;

        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(modJar))) {
            zos.putNextEntry(new ZipEntry("fabric.mod.json"));
            zos.write(fabricModJson.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }

        RuntimeModHotSwapper.ModJarDescriptor desc = RuntimeModHotSwapper.inspectModJar(modJar);
        assertEquals("sample_hud", desc.id());
        assertEquals("1.2.3", desc.version());
        assertEquals("Sample HUD", desc.name());
        assertEquals("client", desc.environment());
        assertEquals(List.of("com.example.SampleMain"), desc.mainEntrypoints());
        assertEquals(List.of("com.example.SampleClient"), desc.clientEntrypoints());
        assertEquals(List.of("sample.mixins.json", "sample-client.mixins.json"), desc.mixinConfigs());
        assertEquals(List.of("META-INF/jars/helper-1.0.jar"), desc.nestedJarEntries());
    }

    @Test
    void rejectsNonFabricJarMissingFabricModJson() throws IOException {
        Path plainJar = tempDir.resolve("plain-lib.jar");
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(plainJar))) {
            zos.putNextEntry(new ZipEntry("META-INF/MANIFEST.MF"));
            zos.write("Manifest-Version: 1.0\n".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }

        IOException err = assertThrows(IOException.class, () -> RuntimeModHotSwapper.inspectModJar(plainJar));
        assertTrue(err.getMessage().contains("fabric.mod.json"));
    }

    @Test
    void identifiesProtectedCoreModsAndCollectsJarClassesAndMixins() throws IOException {
        assertTrue(RuntimeModHotSwapper.isProtectedCoreMod("minecraft"));
        assertTrue(RuntimeModHotSwapper.isProtectedCoreMod("fabricloader"));
        assertTrue(RuntimeModHotSwapper.isProtectedCoreMod("fabric-api"));
        assertTrue(RuntimeModHotSwapper.isProtectedCoreMod("fabric-lifecycle-events-v1"));
        assertTrue(RuntimeModHotSwapper.isProtectedCoreMod("loadmoder_companion"));
        assertTrue(!RuntimeModHotSwapper.isProtectedCoreMod("modmenu"));
        assertTrue(!RuntimeModHotSwapper.isProtectedCoreMod("litematica"));

        Path modJar = tempDir.resolve("update-sample.jar");
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(modJar))) {
            zos.putNextEntry(new ZipEntry("com/example/MainMod.class"));
            zos.write(new byte[]{1, 2, 3});
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("com/example/mixin/TitleMixin.class"));
            zos.write(new byte[]{4, 5, 6});
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("META-INF/versions/21/Ignored.class"));
            zos.write(new byte[]{7});
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("sample.mixins.json"));
            zos.write("{\"package\":\"com.example.mixin\",\"client\":[\"TitleMixin\"]}".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }

        var classes = RuntimeModHotSwapper.collectJarClassNames(modJar);
        assertTrue(classes.contains("com.example.MainMod"));
        assertTrue(classes.contains("com.example.mixin.TitleMixin"));
        assertTrue(!classes.contains("META-INF.versions.21.Ignored"));

        var mixinClasses = RuntimeModHotSwapper.extractMixinClassNames(modJar, List.of("sample.mixins.json"));
        assertEquals(java.util.Set.of("com.example.mixin.TitleMixin"), mixinClasses);
    }

    @Test
    void preflightGuardFlagsNewInstanceFieldsOnBootSingletonsButAllowsShadowOnlyMixins() throws IOException {
        Path jar = tempDir.resolve("preflight-test.jar");
        byte[] safeShadowMixin = buildSyntheticMixin(
            "com/example/mixin/SafeMinecraftMixin",
            "Lnet/minecraft/client/Minecraft;",
            true,
            false
        );
        byte[] unsafeFieldMixin = buildSyntheticMixin(
            "com/example/mixin/UnsafeGuiRendererMixin",
            "Lnet/minecraft/client/gui/render/GuiRenderer;",
            false,
            true
        );

        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(jar))) {
            zos.putNextEntry(new ZipEntry("safe.mixins.json"));
            zos.write("{\"package\":\"com.example.mixin\",\"client\":[\"SafeMinecraftMixin\"]}".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("unsafe.mixins.json"));
            zos.write("{\"package\":\"com.example.mixin\",\"client\":[\"UnsafeGuiRendererMixin\"]}".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("com/example/mixin/SafeMinecraftMixin.class"));
            zos.write(safeShadowMixin);
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("com/example/mixin/UnsafeGuiRendererMixin.class"));
            zos.write(unsafeFieldMixin);
            zos.closeEntry();
        }

        assertEquals(
            java.util.Set.of(),
            RuntimeModHotSwapper.detectUnsafeSingletonFieldTargets(jar, List.of("safe.mixins.json"))
        );
        assertEquals(
            java.util.Set.of("net.minecraft.client.gui.render.GuiRenderer"),
            RuntimeModHotSwapper.detectUnsafeSingletonFieldTargets(jar, List.of("unsafe.mixins.json"))
        );
    }

    private static byte[] buildSyntheticMixin(
        String internalName,
        String targetTypeDesc,
        boolean shadowField,
        boolean finalNewRefField
    ) {
        ClassWriter cw = new ClassWriter(0);
        cw.visit(Opcodes.V17, Opcodes.ACC_PUBLIC, internalName, null, "java/lang/Object", null);
        AnnotationVisitor mixinAnn = cw.visitAnnotation("Lorg/spongepowered/asm/mixin/Mixin;", false);
        AnnotationVisitor valArr = mixinAnn.visitArray("value");
        valArr.visit(null, Type.getType(targetTypeDesc));
        valArr.visitEnd();
        mixinAnn.visitEnd();

        if (shadowField) {
            FieldVisitor fv = cw.visitField(Opcodes.ACC_PRIVATE, "options", "Ljava/lang/Object;", null, null);
            fv.visitAnnotation("Lorg/spongepowered/asm/mixin/Shadow;", false).visitEnd();
            fv.visitEnd();
        }
        if (finalNewRefField) {
            FieldVisitor fv = cw.visitField(
                Opcodes.ACC_PRIVATE | Opcodes.ACC_FINAL,
                "renderPhaseActions",
                "Ljava/util/List;",
                null,
                null
            );
            fv.visitAnnotation("Lorg/spongepowered/asm/mixin/Unique;", false).visitEnd();
            fv.visitEnd();
        }
        cw.visitEnd();
        return cw.toByteArray();
    }
}

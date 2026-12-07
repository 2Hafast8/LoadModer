package dev.loadmoder.companion;

import dev.loadmoder.companion.hotswap.HotSwapBytecodeRewriter;
import org.junit.jupiter.api.Test;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.tree.ClassNode;
import org.objectweb.asm.tree.FieldInsnNode;
import org.objectweb.asm.tree.FieldNode;
import org.objectweb.asm.tree.InsnNode;
import org.objectweb.asm.tree.IntInsnNode;
import org.objectweb.asm.tree.MethodInsnNode;
import org.objectweb.asm.tree.MethodNode;
import org.objectweb.asm.tree.VarInsnNode;

import java.io.InputStream;
import java.lang.reflect.Method;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class HotSwapBytecodeRewriterTest {

    public static class SampleTarget {
        private int baseValue = 10;

        private int secretMultiply(int factor) {
            return baseValue * factor;
        }

        public int compute(int input) {
            return baseValue + input;
        }
    }

    @Test
    void outlinesAddedMixinMethodAndFieldIntoNestMateWithoutSchemaOrMethodChange() throws Exception {
        byte[] existingBytes = readClassBytes(SampleTarget.class);
        String owner = SampleTarget.class.getName().replace('.', '/');

        // Simulate Sponge Mixin output: adds @Unique private int extraCount + synthetic @Inject handler method
        ClassNode mixed = new ClassNode();
        new ClassReader(existingBytes).accept(mixed, 0);

        mixed.fields.add(new FieldNode(Opcodes.ACC_PRIVATE, "lm$extraCount", "I", null, null));

        MethodNode handler = new MethodNode(
            Opcodes.ACC_PRIVATE,
            "handler$zzz000$sample$onCompute",
            "(I)I",
            null,
            null
        );
        // Reads private field baseValue, increments @Unique field lm$extraCount, calls private secretMultiply(2)
        handler.instructions.add(new VarInsnNode(Opcodes.ALOAD, 0));
        handler.instructions.add(new VarInsnNode(Opcodes.ALOAD, 0));
        handler.instructions.add(new FieldInsnNode(Opcodes.GETFIELD, owner, "lm$extraCount", "I"));
        handler.instructions.add(new InsnNode(Opcodes.ICONST_1));
        handler.instructions.add(new InsnNode(Opcodes.IADD));
        handler.instructions.add(new FieldInsnNode(Opcodes.PUTFIELD, owner, "lm$extraCount", "I"));

        handler.instructions.add(new VarInsnNode(Opcodes.ALOAD, 0));
        handler.instructions.add(new IntInsnNode(Opcodes.BIPUSH, 2));
        handler.instructions.add(new MethodInsnNode(Opcodes.INVOKESPECIAL, owner, "secretMultiply", "(I)I", false));
        handler.instructions.add(new VarInsnNode(Opcodes.ALOAD, 0));
        handler.instructions.add(new FieldInsnNode(Opcodes.GETFIELD, owner, "lm$extraCount", "I"));
        handler.instructions.add(new InsnNode(Opcodes.IADD));
        handler.instructions.add(new VarInsnNode(Opcodes.ILOAD, 1));
        handler.instructions.add(new InsnNode(Opcodes.IADD));
        handler.instructions.add(new InsnNode(Opcodes.IRETURN));
        mixed.methods.add(handler);

        // Rewrite existing compute(int) body to delegate to the new Mixin handler
        for (MethodNode m : mixed.methods) {
            if ("compute".equals(m.name) && "(I)I".equals(m.desc)) {
                m.instructions.clear();
                m.instructions.add(new VarInsnNode(Opcodes.ALOAD, 0));
                m.instructions.add(new VarInsnNode(Opcodes.ILOAD, 1));
                m.instructions.add(new MethodInsnNode(Opcodes.INVOKESPECIAL, owner, "handler$zzz000$sample$onCompute", "(I)I", false));
                m.instructions.add(new InsnNode(Opcodes.IRETURN));
            }
        }

        ClassWriter cw = new ClassWriter(ClassWriter.COMPUTE_FRAMES);
        mixed.accept(cw);
        byte[] mixedBytes = cw.toByteArray();

        HotSwapBytecodeRewriter.RewriteResult result = HotSwapBytecodeRewriter.rewriteForHotSpot(
            SampleTarget.class,
            existingBytes,
            mixedBytes
        );

        assertTrue(result.success(), "Expected HotSpot rewrite to succeed: " + result.reason());
        assertEquals(1, result.outlinedMethods());
        assertEquals(1, result.offloadedFields());
        assertNotNull(result.bytes());

        // Verify zero fields and zero methods were added to the target class schema
        ClassNode rewrittenNode = new ClassNode();
        new ClassReader(result.bytes()).accept(rewrittenNode, 0);
        ClassNode origNode = new ClassNode();
        new ClassReader(existingBytes).accept(origNode, 0);
        assertEquals(origNode.fields.size(), rewrittenNode.fields.size());
        assertEquals(origNode.methods.size(), rewrittenNode.methods.size());

        // Verify rewritten class loads cleanly without VerifyError in isolated ClassLoader
        ClassLoader isolated = new ClassLoader(SampleTarget.class.getClassLoader()) {
            @Override
            protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
                if (name.equals(SampleTarget.class.getName())) {
                    Class<?> defined = defineClass(name, result.bytes(), 0, result.bytes().length);
                    if (resolve) resolveClass(defined);
                    return defined;
                }
                return super.loadClass(name, resolve);
            }
        };

        Class<?> verifiedCls = isolated.loadClass(SampleTarget.class.getName());
        assertNotNull(verifiedCls.getDeclaredConstructor().newInstance());

        // Extract the slotId written into compute() and invoke it on a real SampleTarget instance
        // to prove NestMate private member access + HotSwapFieldStore state persistence work end-to-end.
        int slotId = -1;
        for (MethodNode m : rewrittenNode.methods) {
            if ("compute".equals(m.name) && "(I)I".equals(m.desc)) {
                for (org.objectweb.asm.tree.AbstractInsnNode insn = m.instructions.getFirst(); insn != null; insn = insn.getNext()) {
                    if (insn instanceof MethodInsnNode min && "invoke".equals(min.name)) {
                        // Walk backwards to find the integer slotId pushed right before ANEWARRAY setup
                        for (org.objectweb.asm.tree.AbstractInsnNode back = m.instructions.getFirst(); back != null; back = back.getNext()) {
                            int op = back.getOpcode();
                            if (op >= Opcodes.ICONST_0 && op <= Opcodes.ICONST_5) {
                                slotId = op - Opcodes.ICONST_0;
                                break;
                            } else if (back instanceof IntInsnNode iin && (op == Opcodes.BIPUSH || op == Opcodes.SIPUSH)) {
                                slotId = iin.operand;
                                break;
                            }
                        }
                    }
                }
            }
        }
        assertTrue(slotId >= 0, "Expected HotSwapDispatcher slotId in rewritten compute() method");

        SampleTarget realInstance = new SampleTarget();
        // First call: baseValue(10)*2 + extraCount(1) + input(5) = 26
        assertEquals(26, dev.loadmoder.companion.hotswap.HotSwapDispatcher.invoke(slotId, new Object[]{realInstance, 5}));
        // Second call: baseValue(10)*2 + extraCount(2) + input(5) = 27
        assertEquals(27, dev.loadmoder.companion.hotswap.HotSwapDispatcher.invoke(slotId, new Object[]{realInstance, 5}));
    }

    @Test
    void detectsNewImplementedInterfaceAsRequiringEnhancedJvm() throws Exception {
        byte[] existingBytes = readClassBytes(SampleTarget.class);
        ClassNode mixed = new ClassNode();
        new ClassReader(existingBytes).accept(mixed, 0);
        mixed.interfaces.add("java/lang/Runnable");

        ClassWriter cw = new ClassWriter(0);
        mixed.accept(cw);

        HotSwapBytecodeRewriter.RewriteResult result = HotSwapBytecodeRewriter.rewriteForHotSpot(
            SampleTarget.class,
            existingBytes,
            cw.toByteArray()
        );

        assertFalse(result.success());
        assertTrue(result.requiresEnhancedJvm());
        assertTrue(result.reason().contains("Runnable"));
    }

    private static byte[] readClassBytes(Class<?> cls) throws Exception {
        String path = cls.getName().replace('.', '/') + ".class";
        try (InputStream is = cls.getClassLoader().getResourceAsStream(path)) {
            assertNotNull(is);
            return is.readAllBytes();
        }
    }
}

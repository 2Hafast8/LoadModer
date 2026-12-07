package dev.loadmoder.companion.hotswap;

import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.Type;
import org.objectweb.asm.tree.AbstractInsnNode;
import org.objectweb.asm.tree.ClassNode;
import org.objectweb.asm.tree.FieldInsnNode;
import org.objectweb.asm.tree.FieldNode;
import org.objectweb.asm.tree.InsnList;
import org.objectweb.asm.tree.InsnNode;
import org.objectweb.asm.tree.IntInsnNode;
import org.objectweb.asm.tree.LdcInsnNode;
import org.objectweb.asm.tree.MethodInsnNode;
import org.objectweb.asm.tree.MethodNode;
import org.objectweb.asm.tree.TypeInsnNode;
import org.objectweb.asm.tree.VarInsnNode;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Clean-room ASM 9 rewriter allowing standard HotSpot JVMs to hot-swap Mixin-transformed classes
 * without adding methods or fields to the loaded target class schema:
 * - Newly added fields are redirected to HotSwapFieldStore (weak-key GC-safe side-table).
 * - Newly added Mixin methods (@Inject, @Redirect, @ModifyArg, @Unique) are outlined into a
 *   hidden ClassOption.NESTMATE trampoline class with full JEP 181 private member access,
 *   invoked from existing target methods via HotSwapDispatcher.
 * - Structural hierarchy changes (new `implements` interfaces or superclass changes) are detected
 *   cleanly and flagged for JetBrains Runtime (DCEVM) or 1-click Relaunch.
 */
public final class HotSwapBytecodeRewriter {
    private static final String FIELD_STORE_INTERNAL =
        HotSwapFieldStore.class.getName().replace('.', '/');
    private static final String DISPATCHER_INTERNAL =
        HotSwapDispatcher.class.getName().replace('.', '/');
    private static final AtomicInteger TRAMPOLINE_SEQ = new AtomicInteger(0);

    public record RewriteResult(
        boolean success,
        boolean requiresEnhancedJvm,
        byte[] bytes,
        int outlinedMethods,
        int offloadedFields,
        String reason
    ) {
        public static RewriteResult ready(byte[] bytes, int outlinedMethods, int offloadedFields) {
            return new RewriteResult(true, false, bytes, outlinedMethods, offloadedFields, null);
        }

        public static RewriteResult enhancedRequired(String reason) {
            return new RewriteResult(false, true, null, 0, 0, reason);
        }
    }

    private record OutlinedMethodSpec(
        MethodNode original,
        int index,
        String trampolineMethodName,
        String trampolineDesc,
        boolean isStatic
    ) {}

    private HotSwapBytecodeRewriter() {}

    public static RewriteResult rewriteForHotSpot(
        Class<?> targetClass,
        byte[] existingBytes,
        byte[] mixedBytes
    ) {
        if (targetClass == null || existingBytes == null || mixedBytes == null) {
            return RewriteResult.enhancedRequired("Bytecode kelas tidak tersedia");
        }

        ClassNode existingNode = readClassNode(existingBytes);
        ClassNode mixedNode = readClassNode(mixedBytes);

        if (!Objects.equals(existingNode.superName, mixedNode.superName)) {
            return RewriteResult.enhancedRequired("Mengubah superclass " + simpleName(mixedNode.name));
        }

        Set<String> existingInterfaces = new HashSet<>(
            existingNode.interfaces != null ? existingNode.interfaces : List.of()
        );
        List<String> addedInterfaces = new ArrayList<>();
        if (mixedNode.interfaces != null) {
            for (String iface : mixedNode.interfaces) {
                if (!existingInterfaces.contains(iface)) {
                    addedInterfaces.add(simpleName(iface));
                }
            }
        }
        if (!addedInterfaces.isEmpty()) {
            String summary = addedInterfaces.size() <= 2
                ? String.join(", ", addedInterfaces)
                : addedInterfaces.get(0) + ", " + addedInterfaces.get(1) + " (+" + (addedInterfaces.size() - 2) + ")";
            return RewriteResult.enhancedRequired("Menambah interface (" + summary + ") — aktifkan True Hot-Swap JBR atau Relaunch");
        }

        // Identify newly added fields
        Set<String> existingFieldKeys = new HashSet<>();
        for (FieldNode f : existingNode.fields) {
            existingFieldKeys.add(fieldKey(f.name, f.desc));
        }
        Map<String, FieldNode> addedFields = new LinkedHashMap<>();
        List<FieldNode> keptFields = new ArrayList<>();
        for (FieldNode f : mixedNode.fields) {
            String k = fieldKey(f.name, f.desc);
            if (existingFieldKeys.contains(k)) {
                keptFields.add(f);
            } else {
                addedFields.put(k, f);
            }
        }
        if (keptFields.size() != existingNode.fields.size()) {
            return RewriteResult.enhancedRequired("Menghapus field eksisting pada " + simpleName(mixedNode.name));
        }
        mixedNode.fields = keptFields;

        // Identify newly added methods
        Set<String> existingMethodKeys = new HashSet<>();
        for (MethodNode m : existingNode.methods) {
            existingMethodKeys.add(methodKey(m.name, m.desc));
        }

        List<OutlinedMethodSpec> outlinedSpecs = new ArrayList<>();
        Map<String, OutlinedMethodSpec> outlinedByKey = new HashMap<>();
        List<MethodNode> keptMethods = new ArrayList<>();

        for (MethodNode m : mixedNode.methods) {
            String k = methodKey(m.name, m.desc);
            if (existingMethodKeys.contains(k)) {
                keptMethods.add(m);
            } else {
                if ("<init>".equals(m.name) || "<clinit>".equals(m.name)) {
                    return RewriteResult.enhancedRequired(
                        "Menambah konstruktor/static init baru pada " + simpleName(mixedNode.name)
                    );
                }
                if ((m.access & Opcodes.ACC_ABSTRACT) != 0 || (m.access & Opcodes.ACC_NATIVE) != 0) {
                    return RewriteResult.enhancedRequired("Menambah method abstract/native pada " + simpleName(mixedNode.name));
                }
                if ((m.access & Opcodes.ACC_SYNCHRONIZED) != 0 && (m.access & Opcodes.ACC_STATIC) == 0) {
                    return RewriteResult.enhancedRequired("Method synchronized baru pada " + simpleName(mixedNode.name));
                }
                if (usesSuperInvokeSpecial(m, mixedNode.name)) {
                    return RewriteResult.enhancedRequired("Akses super.* di dalam Mixin baru pada " + simpleName(mixedNode.name));
                }
                boolean isStatic = (m.access & Opcodes.ACC_STATIC) != 0;
                int idx = outlinedSpecs.size();
                String trampName = "_lm_m_" + idx;
                String trampDesc = isStatic ? m.desc : prependReceiverToDesc(mixedNode.name, m.desc);
                OutlinedMethodSpec spec = new OutlinedMethodSpec(m, idx, trampName, trampDesc, isStatic);
                outlinedSpecs.add(spec);
                outlinedByKey.put(k, spec);
            }
        }

        if (keptMethods.size() != existingNode.methods.size()) {
            return RewriteResult.enhancedRequired("Menghapus method eksisting pada " + simpleName(mixedNode.name));
        }
        mixedNode.methods = keptMethods;

        if (addedFields.isEmpty() && outlinedSpecs.isEmpty()) {
            return RewriteResult.ready(mixedBytes, 0, 0);
        }

        // Define hidden NestMate trampoline class for all outlined Mixin methods
        Map<String, Integer> methodSlotIds = new HashMap<>();
        if (!outlinedSpecs.isEmpty()) {
            try {
                int[] slots = defineNestMateTrampoline(
                    targetClass,
                    mixedNode.name,
                    Math.max(Opcodes.V17, mixedNode.version),
                    outlinedSpecs,
                    outlinedByKey,
                    addedFields
                );
                for (int i = 0; i < outlinedSpecs.size(); i++) {
                    OutlinedMethodSpec spec = outlinedSpecs.get(i);
                    methodSlotIds.put(methodKey(spec.original().name, spec.original().desc), slots[i]);
                }
            } catch (Throwable ex) {
                return RewriteResult.enhancedRequired(
                    "NestMate trampoline gagal untuk " + simpleName(mixedNode.name) + ": " + ex.getMessage()
                );
            }
        }

        // Rewrite field accesses & calls to outlined methods inside existing target methods
        for (MethodNode existingMethod : mixedNode.methods) {
            if (!addedFields.isEmpty()) {
                rewriteAddedFieldAccesses(existingMethod, mixedNode.name, addedFields);
            }
            if (!methodSlotIds.isEmpty()) {
                rewriteOutlinedMethodCalls(existingMethod, mixedNode.name, outlinedByKey, methodSlotIds);
            }
        }

        byte[] finalBytes = writeClassNode(mixedNode, targetClass.getClassLoader());
        return RewriteResult.ready(finalBytes, outlinedSpecs.size(), addedFields.size());
    }

    private static int[] defineNestMateTrampoline(
        Class<?> targetClass,
        String targetInternalName,
        int classVersion,
        List<OutlinedMethodSpec> outlinedSpecs,
        Map<String, OutlinedMethodSpec> outlinedByKey,
        Map<String, FieldNode> addedFields
    ) throws Throwable {
        int slash = targetInternalName.lastIndexOf('/');
        String pkgPrefix = slash >= 0 ? targetInternalName.substring(0, slash + 1) : "";
        String trampolineInternal = pkgPrefix + "LoadModerHotSwapTrampoline_" + TRAMPOLINE_SEQ.incrementAndGet();

        ClassNode trampoline = new ClassNode();
        trampoline.version = classVersion;
        trampoline.access = Opcodes.ACC_PUBLIC | Opcodes.ACC_FINAL | Opcodes.ACC_SUPER;
        trampoline.name = trampolineInternal;
        trampoline.superName = "java/lang/Object";

        for (OutlinedMethodSpec spec : outlinedSpecs) {
            MethodNode src = spec.original();
            MethodNode dst = new MethodNode(
                Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC,
                spec.trampolineMethodName(),
                spec.trampolineDesc(),
                null,
                src.exceptions != null ? src.exceptions.toArray(new String[0]) : null
            );
            dst.instructions = src.instructions;
            dst.tryCatchBlocks = src.tryCatchBlocks;

            // Rewrite private calls & intra-outlined calls inside the NestMate trampoline
            for (AbstractInsnNode insn = dst.instructions.getFirst(); insn != null; ) {
                AbstractInsnNode next = insn.getNext();
                if (insn instanceof MethodInsnNode min && targetInternalName.equals(min.owner)) {
                    OutlinedMethodSpec peer = outlinedByKey.get(methodKey(min.name, min.desc));
                    if (peer != null) {
                        min.setOpcode(Opcodes.INVOKESTATIC);
                        min.owner = trampolineInternal;
                        min.name = peer.trampolineMethodName();
                        min.desc = peer.trampolineDesc();
                        min.itf = false;
                    } else if (min.getOpcode() == Opcodes.INVOKESPECIAL && !"<init>".equals(min.name)) {
                        // JEP 181: NestMates invoke private instance methods of host via INVOKEVIRTUAL
                        min.setOpcode(Opcodes.INVOKEVIRTUAL);
                    }
                }
                insn = next;
            }

            if (!addedFields.isEmpty()) {
                rewriteAddedFieldAccesses(dst, targetInternalName, addedFields);
            }

            trampoline.methods.add(dst);
        }

        byte[] trampolineBytes = writeClassNode(trampoline, targetClass.getClassLoader());
        MethodHandles.Lookup privateLookup = MethodHandles.privateLookupIn(targetClass, MethodHandles.lookup());
        MethodHandles.Lookup hiddenLookup = privateLookup.defineHiddenClass(
            trampolineBytes,
            true,
            MethodHandles.Lookup.ClassOption.NESTMATE
        );
        Class<?> hiddenClass = hiddenLookup.lookupClass();
        ClassLoader cl = targetClass.getClassLoader();

        int[] slots = new int[outlinedSpecs.size()];
        for (int i = 0; i < outlinedSpecs.size(); i++) {
            OutlinedMethodSpec spec = outlinedSpecs.get(i);
            MethodType mt = MethodType.fromMethodDescriptorString(spec.trampolineDesc(), cl);
            MethodHandle mh = hiddenLookup.findStatic(hiddenClass, spec.trampolineMethodName(), mt);
            slots[i] = HotSwapDispatcher.register(mh);
        }
        return slots;
    }

    private static void rewriteAddedFieldAccesses(
        MethodNode method,
        String targetInternalName,
        Map<String, FieldNode> addedFields
    ) {
        InsnList insns = method.instructions;
        for (AbstractInsnNode insn = insns.getFirst(); insn != null; ) {
            AbstractInsnNode next = insn.getNext();
            if (insn instanceof FieldInsnNode fin && targetInternalName.equals(fin.owner)) {
                String k = fieldKey(fin.name, fin.desc);
                if (addedFields.containsKey(k)) {
                    String storeKey = targetInternalName + "#" + fin.name + ":" + fin.desc;
                    Type fieldType = Type.getType(fin.desc);
                    InsnList replacement = buildFieldStoreReplacement(fin.getOpcode(), storeKey, fieldType, method);
                    insns.insertBefore(fin, replacement);
                    insns.remove(fin);
                }
            }
            insn = next;
        }
    }

    private static InsnList buildFieldStoreReplacement(
        int opcode,
        String storeKey,
        Type fieldType,
        MethodNode enclosingMethod
    ) {
        InsnList list = new InsnList();
        boolean isStatic = opcode == Opcodes.GETSTATIC || opcode == Opcodes.PUTSTATIC;
        boolean isGet = opcode == Opcodes.GETFIELD || opcode == Opcodes.GETSTATIC;

        if (isGet) {
            list.add(new LdcInsnNode(storeKey));
            String helperName = (isStatic ? "getStatic" : "get") + helperSuffix(fieldType);
            String helperDesc = isStatic
                ? "(Ljava/lang/String;)" + helperDescType(fieldType)
                : "(Ljava/lang/Object;Ljava/lang/String;)" + helperDescType(fieldType);
            list.add(new MethodInsnNode(Opcodes.INVOKESTATIC, FIELD_STORE_INTERNAL, helperName, helperDesc, false));
            if (fieldType.getSort() == Type.OBJECT || fieldType.getSort() == Type.ARRAY) {
                if (!"java/lang/Object".equals(fieldType.getInternalName())) {
                    list.add(new TypeInsnNode(Opcodes.CHECKCAST, fieldType.getInternalName()));
                }
            }
            return list;
        }

        // PUTFIELD: stack has [owner, value] -> need [owner, storeKey, value]
        // PUTSTATIC: stack has [value] -> need [storeKey, value]
        int valLocal = allocateTempLocal(enclosingMethod, fieldType.getSize());
        list.add(new VarInsnNode(fieldType.getOpcode(Opcodes.ISTORE), valLocal));
        list.add(new LdcInsnNode(storeKey));
        list.add(new VarInsnNode(fieldType.getOpcode(Opcodes.ILOAD), valLocal));

        String helperName = (isStatic ? "setStatic" : "set") + helperSuffix(fieldType);
        String helperDesc = isStatic
            ? "(Ljava/lang/String;" + helperDescType(fieldType) + ")V"
            : "(Ljava/lang/Object;Ljava/lang/String;" + helperDescType(fieldType) + ")V";
        list.add(new MethodInsnNode(Opcodes.INVOKESTATIC, FIELD_STORE_INTERNAL, helperName, helperDesc, false));
        return list;
    }

    private static void rewriteOutlinedMethodCalls(
        MethodNode method,
        String targetInternalName,
        Map<String, OutlinedMethodSpec> outlinedByKey,
        Map<String, Integer> methodSlotIds
    ) {
        InsnList insns = method.instructions;
        for (AbstractInsnNode insn = insns.getFirst(); insn != null; ) {
            AbstractInsnNode next = insn.getNext();
            if (insn instanceof MethodInsnNode min && targetInternalName.equals(min.owner)) {
                String k = methodKey(min.name, min.desc);
                Integer slotId = methodSlotIds.get(k);
                OutlinedMethodSpec spec = outlinedByKey.get(k);
                if (slotId != null && spec != null) {
                    InsnList replacement = buildDispatchCall(method, min, spec, slotId);
                    insns.insertBefore(min, replacement);
                    insns.remove(min);
                }
            }
            insn = next;
        }
    }

    private static InsnList buildDispatchCall(
        MethodNode enclosingMethod,
        MethodInsnNode call,
        OutlinedMethodSpec spec,
        int slotId
    ) {
        Type[] argTypes = Type.getArgumentTypes(call.desc);
        Type returnType = Type.getReturnType(call.desc);
        boolean hasReceiver = !spec.isStatic();
        int totalArgs = argTypes.length + (hasReceiver ? 1 : 0);

        int[] tempLocals = new int[totalArgs];
        Type[] fullArgTypes = new Type[totalArgs];
        if (hasReceiver) {
            fullArgTypes[0] = Type.getObjectType(call.owner);
            System.arraycopy(argTypes, 0, fullArgTypes, 1, argTypes.length);
        } else {
            System.arraycopy(argTypes, 0, fullArgTypes, 0, argTypes.length);
        }

        InsnList list = new InsnList();
        // Pop stack arguments in reverse order into fresh local slots
        for (int i = totalArgs - 1; i >= 0; i--) {
            tempLocals[i] = allocateTempLocal(enclosingMethod, fullArgTypes[i].getSize());
            list.add(new VarInsnNode(fullArgTypes[i].getOpcode(Opcodes.ISTORE), tempLocals[i]));
        }

        // Push slotId and Object[] arguments array
        pushInt(list, slotId);
        pushInt(list, totalArgs);
        list.add(new TypeInsnNode(Opcodes.ANEWARRAY, "java/lang/Object"));
        for (int i = 0; i < totalArgs; i++) {
            list.add(new InsnNode(Opcodes.DUP));
            pushInt(list, i);
            list.add(new VarInsnNode(fullArgTypes[i].getOpcode(Opcodes.ILOAD), tempLocals[i]));
            emitBoxIfPrimitive(list, fullArgTypes[i]);
            list.add(new InsnNode(Opcodes.AASTORE));
        }

        list.add(new MethodInsnNode(
            Opcodes.INVOKESTATIC,
            DISPATCHER_INTERNAL,
            "invoke",
            "(I[Ljava/lang/Object;)Ljava/lang/Object;",
            false
        ));

        emitReturnCastOrUnbox(list, returnType);
        return list;
    }

    private static int allocateTempLocal(MethodNode method, int size) {
        int current = Math.max(method.maxLocals, computeInitialMaxLocals(method));
        method.maxLocals = current + size;
        return current;
    }

    private static int computeInitialMaxLocals(MethodNode method) {
        int max = (method.access & Opcodes.ACC_STATIC) != 0 ? 0 : 1;
        for (Type t : Type.getArgumentTypes(method.desc)) {
            max += t.getSize();
        }
        for (AbstractInsnNode insn = method.instructions.getFirst(); insn != null; insn = insn.getNext()) {
            if (insn instanceof VarInsnNode vin) {
                int slotSize = (vin.getOpcode() == Opcodes.LLOAD
                    || vin.getOpcode() == Opcodes.LSTORE
                    || vin.getOpcode() == Opcodes.DLOAD
                    || vin.getOpcode() == Opcodes.DSTORE) ? 2 : 1;
                max = Math.max(max, vin.var + slotSize);
            }
        }
        return max;
    }

    private static void pushInt(InsnList list, int value) {
        if (value >= -1 && value <= 5) {
            list.add(new InsnNode(Opcodes.ICONST_0 + value));
        } else if (value >= Byte.MIN_VALUE && value <= Byte.MAX_VALUE) {
            list.add(new IntInsnNode(Opcodes.BIPUSH, value));
        } else if (value >= Short.MIN_VALUE && value <= Short.MAX_VALUE) {
            list.add(new IntInsnNode(Opcodes.SIPUSH, value));
        } else {
            list.add(new LdcInsnNode(value));
        }
    }

    private static void emitBoxIfPrimitive(InsnList list, Type type) {
        switch (type.getSort()) {
            case Type.BOOLEAN -> list.add(new MethodInsnNode(Opcodes.INVOKESTATIC, "java/lang/Boolean", "valueOf", "(Z)Ljava/lang/Boolean;", false));
            case Type.BYTE -> list.add(new MethodInsnNode(Opcodes.INVOKESTATIC, "java/lang/Byte", "valueOf", "(B)Ljava/lang/Byte;", false));
            case Type.CHAR -> list.add(new MethodInsnNode(Opcodes.INVOKESTATIC, "java/lang/Character", "valueOf", "(C)Ljava/lang/Character;", false));
            case Type.SHORT -> list.add(new MethodInsnNode(Opcodes.INVOKESTATIC, "java/lang/Short", "valueOf", "(S)Ljava/lang/Short;", false));
            case Type.INT -> list.add(new MethodInsnNode(Opcodes.INVOKESTATIC, "java/lang/Integer", "valueOf", "(I)Ljava/lang/Integer;", false));
            case Type.LONG -> list.add(new MethodInsnNode(Opcodes.INVOKESTATIC, "java/lang/Long", "valueOf", "(J)Ljava/lang/Long;", false));
            case Type.FLOAT -> list.add(new MethodInsnNode(Opcodes.INVOKESTATIC, "java/lang/Float", "valueOf", "(F)Ljava/lang/Float;", false));
            case Type.DOUBLE -> list.add(new MethodInsnNode(Opcodes.INVOKESTATIC, "java/lang/Double", "valueOf", "(D)Ljava/lang/Double;", false));
            default -> {
            }
        }
    }

    private static void emitReturnCastOrUnbox(InsnList list, Type returnType) {
        switch (returnType.getSort()) {
            case Type.VOID -> list.add(new InsnNode(Opcodes.POP));
            case Type.BOOLEAN -> {
                list.add(new TypeInsnNode(Opcodes.CHECKCAST, "java/lang/Boolean"));
                list.add(new MethodInsnNode(Opcodes.INVOKEVIRTUAL, "java/lang/Boolean", "booleanValue", "()Z", false));
            }
            case Type.BYTE -> {
                list.add(new TypeInsnNode(Opcodes.CHECKCAST, "java/lang/Number"));
                list.add(new MethodInsnNode(Opcodes.INVOKEVIRTUAL, "java/lang/Number", "byteValue", "()B", false));
            }
            case Type.CHAR -> {
                list.add(new TypeInsnNode(Opcodes.CHECKCAST, "java/lang/Character"));
                list.add(new MethodInsnNode(Opcodes.INVOKEVIRTUAL, "java/lang/Character", "charValue", "()C", false));
            }
            case Type.SHORT -> {
                list.add(new TypeInsnNode(Opcodes.CHECKCAST, "java/lang/Number"));
                list.add(new MethodInsnNode(Opcodes.INVOKEVIRTUAL, "java/lang/Number", "shortValue", "()S", false));
            }
            case Type.INT -> {
                list.add(new TypeInsnNode(Opcodes.CHECKCAST, "java/lang/Number"));
                list.add(new MethodInsnNode(Opcodes.INVOKEVIRTUAL, "java/lang/Number", "intValue", "()I", false));
            }
            case Type.LONG -> {
                list.add(new TypeInsnNode(Opcodes.CHECKCAST, "java/lang/Number"));
                list.add(new MethodInsnNode(Opcodes.INVOKEVIRTUAL, "java/lang/Number", "longValue", "()J", false));
            }
            case Type.FLOAT -> {
                list.add(new TypeInsnNode(Opcodes.CHECKCAST, "java/lang/Number"));
                list.add(new MethodInsnNode(Opcodes.INVOKEVIRTUAL, "java/lang/Number", "floatValue", "()F", false));
            }
            case Type.DOUBLE -> {
                list.add(new TypeInsnNode(Opcodes.CHECKCAST, "java/lang/Number"));
                list.add(new MethodInsnNode(Opcodes.INVOKEVIRTUAL, "java/lang/Number", "doubleValue", "()D", false));
            }
            case Type.OBJECT, Type.ARRAY -> {
                if (!"java/lang/Object".equals(returnType.getInternalName())) {
                    list.add(new TypeInsnNode(Opcodes.CHECKCAST, returnType.getInternalName()));
                }
            }
            default -> {
            }
        }
    }

    private static boolean usesSuperInvokeSpecial(MethodNode method, String targetInternalName) {
        for (AbstractInsnNode insn = method.instructions.getFirst(); insn != null; insn = insn.getNext()) {
            if (insn instanceof MethodInsnNode min
                && min.getOpcode() == Opcodes.INVOKESPECIAL
                && !"<init>".equals(min.name)
                && !targetInternalName.equals(min.owner)) {
                return true;
            }
        }
        return false;
    }

    private static String prependReceiverToDesc(String ownerInternal, String desc) {
        return "(L" + ownerInternal + ";" + desc.substring(1);
    }

    private static String helperSuffix(Type type) {
        return switch (type.getSort()) {
            case Type.BOOLEAN -> "Boolean";
            case Type.BYTE -> "Byte";
            case Type.CHAR -> "Char";
            case Type.SHORT -> "Short";
            case Type.INT -> "Int";
            case Type.LONG -> "Long";
            case Type.FLOAT -> "Float";
            case Type.DOUBLE -> "Double";
            default -> "Object";
        };
    }

    private static String helperDescType(Type type) {
        return switch (type.getSort()) {
            case Type.BOOLEAN -> "Z";
            case Type.BYTE -> "B";
            case Type.CHAR -> "C";
            case Type.SHORT -> "S";
            case Type.INT -> "I";
            case Type.LONG -> "J";
            case Type.FLOAT -> "F";
            case Type.DOUBLE -> "D";
            default -> "Ljava/lang/Object;";
        };
    }

    private static ClassNode readClassNode(byte[] bytes) {
        ClassNode node = new ClassNode();
        new ClassReader(bytes).accept(node, 0);
        return node;
    }

    private static byte[] writeClassNode(ClassNode node, ClassLoader loader) {
        ClassWriter cw = new ClassWriter(ClassWriter.COMPUTE_FRAMES) {
            @Override
            protected ClassLoader getClassLoader() {
                return loader != null ? loader : HotSwapBytecodeRewriter.class.getClassLoader();
            }
        };
        node.accept(cw);
        return cw.toByteArray();
    }

    private static String fieldKey(String name, String desc) {
        return name + ":" + desc;
    }

    private static String methodKey(String name, String desc) {
        return name + desc;
    }

    private static String simpleName(String internalName) {
        if (internalName == null) return "";
        int idx = internalName.lastIndexOf('/');
        return idx >= 0 ? internalName.substring(idx + 1) : internalName;
    }
}

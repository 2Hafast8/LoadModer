package dev.loadmoder.companion.hotswap;

import java.lang.invoke.MethodHandle;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Lock-free MethodHandle registry bridging method-body-only retransformed target classes
 * to dynamically defined hidden NestMate trampoline classes.
 */
public final class HotSwapDispatcher {
    private static final CopyOnWriteArrayList<MethodHandle> HANDLES = new CopyOnWriteArrayList<>();

    private HotSwapDispatcher() {}

    public static synchronized int register(MethodHandle handle) {
        if (handle == null) {
            throw new IllegalArgumentException("MethodHandle must not be null");
        }
        int id = HANDLES.size();
        HANDLES.add(handle);
        return id;
    }

    public static Object invoke(int slotId, Object[] args) {
        MethodHandle mh = HANDLES.get(slotId);
        try {
            return mh.invokeWithArguments(args != null ? args : new Object[0]);
        } catch (Throwable ex) {
            return sneakyThrow(ex);
        }
    }

    @SuppressWarnings("unchecked")
    private static <E extends Throwable> RuntimeException sneakyThrow(Throwable ex) throws E {
        throw (E) ex;
    }
}

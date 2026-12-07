package dev.loadmoder.companion.hotswap;

import java.lang.ref.ReferenceQueue;
import java.lang.ref.WeakReference;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Thread-safe, GC-friendly identity side-table backing newly added Mixin fields
 * when hot-swapping on standard HotSpot JVMs (zero class schema change on target classes).
 */
public final class HotSwapFieldStore {
    private static final ReferenceQueue<Object> REF_QUEUE = new ReferenceQueue<>();
    private static final ConcurrentHashMap<WeakIdentityKey, ConcurrentHashMap<String, Object>> INSTANCE_FIELDS =
        new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, Object> STATIC_FIELDS = new ConcurrentHashMap<>();

    private HotSwapFieldStore() {}

    private static final class WeakIdentityKey extends WeakReference<Object> {
        private final int identityHash;

        WeakIdentityKey(Object referent, ReferenceQueue<Object> queue) {
            super(referent, queue);
            this.identityHash = System.identityHashCode(referent);
        }

        @Override
        public int hashCode() {
            return identityHash;
        }

        @Override
        public boolean equals(Object obj) {
            if (this == obj) return true;
            if (!(obj instanceof WeakIdentityKey other)) return false;
            Object mine = get();
            return mine != null && mine == other.get();
        }
    }

    private static void expungeStale() {
        WeakIdentityKey stale;
        while ((stale = (WeakIdentityKey) REF_QUEUE.poll()) != null) {
            INSTANCE_FIELDS.remove(stale);
        }
    }

    private static ConcurrentHashMap<String, Object> mapFor(Object owner, boolean create) {
        if (owner == null) {
            throw new NullPointerException("Cannot access hot-swapped instance field on null receiver");
        }
        expungeStale();
        WeakIdentityKey lookup = new WeakIdentityKey(owner, null);
        ConcurrentHashMap<String, Object> existing = INSTANCE_FIELDS.get(lookup);
        if (existing != null || !create) {
            return existing;
        }
        WeakIdentityKey stored = new WeakIdentityKey(owner, REF_QUEUE);
        return INSTANCE_FIELDS.computeIfAbsent(stored, k -> new ConcurrentHashMap<>());
    }

    public static Object getObject(Object owner, String key) {
        ConcurrentHashMap<String, Object> map = mapFor(owner, false);
        return map != null ? map.get(key) : null;
    }

    public static void setObject(Object owner, String key, Object value) {
        ConcurrentHashMap<String, Object> map = mapFor(owner, true);
        if (value == null) {
            map.remove(key);
        } else {
            map.put(key, value);
        }
    }

    public static boolean getBoolean(Object owner, String key) {
        Object v = getObject(owner, key);
        return v instanceof Boolean b && b;
    }

    public static void setBoolean(Object owner, String key, boolean value) {
        setObject(owner, key, Boolean.valueOf(value));
    }

    public static byte getByte(Object owner, String key) {
        Object v = getObject(owner, key);
        return v instanceof Number n ? n.byteValue() : (byte) 0;
    }

    public static void setByte(Object owner, String key, byte value) {
        setObject(owner, key, Byte.valueOf(value));
    }

    public static short getShort(Object owner, String key) {
        Object v = getObject(owner, key);
        return v instanceof Number n ? n.shortValue() : (short) 0;
    }

    public static void setShort(Object owner, String key, short value) {
        setObject(owner, key, Short.valueOf(value));
    }

    public static char getChar(Object owner, String key) {
        Object v = getObject(owner, key);
        return v instanceof Character c ? c : '\0';
    }

    public static void setChar(Object owner, String key, char value) {
        setObject(owner, key, Character.valueOf(value));
    }

    public static int getInt(Object owner, String key) {
        Object v = getObject(owner, key);
        return v instanceof Number n ? n.intValue() : 0;
    }

    public static void setInt(Object owner, String key, int value) {
        setObject(owner, key, Integer.valueOf(value));
    }

    public static long getLong(Object owner, String key) {
        Object v = getObject(owner, key);
        return v instanceof Number n ? n.longValue() : 0L;
    }

    public static void setLong(Object owner, String key, long value) {
        setObject(owner, key, Long.valueOf(value));
    }

    public static float getFloat(Object owner, String key) {
        Object v = getObject(owner, key);
        return v instanceof Number n ? n.floatValue() : 0.0f;
    }

    public static void setFloat(Object owner, String key, float value) {
        setObject(owner, key, Float.valueOf(value));
    }

    public static double getDouble(Object owner, String key) {
        Object v = getObject(owner, key);
        return v instanceof Number n ? n.doubleValue() : 0.0d;
    }

    public static void setDouble(Object owner, String key, double value) {
        setObject(owner, key, Double.valueOf(value));
    }

    public static Object getStaticObject(String key) {
        return STATIC_FIELDS.get(key);
    }

    public static void setStaticObject(String key, Object value) {
        if (value == null) {
            STATIC_FIELDS.remove(key);
        } else {
            STATIC_FIELDS.put(key, value);
        }
    }

    public static boolean getStaticBoolean(String key) {
        Object v = STATIC_FIELDS.get(key);
        return v instanceof Boolean b && b;
    }

    public static void setStaticBoolean(String key, boolean value) {
        STATIC_FIELDS.put(key, Boolean.valueOf(value));
    }

    public static byte getStaticByte(String key) {
        Object v = STATIC_FIELDS.get(key);
        return v instanceof Number n ? n.byteValue() : (byte) 0;
    }

    public static void setStaticByte(String key, byte value) {
        STATIC_FIELDS.put(key, Byte.valueOf(value));
    }

    public static short getStaticShort(String key) {
        Object v = STATIC_FIELDS.get(key);
        return v instanceof Number n ? n.shortValue() : (short) 0;
    }

    public static void setStaticShort(String key, short value) {
        STATIC_FIELDS.put(key, Short.valueOf(value));
    }

    public static char getStaticChar(String key) {
        Object v = STATIC_FIELDS.get(key);
        return v instanceof Character c ? c : '\0';
    }

    public static void setStaticChar(String key, char value) {
        STATIC_FIELDS.put(key, Character.valueOf(value));
    }

    public static int getStaticInt(String key) {
        Object v = STATIC_FIELDS.get(key);
        return v instanceof Number n ? n.intValue() : 0;
    }

    public static void setStaticInt(String key, int value) {
        STATIC_FIELDS.put(key, Integer.valueOf(value));
    }

    public static long getStaticLong(String key) {
        Object v = STATIC_FIELDS.get(key);
        return v instanceof Number n ? n.longValue() : 0L;
    }

    public static void setStaticLong(String key, long value) {
        STATIC_FIELDS.put(key, Long.valueOf(value));
    }

    public static float getStaticFloat(String key) {
        Object v = STATIC_FIELDS.get(key);
        return v instanceof Number n ? n.floatValue() : 0.0f;
    }

    public static void setStaticFloat(String key, float value) {
        STATIC_FIELDS.put(key, Float.valueOf(value));
    }

    public static double getStaticDouble(String key) {
        Object v = STATIC_FIELDS.get(key);
        return v instanceof Number n ? n.doubleValue() : 0.0d;
    }

    public static void setStaticDouble(String key, double value) {
        STATIC_FIELDS.put(key, Double.valueOf(value));
    }
}

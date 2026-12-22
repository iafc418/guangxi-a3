package cn.gxa3.poker;

/**
 * Pure-Java orientation logic for the gravity/accelerometer sensor.
 *
 * <p>Sensor axes follow Android: +x points to the right edge of the screen and
 * +y to the top edge. When the phone is held upright the accelerometer/gravity
 * sample is roughly (0, +g), rotated 90 degrees counter-clockwise it becomes
 * (+g, 0), and rotated clockwise it becomes (-g, 0). A small hysteresis band
 * plus a hold time keeps the screen from flapping at the 45 degree boundary or
 * while the user briefly tilts the phone.</p>
 *
 * <p>This class deliberately has no Android dependencies so it can be tested
 * on the JVM with JUnit.</p>
 */
public final class OrientationDecider {
    public static final int PORTRAIT = 0;
    public static final int LANDSCAPE = 1;
    public static final int REVERSE_LANDSCAPE = 2;
    public static final long DEFAULT_HOLD_MS = 280L;

    /** Enter landscape only past this angle (and leave below EXIT_DEGREES). */
    private static final float ENTER_DEGREES = 55f;
    private static final float EXIT_DEGREES = 35f;
    /** Beyond this the phone is close to upside-down portrait, not landscape. */
    private static final float UPSIDE_DOWN_DEGREES = 145f;

    private final long holdMs;
    private int current = PORTRAIT;
    private int pending = PORTRAIT;
    private long pendingSince = -1L;

    public OrientationDecider() {
        this(DEFAULT_HOLD_MS);
    }

    public OrientationDecider(long holdMs) {
        this.holdMs = Math.max(0L, holdMs);
    }

    /** Roll angle in degrees in (-180, 180]; 0 is upright portrait. */
    public static float rollDegrees(float x, float y) {
        if (x == 0f && y == 0f) return 0f;
        return (float) Math.toDegrees(Math.atan2(x, y));
    }

    /**
     * Classify one sample. Samples inside the hysteresis band (or upside-down)
     * keep the current orientation.
     */
    public static int classify(float x, float y, int current) {
        float roll = rollDegrees(x, y);
        float abs = Math.abs(roll);
        if (abs >= ENTER_DEGREES && abs <= UPSIDE_DOWN_DEGREES) {
            return roll > 0f ? LANDSCAPE : REVERSE_LANDSCAPE;
        }
        if (abs <= EXIT_DEGREES || abs >= UPSIDE_DOWN_DEGREES) return PORTRAIT;
        return current;
    }

    /**
     * Feed a gravity sample taken at {@code nowMs} (a monotonic clock such as
     * SystemClock.elapsedRealtime() or System.nanoTime()/1e6). The orientation
     * changes only after the same candidate has been seen for {@link #holdMs}.
     */
    public synchronized int update(float x, float y, long nowMs) {
        int candidate = classify(x, y, current);
        if (candidate == current) {
            pending = current;
            pendingSince = -1L;
            return current;
        }
        if (holdMs == 0L) {
            current = candidate;
            pending = current;
            pendingSince = -1L;
            return current;
        }
        if (candidate != pending || pendingSince < 0L) {
            pending = candidate;
            pendingSince = nowMs;
            return current;
        }
        if (nowMs - pendingSince >= holdMs) {
            current = candidate;
            pending = current;
            pendingSince = -1L;
        }
        return current;
    }

    public synchronized int getCurrent() {
        return current;
    }

    public synchronized void reset() {
        current = PORTRAIT;
        pending = PORTRAIT;
        pendingSince = -1L;
    }

    public static String name(int orientation) {
        if (orientation == LANDSCAPE) return "landscape";
        if (orientation == REVERSE_LANDSCAPE) return "reverseLandscape";
        return "portrait";
    }
}

package cn.gxa3.poker;

import android.content.Context;
import android.content.pm.ActivityInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.SystemClock;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Starts/stops gravity-based automatic landscape switching for the current
 * Activity. The app still starts in portrait (manifest + no forced sensor
 * mode); only while the table screen calls start() does the device tilt switch
 * requestedOrientation between portrait and the two landscape directions.
 *
 * No permission is required for TYPE_GRAVITY / TYPE_ACCELEROMETER.
 */
@CapacitorPlugin(name = "GxOrientation")
public final class GxOrientationPlugin extends Plugin implements SensorEventListener {
    private final OrientationDecider decider = new OrientationDecider();
    private SensorManager sensors;
    private Sensor sensor;
    private volatile boolean wanted;
    private boolean registered;
    private int applied = OrientationDecider.PORTRAIT;

    @Override
    public void load() {
        Context context = getContext();
        sensors = (SensorManager) context.getSystemService(Context.SENSOR_SERVICE);
        if (sensors != null) {
            sensor = sensors.getDefaultSensor(Sensor.TYPE_GRAVITY);
            if (sensor == null) sensor = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (sensors == null || sensor == null) {
            call.reject("此设备没有可用的重力或加速度传感器", "NO_SENSOR");
            return;
        }
        wanted = true;
        getActivity().runOnUiThread(() -> {
            decider.reset();
            // Every table visit starts upright, even if a previous visit ended sideways.
            applyOrientation(OrientationDecider.PORTRAIT, true);
            registerOnUiThread();
        });
        JSObject result = new JSObject();
        result.put("orientation", OrientationDecider.name(applied));
        result.put("sensor", sensor.getType() == Sensor.TYPE_GRAVITY ? "gravity" : "accelerometer");
        call.resolve(result);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        wanted = false;
        getActivity().runOnUiThread(() -> {
            unregisterOnUiThread();
            decider.reset();
            applyOrientation(OrientationDecider.PORTRAIT, true);
        });
        call.resolve();
    }

    @PluginMethod
    public void getState(PluginCall call) {
        JSObject result = new JSObject();
        result.put("orientation", OrientationDecider.name(applied));
        result.put("active", wanted);
        call.resolve(result);
    }

    private void registerOnUiThread() {
        if (registered || sensors == null || sensor == null || !wanted) return;
        registered = sensors.registerListener(this, sensor, SensorManager.SENSOR_DELAY_UI);
    }

    private void unregisterOnUiThread() {
        if (!registered || sensors == null) return;
        sensors.unregisterListener(this);
        registered = false;
    }

    private void applyOrientation(int next, boolean force) {
        if (!force && next == applied) return;
        applied = next;
        if (getActivity() == null) return;
        int requested;
        if (next == OrientationDecider.LANDSCAPE) {
            requested = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE;
        } else if (next == OrientationDecider.REVERSE_LANDSCAPE) {
            requested = ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE;
        } else {
            requested = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
        }
        getActivity().setRequestedOrientation(requested);
        JSObject data = new JSObject();
        data.put("orientation", OrientationDecider.name(next));
        notifyListeners("change", data);
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event.sensor == null) return;
        int type = event.sensor.getType();
        if (type != Sensor.TYPE_GRAVITY && type != Sensor.TYPE_ACCELEROMETER) return;
        if (event.values == null || event.values.length < 2) return;
        int next = decider.update(event.values[0], event.values[1], SystemClock.elapsedRealtime());
        if (next != applied) applyOrientation(next, false);
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
        // No action needed; the gravity vector remains usable at low accuracy.
    }

    @Override
    protected void handleOnPause() {
        if (sensors != null) sensors.unregisterListener(this);
        registered = false;
    }

    @Override
    protected void handleOnResume() {
        if (wanted) getActivity().runOnUiThread(this::registerOnUiThread);
    }

    @Override
    protected void handleOnDestroy() {
        wanted = false;
        if (sensors != null) sensors.unregisterListener(this);
        registered = false;
    }
}

package fi.desmondx80.liukumitta;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.HandlerThread;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Kiihtyvyysanturi natiivisti laitteen suurimmalla näytteistystaajuudella.
 * Selaimen devicemotion antaa tyypillisesti vain 60 Hz; tämä tyypillisesti 200-500 Hz.
 *
 * Näytteet kerätään taustasäikeessä ja lähetetään JS:lle erissä (tapahtuma "samples"),
 * jotta siltaa ei kuormiteta jokaisella näytteellä:
 *   { t: [s], x: [m/s²], y: [m/s²], z: [m/s²] }
 */
@CapacitorPlugin(name = "Accel")
public class AccelPlugin extends Plugin implements SensorEventListener {
    private static final long FLUSH_MS = 40;
    private static final int MAX_BATCH = 512;

    private SensorManager sensorManager;
    private Sensor sensor;
    private HandlerThread thread;
    private Handler handler;

    private final double[] bt = new double[MAX_BATCH];
    private final float[] bx = new float[MAX_BATCH];
    private final float[] by = new float[MAX_BATCH];
    private final float[] bz = new float[MAX_BATCH];
    private int n = 0;
    private long lastFlush = 0;
    private boolean running = false;

    @Override
    public void load() {
        sensorManager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        // Ensisijaisesti kalibroimaton anturi: ei laitevalmistajan sisäistä suodatusta
        // tai biaskorjausta, joka voisi muuttua kesken mittauksen.
        sensor = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER_UNCALIBRATED);
        if (sensor == null) sensor = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", sensor != null);
        if (sensor != null) {
            r.put("name", sensor.getName());
            r.put("vendor", sensor.getVendor());
            r.put("uncalibrated", sensor.getType() == Sensor.TYPE_ACCELEROMETER_UNCALIBRATED);
            int minDelay = sensor.getMinDelay(); // µs
            r.put("maxRateHz", minDelay > 0 ? 1e6 / minDelay : 0);
            r.put("resolution", sensor.getResolution());
        }
        call.resolve(r);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (sensor == null) {
            call.reject("Laitteessa ei ole kiihtyvyysanturia");
            return;
        }
        if (!running) {
            thread = new HandlerThread("AccelPlugin");
            thread.start();
            handler = new Handler(thread.getLooper());
            synchronized (this) { n = 0; }
            sensorManager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_FASTEST, handler);
            running = true;
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopSensor();
        call.resolve();
    }

    private void stopSensor() {
        if (!running) return;
        sensorManager.unregisterListener(this);
        thread.quitSafely();
        running = false;
    }

    @Override
    protected void handleOnPause() {
        // Sovellus taustalla: anturi pois, JS käynnistää uudelleen kun palataan.
        stopSensor();
        notifyListeners("paused", new JSObject());
    }

    @Override
    protected void handleOnDestroy() {
        stopSensor();
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        synchronized (this) {
            if (n < MAX_BATCH) {
                bt[n] = e.timestamp / 1e9;
                bx[n] = e.values[0];
                by[n] = e.values[1];
                bz[n] = e.values[2];
                n++;
            }
        }
        long now = System.currentTimeMillis();
        if (now - lastFlush >= FLUSH_MS || n >= MAX_BATCH) {
            lastFlush = now;
            flush();
        }
    }

    private void flush() {
        JSArray t = new JSArray();
        JSArray x = new JSArray();
        JSArray y = new JSArray();
        JSArray z = new JSArray();
        synchronized (this) {
            if (n == 0) return;
            try {
                for (int i = 0; i < n; i++) {
                    t.put(bt[i]);
                    x.put((double) bx[i]);
                    y.put((double) by[i]);
                    z.put((double) bz[i]);
                }
            } catch (org.json.JSONException ignored) {
                // put(double) heittää vain NaN/Infinity-arvoista
            }
            n = 0;
        }
        JSObject data = new JSObject();
        data.put("t", t);
        data.put("x", x);
        data.put("y", y);
        data.put("z", z);
        notifyListeners("samples", data);
    }

    @Override
    public void onAccuracyChanged(Sensor s, int accuracy) { }
}

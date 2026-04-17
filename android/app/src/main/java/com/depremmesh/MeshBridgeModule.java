package com.depremmesh;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.util.SparseArray;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import java.nio.ByteBuffer;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.Objects;
import java.util.Random;

public class MeshBridgeModule extends ReactContextBaseJavaModule {
    private static final String TAG = "MeshBridgeModule";
    private static final String MODULE_NAME = "MeshBridge";
    private static final String EVENT_MESSAGE = "MeshMessageReceived";
    private static final String EVENT_STATUS = "MeshStatus";
    private static final int MANUFACTURER_ID = 0x1337;
    private static final int PACKET_SIZE = 19;
    private static final int PACKET_VERSION = 1;
    private static final int DEFAULT_TTL = 4;
    private static final long ADVERTISE_WINDOW_MS = 2200L;
    private static final int ADVERTISE_BURST_COUNT = 4;
    private static final long ADVERTISE_BURST_GAP_MS = 250L;
    private static final long DEDUPE_WINDOW_MS = 5 * 60 * 1000L;

    private final ReactApplicationContext reactContext;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Random random = new Random();
    private final Map<String, Long> seenPacketTimestamps = new HashMap<>();

    private BluetoothAdapter bluetoothAdapter;
    private BluetoothLeScanner scanner;
    private BluetoothLeAdvertiser advertiser;
    private boolean scanning = false;
    private AdvertiseCallback activeAdvertiseCallback;

    public MeshBridgeModule(ReactApplicationContext context) {
        super(context);
        this.reactContext = context;
    }

    @NonNull
    @Override
    public String getName() {
        return MODULE_NAME;
    }

    @ReactMethod
    public void addListener(String eventName) {
        // Required for RN NativeEventEmitter compatibility.
    }

    @ReactMethod
    public void removeListeners(double count) {
        // Required for RN NativeEventEmitter compatibility.
    }

    @ReactMethod
    public void getBluetoothState(Promise promise) {
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null) {
            promise.resolve("unsupported");
            return;
        }
        promise.resolve(adapter.isEnabled() ? "on" : "off");
    }

    @ReactMethod
    public void ensureBluetoothEnabled(Promise promise) {
        Log.d(TAG, "ensureBluetoothEnabled called");
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null) {
            Log.w(TAG, "Bluetooth adapter unsupported");
            promise.resolve(false);
            return;
        }
        if (adapter.isEnabled()) {
            Log.d(TAG, "Bluetooth already enabled");
            promise.resolve(true);
            return;
        }
        boolean enabled = false;
        try {
            enabled = adapter.enable();
        } catch (SecurityException ignored) {
            enabled = false;
        }
        Log.d(TAG, "adapter.enable() result=" + enabled + " current=" + adapter.isEnabled());
        if (!enabled && !adapter.isEnabled()) {
            Intent intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            reactContext.startActivity(intent);
            Log.d(TAG, "Opened Bluetooth settings screen");
        }
        // Some OEM ROMs report delayed state transitions. Poll briefly before failing.
        waitForBluetoothEnabled(adapter, 8, promise);
    }

    private void waitForBluetoothEnabled(BluetoothAdapter adapter, int retries, Promise promise) {
        if (adapter.isEnabled()) {
            promise.resolve(true);
            return;
        }
        if (retries <= 0) {
            promise.resolve(false);
            return;
        }
        mainHandler.postDelayed(() -> waitForBluetoothEnabled(adapter, retries - 1, promise), 300);
    }

    @ReactMethod
    public void startMesh(Promise promise) {
        Log.d(TAG, "startMesh called");
        try {
            BluetoothAdapter adapter = getBluetoothAdapter();
            if (adapter == null || !adapter.isEnabled()) {
                emitStatus("bluetooth_off", "Bluetooth is disabled.");
                promise.resolve(null);
                return;
            }
            if (!hasScanPermission()) {
                emitStatus("missing_permission", "BLUETOOTH_SCAN permission missing.");
                promise.resolve(null);
                return;
            }

            scanner = adapter.getBluetoothLeScanner();
            advertiser = adapter.getBluetoothLeAdvertiser();
            if (scanner == null) {
                emitStatus("scanner_unavailable", "BLE scanner is unavailable.");
                promise.resolve(null);
                return;
            }

            if (!scanning) {
                ScanSettings settings = new ScanSettings.Builder()
                    .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                    .build();
                scanner.startScan(null, settings, scanCallback);
                scanning = true;
                emitStatus("mesh_started", "Mesh scanning active.");
                Log.d(TAG, "BLE scanning started");
            }
            promise.resolve(null);
        } catch (Exception e) {
            Log.e(TAG, "startMesh failed", e);
            promise.reject("mesh_start_failed", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void stopMesh(Promise promise) {
        try {
            if (scanner != null && scanning) {
                try {
                    scanner.stopScan(scanCallback);
                } catch (SecurityException ignored) {
                    // no-op
                }
            }
            scanning = false;
            stopAdvertising();
            emitStatus("mesh_stopped", "Mesh scanning stopped.");
            promise.resolve(null);
        } catch (Exception e) {
            promise.reject("mesh_stop_failed", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void broadcastSos(ReadableMap payload, Promise promise) {
        Log.d(TAG, "broadcastSos called");
        try {
            BluetoothAdapter adapter = getBluetoothAdapter();
            if (adapter == null || !adapter.isEnabled()) {
                promise.reject("bluetooth_off", "Bluetooth is disabled.");
                return;
            }
            if (advertiser == null) advertiser = adapter.getBluetoothLeAdvertiser();
            if (advertiser == null) {
                promise.reject("advertiser_unavailable", "BLE advertiser is unavailable.");
                return;
            }
            if (!hasAdvertisePermission()) {
                promise.reject("missing_permission", "BLUETOOTH_ADVERTISE permission missing.");
                return;
            }

            double latitude = payload.hasKey("latitude") ? payload.getDouble("latitude") : 0.0;
            double longitude = payload.hasKey("longitude") ? payload.getDouble("longitude") : 0.0;
            int timestampSeconds = payload.hasKey("timestampSeconds")
                ? payload.getInt("timestampSeconds")
                : (int) (System.currentTimeMillis() / 1000L);
            int ttl = payload.hasKey("ttl") ? payload.getInt("ttl") : DEFAULT_TTL;

            byte[] packet = encodePacket(
                random.nextInt(0x10000),
                getOriginId(),
                latitude,
                longitude,
                timestampSeconds,
                Math.max(1, Math.min(7, ttl)),
                0
            );
            advertisePacket(packet);
            emitStatus("sos_broadcasted", "SOS packet broadcast started.");
            Log.d(TAG, "SOS packet advertised");
            promise.resolve(null);
        } catch (Exception e) {
            Log.e(TAG, "broadcastSos failed", e);
            promise.reject("broadcast_failed", e.getMessage(), e);
        }
    }

    private final ScanCallback scanCallback = new ScanCallback() {
        @Override
        public void onScanResult(int callbackType, ScanResult result) {
            if (result == null) return;
            ScanRecord record = result.getScanRecord();
            if (record == null) return;
            SparseArray<byte[]> manufacturerData = record.getManufacturerSpecificData();
            if (manufacturerData == null) return;
            byte[] packet = manufacturerData.get(MANUFACTURER_ID);
            if (packet == null || packet.length != PACKET_SIZE) return;

            MeshPacket decoded = decodePacket(packet);
            if (decoded == null) return;
            String key = packetKey(decoded);
            pruneSeenPackets();
            if (seenPacketTimestamps.containsKey(key)) return;
            seenPacketTimestamps.put(key, System.currentTimeMillis());
            Log.d(TAG, "Packet received origin=" + decoded.originId + " msg=" + decoded.messageId
                + " ttl=" + decoded.ttl + " hops=" + decoded.hops);

            boolean isRelay = decoded.ttl > 1;
            emitPacket(decoded, false);
            if (isRelay) {
                byte[] relayed = encodePacket(
                    decoded.messageId,
                    decoded.originId,
                    decoded.latitude,
                    decoded.longitude,
                    decoded.timestampSeconds,
                    decoded.ttl - 1,
                    decoded.hops + 1
                );
                advertisePacket(relayed);
                decoded.ttl = decoded.ttl - 1;
                decoded.hops = decoded.hops + 1;
                Log.d(TAG, "Packet relayed origin=" + decoded.originId + " msg=" + decoded.messageId
                    + " ttl=" + decoded.ttl + " hops=" + decoded.hops);
                emitPacket(decoded, true);
            }
        }

        @Override
        public void onScanFailed(int errorCode) {
            emitStatus("scan_failed", "Scan failed code: " + errorCode);
        }
    };

    private void advertisePacket(byte[] packet) {
        advertisePacketBurst(packet, ADVERTISE_BURST_COUNT);
    }

    private void advertisePacketBurst(byte[] packet, int remainingBursts) {
        if (remainingBursts <= 0) return;
        if (advertiser == null) return;
        stopAdvertising();

        AdvertiseSettings settings = new AdvertiseSettings.Builder()
            .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
            .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
            .setConnectable(false)
            .setTimeout(0)
            .build();

        AdvertiseData data = new AdvertiseData.Builder()
            .setIncludeDeviceName(false)
            .addManufacturerData(MANUFACTURER_ID, packet)
            .build();

        activeAdvertiseCallback = new AdvertiseCallback() {
            @Override
            public void onStartSuccess(AdvertiseSettings settingsInEffect) {
                emitStatus("advertising", "Broadcasting mesh packet.");
                mainHandler.postDelayed(() -> {
                    stopAdvertising();
                    if (remainingBursts > 1) {
                        mainHandler.postDelayed(
                            () -> advertisePacketBurst(packet, remainingBursts - 1),
                            ADVERTISE_BURST_GAP_MS
                        );
                    }
                }, ADVERTISE_WINDOW_MS);
            }

            @Override
            public void onStartFailure(int errorCode) {
                emitStatus("advertise_failed", "Advertise failed code: " + errorCode);
            }
        };
        try {
            advertiser.startAdvertising(settings, data, activeAdvertiseCallback);
        } catch (SecurityException ignored) {
            emitStatus("advertise_failed", "Missing Bluetooth advertise permission.");
        }
    }

    private void stopAdvertising() {
        if (advertiser != null && activeAdvertiseCallback != null) {
            try {
                advertiser.stopAdvertising(activeAdvertiseCallback);
            } catch (Exception ignored) {
                // no-op
            }
        }
        activeAdvertiseCallback = null;
    }

    private BluetoothAdapter getBluetoothAdapter() {
        if (bluetoothAdapter != null) return bluetoothAdapter;
        BluetoothManager manager =
            (BluetoothManager) reactContext.getSystemService(Context.BLUETOOTH_SERVICE);
        if (manager == null) return null;
        bluetoothAdapter = manager.getAdapter();
        return bluetoothAdapter;
    }

    private boolean hasScanPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        return ContextCompat.checkSelfPermission(
            reactContext, Manifest.permission.BLUETOOTH_SCAN
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasAdvertisePermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        return ContextCompat.checkSelfPermission(
            reactContext, Manifest.permission.BLUETOOTH_ADVERTISE
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private int getOriginId() {
        String androidId = Settings.Secure.getString(
            reactContext.getContentResolver(), Settings.Secure.ANDROID_ID
        );
        return Objects.requireNonNullElse(androidId, "unknown-device").hashCode() & 0xFFFF;
    }

    private static byte[] encodePacket(
        int messageId,
        int originId,
        double latitude,
        double longitude,
        int timestampSeconds,
        int ttl,
        int hops
    ) {
        ByteBuffer buffer = ByteBuffer.allocate(PACKET_SIZE);
        buffer.put((byte) PACKET_VERSION);
        buffer.put((byte) 1); // packet type: SOS
        buffer.put((byte) (ttl & 0xFF));
        buffer.put((byte) (hops & 0xFF));
        buffer.putShort((short) (messageId & 0xFFFF));
        buffer.putShort((short) (originId & 0xFFFF));

        int latScaled = (int) Math.round(latitude * 10000.0);
        int lonScaled = (int) Math.round(longitude * 10000.0);
        putSigned24(buffer, latScaled);
        putSigned24(buffer, lonScaled);

        buffer.putInt(timestampSeconds);
        buffer.put((byte) checksum(buffer.array(), PACKET_SIZE - 1));
        return buffer.array();
    }

    private static MeshPacket decodePacket(byte[] raw) {
        if (raw == null || raw.length != PACKET_SIZE) return null;
        if ((raw[0] & 0xFF) != PACKET_VERSION || (raw[1] & 0xFF) != 1) return null;
        int expectedChecksum = checksum(raw, PACKET_SIZE - 1);
        int actualChecksum = raw[PACKET_SIZE - 1] & 0xFF;
        if (expectedChecksum != actualChecksum) return null;

        ByteBuffer buffer = ByteBuffer.wrap(raw);
        buffer.get(); // version
        buffer.get(); // type
        MeshPacket packet = new MeshPacket();
        packet.ttl = buffer.get() & 0xFF;
        packet.hops = buffer.get() & 0xFF;
        packet.messageId = buffer.getShort() & 0xFFFF;
        packet.originId = buffer.getShort() & 0xFFFF;
        packet.latitude = readSigned24(buffer) / 10000.0;
        packet.longitude = readSigned24(buffer) / 10000.0;
        packet.timestampSeconds = buffer.getInt();
        return packet;
    }

    private static int checksum(byte[] data, int length) {
        int sum = 0;
        for (int i = 0; i < length; i++) {
            sum = (sum + (data[i] & 0xFF)) & 0xFF;
        }
        return sum;
    }

    private static void putSigned24(ByteBuffer buffer, int value) {
        int masked = value & 0xFFFFFF;
        buffer.put((byte) ((masked >> 16) & 0xFF));
        buffer.put((byte) ((masked >> 8) & 0xFF));
        buffer.put((byte) (masked & 0xFF));
    }

    private static int readSigned24(ByteBuffer buffer) {
        int b1 = buffer.get() & 0xFF;
        int b2 = buffer.get() & 0xFF;
        int b3 = buffer.get() & 0xFF;
        int value = (b1 << 16) | (b2 << 8) | b3;
        if ((value & 0x800000) != 0) value |= 0xFF000000;
        return value;
    }

    private void emitStatus(String state, String detail) {
        WritableMap map = Arguments.createMap();
        map.putString("state", state);
        map.putString("detail", detail);
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
            .emit(EVENT_STATUS, map);
    }

    private void emitPacket(MeshPacket packet, boolean relayed) {
        WritableMap map = Arguments.createMap();
        map.putInt("version", PACKET_VERSION);
        map.putInt("messageId", packet.messageId);
        map.putInt("originId", packet.originId);
        map.putDouble("latitude", packet.latitude);
        map.putDouble("longitude", packet.longitude);
        map.putInt("timestampSeconds", packet.timestampSeconds);
        map.putInt("ttl", packet.ttl);
        map.putInt("hops", packet.hops);
        map.putBoolean("relayed", relayed);
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
            .emit(EVENT_MESSAGE, map);
    }

    private String packetKey(MeshPacket packet) {
        return packet.originId + ":" + packet.messageId + ":" + packet.timestampSeconds;
    }

    private void pruneSeenPackets() {
        long now = System.currentTimeMillis();
        Iterator<Map.Entry<String, Long>> iterator = seenPacketTimestamps.entrySet().iterator();
        while (iterator.hasNext()) {
            Map.Entry<String, Long> entry = iterator.next();
            if (now - entry.getValue() > DEDUPE_WINDOW_MS) {
                iterator.remove();
            }
        }
    }

    private static class MeshPacket {
        int messageId;
        int originId;
        double latitude;
        double longitude;
        int timestampSeconds;
        int ttl;
        int hops;
    }
}

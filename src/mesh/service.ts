import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import {
  asSosPacket,
  buildSosPayload,
  getPacketKey,
  MESH_EVENT_MESSAGE,
  MESH_EVENT_STATUS,
  MESH_LOG_STORAGE_KEY,
} from './protocol';
import {
  BluetoothState,
  MAX_MESH_LOG_ENTRIES,
  MeshLogEntry,
  MeshStatusEvent,
  SendSosPayload,
  SosPacket,
} from './types';

type MeshBridgeModule = {
  startMesh(): Promise<void>;
  stopMesh(): Promise<void>;
  ensureBluetoothEnabled(): Promise<boolean>;
  getBluetoothState(): Promise<BluetoothState>;
  broadcastSos(payload: SendSosPayload): Promise<void>;
};

const meshBridge = NativeModules.MeshBridge as MeshBridgeModule | undefined;
const emitter = meshBridge ? new NativeEventEmitter(meshBridge as never) : null;

const seenPackets = new Set<string>();

const appendLog = async (entry: MeshLogEntry): Promise<void> => {
  try {
    const raw = await AsyncStorage.getItem(MESH_LOG_STORAGE_KEY);
    const current = raw ? (JSON.parse(raw) as MeshLogEntry[]) : [];
    const next = [entry, ...current].slice(0, MAX_MESH_LOG_ENTRIES);
    await AsyncStorage.setItem(MESH_LOG_STORAGE_KEY, JSON.stringify(next));
  } catch (error) {
    console.warn('Failed to persist mesh log', error);
  }
};

const dedupePacket = (packet: SosPacket): boolean => {
  const key = getPacketKey(packet);
  if (seenPackets.has(key)) return true;
  seenPackets.add(key);
  if (seenPackets.size > 1000) {
    const first = seenPackets.values().next();
    if (!first.done) seenPackets.delete(first.value);
  }
  return false;
};

class MeshService {
  async start(): Promise<void> {
    if (!meshBridge || Platform.OS !== 'android') return;
    await meshBridge.startMesh();
  }

  async stop(): Promise<void> {
    if (!meshBridge || Platform.OS !== 'android') return;
    await meshBridge.stopMesh();
  }

  async ensureBluetoothReady(): Promise<boolean> {
    if (!meshBridge || Platform.OS !== 'android') return false;
    return meshBridge.ensureBluetoothEnabled();
  }

  async getBluetoothState(): Promise<BluetoothState> {
    if (!meshBridge || Platform.OS !== 'android') return 'unsupported';
    return meshBridge.getBluetoothState();
  }

  async sendSos(latitude: number, longitude: number, ttl?: number): Promise<void> {
    if (!meshBridge || Platform.OS !== 'android') return;
    const payload = buildSosPayload(latitude, longitude, ttl);
    await meshBridge.broadcastSos(payload);
    const sentPacket: SosPacket = {
      version: 1,
      messageId: payload.timestampSeconds % 65536,
      originId: 0,
      latitude: payload.latitude,
      longitude: payload.longitude,
      timestampSeconds: payload.timestampSeconds,
      ttl: payload.ttl ?? 4,
      hops: 0,
      relayed: false,
    };
    await appendLog({
      ...sentPacket,
      direction: 'sent',
      receivedAt: Date.now(),
    });
  }

  subscribe(
    onMessage: (packet: SosPacket) => void,
    onStatus?: (event: MeshStatusEvent) => void,
  ): () => void {
    if (!emitter) return () => undefined;

    const msgSub = emitter.addListener(MESH_EVENT_MESSAGE, async (raw: unknown) => {
      const packet = asSosPacket(raw);
      if (!packet || dedupePacket(packet)) return;
      onMessage(packet);
      await appendLog({
        ...packet,
        direction: packet.relayed ? 'relayed' : 'received',
        receivedAt: Date.now(),
      });
    });

    const statusSub = emitter.addListener(MESH_EVENT_STATUS, (event: MeshStatusEvent) => {
      onStatus?.(event);
    });

    return () => {
      msgSub.remove();
      statusSub.remove();
    };
  }

  async readLog(): Promise<MeshLogEntry[]> {
    try {
      const raw = await AsyncStorage.getItem(MESH_LOG_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as MeshLogEntry[]) : [];
    } catch (error) {
      console.warn('Failed to read mesh log', error);
      return [];
    }
  }
}

export const meshService = new MeshService();

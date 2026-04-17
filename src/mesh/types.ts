export const SOS_MESH_PROTOCOL_VERSION = 1;
export const DEFAULT_SOS_TTL = 4;
export const MAX_MESH_LOG_ENTRIES = 100;

export type BluetoothState = 'on' | 'off' | 'unsupported' | 'unknown';

export type MeshStatusEvent = {
  state: string;
  detail?: string;
};

export type SosPacket = {
  version: number;
  messageId: number;
  originId: number;
  latitude: number;
  longitude: number;
  timestampSeconds: number;
  ttl: number;
  hops: number;
  relayed: boolean;
};

export type MeshLogEntry = SosPacket & {
  direction: 'sent' | 'received' | 'relayed';
  receivedAt: number;
};

export type SendSosPayload = {
  latitude: number;
  longitude: number;
  timestampSeconds: number;
  ttl?: number;
};

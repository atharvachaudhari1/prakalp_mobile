import { DEFAULT_SOS_TTL, SendSosPayload, SosPacket } from './types';

export const MESH_LOG_STORAGE_KEY = '@mesh_sos_log_v1';
export const MESH_EVENT_MESSAGE = 'MeshMessageReceived';
export const MESH_EVENT_STATUS = 'MeshStatus';

export const getPacketKey = (packet: SosPacket): string =>
  `${packet.originId}:${packet.messageId}:${packet.timestampSeconds}`;

export const normalizeTtl = (ttl?: number): number => {
  if (typeof ttl !== 'number' || Number.isNaN(ttl)) return DEFAULT_SOS_TTL;
  return Math.min(7, Math.max(1, Math.floor(ttl)));
};

export const buildSosPayload = (
  latitude: number,
  longitude: number,
  ttl?: number,
): SendSosPayload => ({
  latitude,
  longitude,
  ttl: normalizeTtl(ttl),
  timestampSeconds: Math.floor(Date.now() / 1000),
});

export const asSosPacket = (value: unknown): SosPacket | null => {
  if (!value || typeof value !== 'object') return null;
  const maybe = value as Record<string, unknown>;
  const requiredNumbers = [
    'version',
    'messageId',
    'originId',
    'latitude',
    'longitude',
    'timestampSeconds',
    'ttl',
    'hops',
  ];
  for (const key of requiredNumbers) {
    if (typeof maybe[key] !== 'number') return null;
  }
  return {
    version: maybe.version as number,
    messageId: maybe.messageId as number,
    originId: maybe.originId as number,
    latitude: maybe.latitude as number,
    longitude: maybe.longitude as number,
    timestampSeconds: maybe.timestampSeconds as number,
    ttl: maybe.ttl as number,
    hops: maybe.hops as number,
    relayed: Boolean(maybe.relayed),
  };
};

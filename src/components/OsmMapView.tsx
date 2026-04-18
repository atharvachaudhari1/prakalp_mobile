import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import WebView from 'react-native-webview';
import { OFFLINE_MAP_WEB_HTML } from './offlineMapWebHtml';

export type AssemblyPoint = {
  id: number;
  title: string;
  lat: number;
  long: number;
};

type LatLng = { latitude: number; longitude: number };

type GeoBounds = {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
};

function longitudeDeltaToZoom(lngDelta: number, widthPx: number): number {
  if (!lngDelta || lngDelta <= 0) {
    return 12;
  }
  const z = Math.log2((360 * widthPx) / (256 * lngDelta));
  return Math.min(18, Math.max(9, Math.round(z)));
}

function computeBounds(
  assemblyPoints: AssemblyPoint[],
  userLocation: LatLng | null,
  routeCoords: LatLng[] | null,
  center: LatLng,
): GeoBounds {
  let minLat = 90;
  let maxLat = -90;
  let minLng = 180;
  let maxLng = -180;
  const consider = (lat: number, lng: number) => {
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
  };
  assemblyPoints.forEach((p) => consider(p.lat, p.long));
  if (userLocation) {
    consider(userLocation.latitude, userLocation.longitude);
  }
  if (routeCoords) {
    routeCoords.forEach((c) => consider(c.latitude, c.longitude));
  }
  consider(center.latitude, center.longitude);
  if (minLat > 89) {
    return { minLat: 18.9, maxLat: 19.3, minLng: 72.78, maxLng: 72.95 };
  }
  const latSpan = maxLat - minLat || 0.08;
  const lngSpan = maxLng - minLng || 0.08;
  const p = 0.12;
  return {
    minLat: minLat - latSpan * p,
    maxLat: maxLat + latSpan * p,
    minLng: minLng - lngSpan * p,
    maxLng: maxLng + lngSpan * p,
  };
}

const ANDROID_OFFLINE_MAP_URI =
  'file:///android_asset/offline_map_bundle/index.html';

/** Same folder as {@link ANDROID_OFFLINE_MAP_URI} — ships leaflet.js + leaflet.css (no CDN). */
const ANDROID_ASSET_MAP_BASE = 'file:///android_asset/offline_map_bundle/';

/**
 * OpenStreetMap via Leaflet when online; Android offline uses bundled tiles + Leaflet in assets
 * when available; otherwise self-contained canvas (iOS offline / Android fallback).
 */
export function OsmMapView({
  style,
  center,
  longitudeDelta,
  assemblyPoints,
  nearestPointId,
  userLocation,
  routeCoords,
  mapsOffline,
  offlineMapLabel,
}: {
  style?: object;
  center: LatLng;
  longitudeDelta: number;
  assemblyPoints: AssemblyPoint[];
  nearestPointId: number | null;
  userLocation: LatLng | null;
  routeCoords: LatLng[] | null;
  /** No network: use bundled canvas map (markers + route, no street tiles). */
  mapsOffline: boolean;
  offlineMapLabel?: string;
}) {
  const webRef = useRef<WebView>(null);
  const { width: windowWidth } = useWindowDimensions();
  const mapWidthPx = Math.max(280, Math.round(windowWidth - 48));
  const [androidBundledMapFailed, setAndroidBundledMapFailed] = useState(false);

  useEffect(() => {
    if (!mapsOffline) {
      setAndroidBundledMapFailed(false);
    }
  }, [mapsOffline]);

  const useAndroidBundledOfflineMap =
    mapsOffline && Platform.OS === 'android' && !androidBundledMapFailed;

  const html = useMemo(
    () => (mapsOffline ? OFFLINE_MAP_WEB_HTML : OSM_LEAFLET_HTML),
    [mapsOffline],
  );

  const webSource = useMemo(() => {
    if (useAndroidBundledOfflineMap) {
      return { uri: ANDROID_OFFLINE_MAP_URI };
    }
    // Many OEM WebViews never run remote <script src="https://unpkg.com/..."> in loadDataWithBaseURL;
    // use bundled leaflet.js / leaflet.css from android_asset (same bundle as offline map).
    if (Platform.OS === 'android' && !mapsOffline) {
      return {
        html: OSM_LEAFLET_HTML_LOCAL_LEAFLET,
        baseUrl: ANDROID_ASSET_MAP_BASE,
      };
    }
    return { html };
  }, [html, mapsOffline, useAndroidBundledOfflineMap]);

  const bounds = useMemo(
    () =>
      computeBounds(assemblyPoints, userLocation, routeCoords, center),
    [assemblyPoints, center, routeCoords, userLocation],
  );

  const payload = useMemo(() => {
    const base = {
      center: [center.latitude, center.longitude] as [number, number],
      zoom: longitudeDeltaToZoom(longitudeDelta, mapWidthPx),
      bounds,
      points: assemblyPoints.map((p) => ({
        id: p.id,
        lat: p.lat,
        lng: p.long,
        title: p.title,
        nearest: nearestPointId === p.id,
      })),
      user: userLocation
        ? ([userLocation.latitude, userLocation.longitude] as [number, number])
        : null,
      route:
        routeCoords && routeCoords.length >= 2
          ? routeCoords.map(
              (c) => [c.latitude, c.longitude] as [number, number],
            )
          : null,
    };
    if (mapsOffline && offlineMapLabel) {
      return { ...base, offlineLabel: offlineMapLabel };
    }
    return base;
  }, [
    assemblyPoints,
    bounds,
    center.latitude,
    center.longitude,
    longitudeDelta,
    mapWidthPx,
    mapsOffline,
    nearestPointId,
    offlineMapLabel,
    routeCoords,
    userLocation,
  ]);

  const injectUpdate = useCallback(() => {
    const json = JSON.stringify(payload);
    webRef.current?.injectJavaScript(
      `try{window.__RN_MAP_UPDATE&&window.__RN_MAP_UPDATE(${json});}catch(e){};true;`,
    );
  }, [payload]);

  useEffect(() => {
    const t1 = setTimeout(injectUpdate, 80);
    const t2 = setTimeout(injectUpdate, 400);
    const t3 = setTimeout(injectUpdate, 1200);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [injectUpdate]);

  return (
    <WebView
      key={
        useAndroidBundledOfflineMap
          ? 'offline-android-bundled'
          : mapsOffline
            ? 'offline-canvas'
            : Platform.OS === 'android'
              ? 'online-leaflet-assets'
              : 'online-leaflet'
      }
      ref={webRef}
      style={[styles.web, style]}
      originWhitelist={['*']}
      source={webSource}
      javaScriptEnabled
      domStorageEnabled
      setSupportMultipleWindows={false}
      onLoadEnd={injectUpdate}
      onError={() => {
        if (useAndroidBundledOfflineMap) {
          setAndroidBundledMapFailed(true);
        }
      }}
      {...(Platform.OS === 'android'
        ? {
            // file:// HTML loading https OSM tiles
            mixedContentMode: 'always' as const,
            allowFileAccess: true,
          }
        : {})}
      webviewDebuggingEnabled={__DEV__}
      userAgent="Arka/1.0 (OpenStreetMap)"
    />
  );
}

const styles = StyleSheet.create({
  web: { backgroundColor: '#1a1a1d' },
});

/** Online OSM tiles; Leaflet from same {@link ANDROID_ASSET_MAP_BASE} (Android only). */
const OSM_LEAFLET_HTML_LOCAL_LEAFLET = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <link rel="stylesheet" href="leaflet.css" />
  <script src="leaflet.js"></script>
  <style>
    html, body { margin: 0; padding: 0; height: 100%; background: #1a1a1d; }
    #map { position: absolute; top: 0; left: 0; right: 0; bottom: 0; }
    .leaflet-control-attribution { font-size: 10px; max-width: 70%; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var map, markersLayer, routeLayer, userMarker;
    function ensureMap() {
      if (map) return;
      map = L.map('map', { zoomControl: true, attributionControl: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);
      markersLayer = L.layerGroup().addTo(map);
      routeLayer = L.layerGroup().addTo(map);
    }
    window.__RN_MAP_UPDATE = function (d) {
      ensureMap();
      if (d.center && typeof d.zoom === 'number') {
        map.setView(d.center, d.zoom, { animate: false });
      }
      markersLayer.clearLayers();
      (d.points || []).forEach(function (p) {
        var color = p.nearest ? '#e65100' : '#c62828';
        L.circleMarker([p.lat, p.lng], {
          radius: p.nearest ? 10 : 8,
          color: color,
          fillColor: color,
          fillOpacity: 0.9,
          weight: 2
        }).addTo(markersLayer).bindPopup(String(p.title || ''));
      });
      routeLayer.clearLayers();
      if (d.route && d.route.length >= 2) {
        L.polyline(d.route, { color: '#D4AF37', weight: 4, opacity: 0.95 }).addTo(routeLayer);
      }
      if (userMarker) {
        try { map.removeLayer(userMarker); } catch (e) {}
        userMarker = null;
      }
      if (d.user) {
        userMarker = L.circleMarker(d.user, {
          radius: 8,
          color: '#1a73e8',
          fillColor: '#1a73e8',
          fillOpacity: 0.95,
          weight: 2
        }).addTo(markersLayer).bindPopup('You');
      }
    };
    document.addEventListener('DOMContentLoaded', function () {
      ensureMap();
      map.setView([19.076, 72.8777], 11);
    });
  </script>
</body>
</html>`;

const OSM_LEAFLET_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
  <style>
    html, body { margin: 0; padding: 0; height: 100%; background: #1a1a1d; }
    #map { position: absolute; top: 0; left: 0; right: 0; bottom: 0; }
    .leaflet-control-attribution { font-size: 10px; max-width: 70%; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var map, markersLayer, routeLayer, userMarker;
    function ensureMap() {
      if (map) return;
      map = L.map('map', { zoomControl: true, attributionControl: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);
      markersLayer = L.layerGroup().addTo(map);
      routeLayer = L.layerGroup().addTo(map);
    }
    window.__RN_MAP_UPDATE = function (d) {
      ensureMap();
      if (d.center && typeof d.zoom === 'number') {
        map.setView(d.center, d.zoom, { animate: false });
      }
      markersLayer.clearLayers();
      (d.points || []).forEach(function (p) {
        var color = p.nearest ? '#e65100' : '#c62828';
        L.circleMarker([p.lat, p.lng], {
          radius: p.nearest ? 10 : 8,
          color: color,
          fillColor: color,
          fillOpacity: 0.9,
          weight: 2
        }).addTo(markersLayer).bindPopup(String(p.title || ''));
      });
      routeLayer.clearLayers();
      if (d.route && d.route.length >= 2) {
        L.polyline(d.route, { color: '#D4AF37', weight: 4, opacity: 0.95 }).addTo(routeLayer);
      }
      if (userMarker) {
        try { map.removeLayer(userMarker); } catch (e) {}
        userMarker = null;
      }
      if (d.user) {
        userMarker = L.circleMarker(d.user, {
          radius: 8,
          color: '#1a73e8',
          fillColor: '#1a73e8',
          fillOpacity: 0.95,
          weight: 2
        }).addTo(markersLayer).bindPopup('You');
      }
    };
    document.addEventListener('DOMContentLoaded', function () {
      ensureMap();
      map.setView([19.076, 72.8777], 11);
    });
  </script>
</body>
</html>`;

export default OsmMapView;

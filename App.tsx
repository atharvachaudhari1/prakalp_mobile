import React, { useEffect, useState, useRef, Suspense } from 'react';
import {
  StyleSheet,
  View,
  Text,
  PermissionsAndroid,
  Platform,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Modal,
  TextInput,
  ScrollView,
  Linking,
  NativeModules,
  KeyboardAvoidingView,
  Pressable,
  Vibration,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNetInfo } from '@react-native-community/netinfo';
import { BleManager } from 'react-native-ble-plx';
import Geolocation from '@react-native-community/geolocation';
import Sound from 'react-native-sound';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { meshService } from './src/mesh/service';
import { MeshStatusEvent, SosPacket } from './src/mesh/types';
import {
  TRANSLATIONS,
  LANGUAGE_OPTIONS,
  type Language,
  isLanguage,
  languagePillFor,
} from './src/i18n/translations';
const OsmMapView = React.lazy(() => import('./src/components/OsmMapView'));

const bleManager = new BleManager();

// Setup Sound
Sound.setCategory('Playback');

// Mumbai emergency points: open grounds, fire stations, shelters, and DMU (from upstream).
const ASSEMBLY_POINTS = [
  { id: 1, title: 'Shivaji Park (Dadar)', lat: 19.0268, long: 72.8380 },
  { id: 2, title: 'Azad Maidan (Fort)', lat: 18.9392, long: 72.8317 },
  { id: 3, title: 'Cross Maidan (Churchgate)', lat: 18.9348, long: 72.8291 },
  { id: 4, title: 'Oval Maidan (Churchgate)', lat: 18.9298, long: 72.8286 },
  { id: 5, title: 'Colaba Fire Station', lat: 18.9161, long: 72.8242 },
  { id: 6, title: 'Fort Fire Station', lat: 18.9372, long: 72.8344 },
  { id: 7, title: 'Byculla Fire Station', lat: 18.9740, long: 72.8327 },
  { id: 8, title: 'Worli Fire Station', lat: 19.0061, long: 72.8188 },
  { id: 9, title: 'Dadar Fire Station (E)', lat: 19.0197, long: 72.8436 },
  { id: 10, title: 'Bandra Fire Station (W)', lat: 19.0531, long: 72.8262 },
  { id: 11, title: 'Andheri Fire Station (W)', lat: 19.1197, long: 72.8464 },
  { id: 12, title: 'Malad Fire Station (W)', lat: 19.1956, long: 72.8246 },
  { id: 13, title: 'Borivali Fire Station (W)', lat: 19.2311, long: 72.8530 },
  { id: 14, title: 'Vikhroli Fire Station (E)', lat: 19.1118, long: 72.9295 },
  { id: 15, title: 'Wankhede Shelter (Churchgate)', lat: 18.9389, long: 72.8258 },
  { id: 16, title: 'Bandra Station Road Shelter', lat: 19.0545, long: 72.8407 },
  { id: 17, title: 'Trade Star Shelter (Andheri E)', lat: 19.1126, long: 72.8687 },
  { id: 18, title: 'Kondivita Welfare Shelter', lat: 19.1154, long: 72.8752 },
  { id: 19, title: 'Magathane Village Shelter', lat: 19.2274, long: 72.8647 },
  { id: 20, title: 'MCGM Disaster Management Unit HQ', lat: 18.9400, long: 72.8354 },
];

const getDistanceFromLatLonInKm = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371;
  const dLat = deg2rad(lat2 - lat1);
  const dLon = deg2rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

const deg2rad = (deg: number) => deg * (Math.PI / 180);

function lightTapFeedback() {
  try {
    // Android: vibration requires VIBRATE in the installed native manifest. A JS-only
    // reload (Metro) does not update the manifest — old APKs still crash here. iOS is fine.
    if (Platform.OS === 'ios') {
      Vibration.vibrate(12);
    }
  } catch {
    /* ignore */
  }
}

const palette = {
  bg: '#08080c',
  surface: '#12121a',
  surface2: '#191922',
  surface3: '#21212c',
  border: '#2c2c3a',
  borderSoft: 'rgba(255, 255, 255, 0.06)',
  text: '#f6f6f9',
  textSecondary: '#a4a4b3',
  textMuted: '#6f6f80',
  amber: '#e8b24a',
  amberBright: '#f5cc6e',
  amberDim: 'rgba(232, 178, 74, 0.12)',
  green: '#3ee89a',
  greenMuted: 'rgba(62, 232, 154, 0.15)',
  red: '#ff7a7a',
  redMuted: 'rgba(255, 122, 122, 0.14)',
  blue: '#6ab8ff',
  blueMuted: 'rgba(106, 184, 255, 0.16)',
  orange: '#ffb454',
  orangeMuted: 'rgba(255, 180, 84, 0.18)',
  mapOverlay: 'rgba(10, 10, 14, 0.92)',
  scrim: 'rgba(0, 0, 0, 0.62)',
  iconPlate: 'rgba(255, 255, 255, 0.07)',
  iconPlateActive: 'rgba(255, 255, 255, 0.22)',
} as const;

function App(): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const netInfo = useNetInfo();
  const mapsOffline = netInfo.isConnected === false;
  const [language, setLanguage] = useState<Language>('en');
  const [isScanning, setIsScanning] = useState(false);
  const [foundDevices, setFoundDevices] = useState<number>(0);
  const [userLocation, setUserLocation] = useState<{ latitude: number, longitude: number } | null>(null);
  const [nearestPoint, setNearestPoint] = useState<any>(null);

  // Tools State
  const [isTorchOn, setIsTorchOn] = useState(false);
  const [isSirenOn, setIsSirenOn] = useState(false);
  const [sirenSound, setSirenSound] = useState<Sound | null>(null);
  const [isSosPreparing, setIsSosPreparing] = useState(false);
  const [meshStatus, setMeshStatus] = useState('idle');
  const [receivedSosCount, setReceivedSosCount] = useState(0);
  const [lastReceivedSos, setLastReceivedSos] = useState<SosPacket | null>(null);

  // Identity State
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [name, setName] = useState('');
  const [bloodType, setBloodType] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [isSaved, setIsSaved] = useState(false);
  const [languagePickerVisible, setLanguagePickerVisible] = useState(false);

  const [region, setRegion] = useState({
    latitude: 19.0760,
    longitude: 72.8777,
    latitudeDelta: 0.0922,
    longitudeDelta: 0.0421,
  });

  const watchId = useRef<number | null>(null);
  const locationFound = useRef(false);
  const t = TRANSLATIONS[language];

  useEffect(() => {
    const initializeApp = async () => {
      if (Platform.OS === 'android') {
        try {
          const granted = await PermissionsAndroid.requestMultiple([
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
            PermissionsAndroid.PERMISSIONS.CAMERA,
          ]);
          const hasBluetoothPermissions =
            granted['android.permission.BLUETOOTH_SCAN'] === 'granted' &&
            granted['android.permission.BLUETOOTH_CONNECT'] === 'granted' &&
            granted['android.permission.BLUETOOTH_ADVERTISE'] === 'granted';

          if (granted['android.permission.ACCESS_FINE_LOCATION'] === 'granted') {
            startLocationTracking();
          } else {
            Alert.alert(t.permissionErrorTitle, t.permissionErrorMessage);
          }

          // Keep mesh listening active so receiver devices can get SOS without pressing SOS first.
          if (hasBluetoothPermissions) {
            meshService.start().catch((error) => {
              console.warn('Failed to start mesh listener', error);
            });
          }
        } catch (err) {
          console.warn(err);
        }
      } else {
        startLocationTracking();
      }
    };
    initializeApp();
    loadProfile();
    loadLanguage();

    // Preload sound
    const s = new Sound('siren.mp3', Sound.MAIN_BUNDLE, (error) => {
      if (error) {
        console.log('Failed to load siren', error);
        return;
      }
      s.setNumberOfLoops(-1); // Loop infinitely
    });
    setSirenSound(s);

    return () => {
      meshService.stop().catch((error) => console.warn('Failed to stop mesh service', error));
      s.release();
      if (watchId.current !== null) {
        Geolocation.clearWatch(watchId.current);
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const unsubscribeMesh = meshService.subscribe(
      (packet) => {
        setReceivedSosCount(prev => prev + 1);
        setLastReceivedSos(packet);
        Alert.alert(
          t.receivedSosTitle,
          `${t.receivedSosMessage}\n${t.timestampLabel}: ${new Date(packet.timestampSeconds * 1000).toLocaleString()}`,
        );
      },
      (event: MeshStatusEvent) => {
        setMeshStatus(event.state ?? 'idle');
      },
    );
    return () => unsubscribeMesh();
  }, [t.receivedSosMessage, t.receivedSosTitle, t.timestampLabel]);

  const loadLanguage = async () => {
    try {
      const savedLanguage = await AsyncStorage.getItem('language');
      if (isLanguage(savedLanguage)) {
        setLanguage(savedLanguage);
      }
    } catch (e) {
      console.log('Failed to load language', e);
    }
  };

  const persistLanguage = async (code: Language) => {
    setLanguage(code);
    try {
      await AsyncStorage.setItem('language', code);
    } catch (e) {
      console.log('Failed to save language', e);
    }
  };

  const chooseLanguage = async (code: Language) => {
    setLanguagePickerVisible(false);
    lightTapFeedback();
    await persistLanguage(code);
  };

  const updateLocationState = (lat: number, long: number) => {
    locationFound.current = true;
    setUserLocation({ latitude: lat, longitude: long });

    let minDistance = Infinity;
    let closest = null;

    ASSEMBLY_POINTS.forEach(point => {
      const dist = getDistanceFromLatLonInKm(lat, long, point.lat, point.long);
      if (dist < minDistance) {
        minDistance = dist;
        closest = { ...point, distance: dist.toFixed(2) };
      }
    });

    setNearestPoint(closest);

    setRegion(prev => ({
      ...prev,
      latitude: lat,
      longitude: long,
    }));
  };

  /* FAIL-SAFE LOCATION STRATEGY */
  const startLocationTracking = () => {
    if (watchId.current !== null) Geolocation.clearWatch(watchId.current);

    // 1. QUICK FIX: Try to get Low Accuracy Location immediately (Network/Wifi)
    Geolocation.getCurrentPosition(
      (position) => {
        console.log("Quick Fix Location Found:", position);
        updateLocationState(position.coords.latitude, position.coords.longitude);
      },
      (error) => console.log("Quick Fix Error:", error),
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 10000 }
    );

    // 2. TIMEOUT FALLBACK: If nothing found in 5s, default to Map Center (Istanbul)
    setTimeout(() => {
      if (!locationFound.current) {
        console.log("Location Timeout: Falling back to Map Center");
        // Default to Mumbai center so waiting text disappears gracefully.
        updateLocationState(19.0760, 72.8777);
        Alert.alert(t.locationEstimateTitle, t.locationEstimateMessage);
      }
    }, 5000);

    // 3. CONTINUOUS WATCH (High Accuracy)
    watchId.current = Geolocation.watchPosition(
      (position) => {
        updateLocationState(position.coords.latitude, position.coords.longitude);
      },
      (error) => {
        console.log('Watch Position Error:', error);
      },
      {
        enableHighAccuracy: true,
        distanceFilter: 10,
        interval: 5000,
        fastestInterval: 2000
      }
    );
  };

  // --- FEATURES ---

  /*
  const toggleTorch = async () => {
    // Explicit permission check just in case
    if (Platform.OS === 'android') {
      const hasPerm = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA);
      if (!hasPerm) {
        Alert.alert("İzin Gerekli", "Fener için kamera izni gerekiyor.");
        return;
      }
    }

    try {
      const newState = !isTorchOn;
      await Torch.switchState(newState);
      setIsTorchOn(newState);
    } catch (e: any) {
      console.warn('Torch Error:', e);
      setIsTorchOn(false);
      Alert.alert("GÜNCEL SÜRÜM", "Hata Detayı: " + e.message);
    }
  };
  */

  // --- NEW FLASHLIGHT IMPLEMENTATION ---
  const { Flashlight } = NativeModules;

  const toggleTorch = () => {
    try {
      if (!isTorchOn) {
        Flashlight.turnOn();
        setIsTorchOn(true);
        lightTapFeedback();
      } else {
        Flashlight.turnOff();
        setIsTorchOn(false);
        lightTapFeedback();
      }
    } catch (e: any) {
      Alert.alert(t.torchErrorTitle, t.torchErrorMessage + e.message);
      setIsTorchOn(false);
    }
  };

  const toggleSiren = () => {
    if (!sirenSound) {
      Alert.alert(t.saveErrorTitle, t.sirenLoadError);
      return;
    }
    try {
      if (isSirenOn) {
        sirenSound.stop();
        setIsSirenOn(false);
        lightTapFeedback();
      } else {
        setIsSirenOn(true);
        lightTapFeedback();
        sirenSound.play((success) => {
          if (!success) {
            Alert.alert(t.saveErrorTitle, t.sirenPlayError);
            setIsSirenOn(false);
          }
        });
      }
    } catch (err) {
      Alert.alert(t.saveErrorTitle, t.sirenModuleError);
      console.warn(err);
      setIsSirenOn(false);
    }
  };

  const startRadar = () => {
    if (isScanning) {
      bleManager.stopDeviceScan();
      setIsScanning(false);
      lightTapFeedback();
      return;
    }
    setIsScanning(true);
    setFoundDevices(0);
    lightTapFeedback();
    bleManager.startDeviceScan(null, null, (error, device) => {
      if (device) setFoundDevices(prev => prev + 1);
    });
    setTimeout(() => {
      bleManager.stopDeviceScan();
      setIsScanning(false);
      Alert.alert(t.scanDoneTitle, t.scanDoneMessage.replace('{count}', String(foundDevices)));
    }, 15000);
  };

  const sendSmsFallback = () => {
    if (!userLocation) {
      Alert.alert(t.waitingLocationTitle, t.waitingLocationMessage);
      return;
    }
    const mapLink = `https://maps.google.com/?q=${userLocation.latitude},${userLocation.longitude}`;
    const timestamp = new Date().toISOString();
    const message = `${t.smsMessage}${mapLink}\n${t.timestampLabel}: ${timestamp}`;

    // NATIVE LINKING (Robust)
    const url = `sms:?body=${encodeURIComponent(message)}`;

    Linking.canOpenURL(url).then(supported => {
      if (!supported) {
        Alert.alert(t.saveErrorTitle, t.smsAppError);
      } else {
        return Linking.openURL(url);
      }
    }).catch(err => console.error('An error occurred', err));
  };

  const triggerSos = async () => {
    console.log('[SOS] triggerSos pressed');
    if (!userLocation) {
      console.log('[SOS] blocked: no userLocation');
      Alert.alert(t.waitingLocationTitle, t.waitingLocationMessage);
      return;
    }

    setIsSosPreparing(true);
    setMeshStatus('preparing');
    try {
      console.log('[SOS] checking bluetooth readiness');
      let isBluetoothReady = await meshService.ensureBluetoothReady();
      if (!isBluetoothReady) {
        // Some phones toggle Bluetooth but report the new state with delay.
        const stateAfterPrompt = await meshService.getBluetoothState();
        console.log('[SOS] bluetooth state after prompt', stateAfterPrompt);
        isBluetoothReady = stateAfterPrompt === 'on';
      }
      if (!isBluetoothReady) {
        console.log('[SOS] bluetooth still not ready');
        Alert.alert(t.sosUnavailableTitle, t.bluetoothEnablePrompt);
        sendSmsFallback();
        setMeshStatus('failed');
        return;
      }

      console.log('[SOS] starting mesh + sending packet');
      await meshService.start();
      await meshService.sendSos(userLocation.latitude, userLocation.longitude, 4);
      console.log('[SOS] send success');
      setMeshStatus('broadcasting');
      lightTapFeedback();
    } catch (error) {
      console.warn('[SOS] Failed to broadcast via mesh', error);
      Alert.alert(t.sosUnavailableTitle, t.sosUnavailableMessage);
      sendSmsFallback();
      setMeshStatus('failed');
    } finally {
      console.log('[SOS] triggerSos finished');
      setIsSosPreparing(false);
    }
  };

  // --- IDENTITY LOGIC ---
  const loadProfile = async () => {
    try {
      const savedName = await AsyncStorage.getItem('name');
      const savedBlood = await AsyncStorage.getItem('bloodType');
      const savedPhone = await AsyncStorage.getItem('emergencyPhone');
      const savedNotes = await AsyncStorage.getItem('notes');

      if (savedName || savedBlood) {
        if (savedName) setName(savedName);
        if (savedBlood) setBloodType(savedBlood);
        if (savedPhone) setEmergencyPhone(savedPhone);
        if (savedNotes) setNotes(savedNotes);
        setIsSaved(true);
      }
    } catch (e) {
      console.log('Failed to load profile', e);
    }
  };

  const saveProfile = async () => {
    try {
      await AsyncStorage.setItem('name', name);
      await AsyncStorage.setItem('bloodType', bloodType);
      await AsyncStorage.setItem('emergencyPhone', emergencyPhone);
      await AsyncStorage.setItem('notes', notes);
      setIsSaved(true);
      lightTapFeedback();
      Alert.alert(t.saveSuccessTitle, t.saveSuccessMessage);
    } catch {
      Alert.alert(t.saveErrorTitle, t.saveErrorMessage);
    }
  };

  const sosLabel = isSosPreparing
    ? t.sosButtonPreparing
    : meshStatus === 'broadcasting'
      ? t.sosButtonBroadcasting
      : meshStatus === 'failed'
        ? t.sosButtonFailed
        : t.sosButtonIdle;

  const canSendSos = !!userLocation && !isSosPreparing;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.logoBadge}>
            <Text style={styles.logoGlyph}>◎</Text>
          </View>
          <View style={styles.headerTitles}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {t.appTitle}
            </Text>
            <Text style={styles.headerSubtitle}>{t.headerSubtitle}</Text>
          </View>
        </View>
        <TouchableOpacity
          style={styles.languagePill}
          onPress={() => setLanguagePickerVisible(true)}
          accessibilityRole="button"
          accessibilityLabel={t.languagePickerTitle}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={styles.languagePillText} numberOfLines={1} adjustsFontSizeToFit>
            {languagePillFor(language)}
          </Text>
        </TouchableOpacity>
        <View style={styles.headerAccentBar} pointerEvents="none" />
      </View>

      <View style={styles.mapSection}>
        <Suspense
          fallback={
            <View style={[styles.map, styles.mapLazyFallback]}>
              <ActivityIndicator size="large" />
            </View>
          }
        >
          <OsmMapView
            style={styles.map}
            mapsOffline={mapsOffline}
            offlineMapLabel={mapsOffline ? t.offlineMapModeLabel : undefined}
            center={{ latitude: region.latitude, longitude: region.longitude }}
            longitudeDelta={region.longitudeDelta}
            assemblyPoints={ASSEMBLY_POINTS}
            nearestPointId={nearestPoint?.id ?? null}
            userLocation={userLocation}
            routeCoords={
              userLocation && nearestPoint
                ? [
                    userLocation,
                    { latitude: nearestPoint.lat, longitude: nearestPoint.long },
                  ]
                : null
            }
          />
        </Suspense>

        <View style={styles.infoOverlay} accessibilityLiveRegion="polite">
          {nearestPoint ? (
            <>
              <Text style={styles.overlayEyebrow}>{t.nearest}</Text>
              <Text style={styles.overlayTitle} numberOfLines={2}>
                {nearestPoint.title}
              </Text>
              <View style={styles.overlayDistanceRow}>
                <Text style={styles.overlayDistance}>
                  {t.distanceLabel}: {nearestPoint.distance} km
                </Text>
              </View>
              <Text style={styles.overlayPathHint}>{t.shortestPathHint}</Text>
              <View style={styles.overlayDivider} />
              <View style={styles.overlaySosRow}>
                <Text style={styles.overlaySosLabel}>SOS</Text>
                <View style={styles.overlayCountPill}>
                  <Text style={styles.overlayCountPillText}>{receivedSosCount}</Text>
                </View>
                {lastReceivedSos ? (
                  <Text style={styles.overlayHopsText}>
                    {' '}
                    · {lastReceivedSos.hops} {t.hopsLabel}
                  </Text>
                ) : null}
              </View>
            </>
          ) : (
            <View style={styles.overlayWaiting}>
              <ActivityIndicator color={palette.amberBright} size="small" />
              <View style={styles.overlayWaitingTextCol}>
                <Text style={styles.overlayWaitingText}>{t.waitingLocation}</Text>
                <Text style={styles.overlayWaitingHelper}>{t.mapWaitingHelper}</Text>
              </View>
            </View>
          )}
        </View>
      </View>

      <View
        style={[
          styles.toolsSection,
          { paddingBottom: Math.max(insets.bottom, 14) },
        ]}
      >
        <Text style={styles.toolsSectionLabel}>{t.toolsSectionLabel}</Text>
        <Text style={styles.toolsHintText}>{t.toolsHint}</Text>
        <View style={styles.gridRow}>
          <TouchableOpacity
            style={[styles.toolTile, isTorchOn ? styles.toolTileTorchOn : styles.toolTileNeutral]}
            onPress={toggleTorch}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={isTorchOn ? t.torchOn : t.torchOff}
          >
            <View
              style={[
                styles.toolIconRing,
                isTorchOn ? styles.toolIconRingLight : styles.toolIconRingMuted,
              ]}
            >
              <Text style={styles.toolIcon}>🔦</Text>
            </View>
            <Text style={[styles.toolLabel, isTorchOn && styles.toolLabelOnLight]}>
              {isTorchOn ? t.torchOn : t.torchOff}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolTile, isSirenOn ? styles.toolTileSiren : styles.toolTileNeutral]}
            onPress={toggleSiren}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={isSirenOn ? t.sirenOn : t.sirenOff}
          >
            <View
              style={[
                styles.toolIconRing,
                isSirenOn ? styles.toolIconRingLight : styles.toolIconRingMuted,
              ]}
            >
              <Text style={styles.toolIcon}>📢</Text>
            </View>
            <Text style={[styles.toolLabel, isSirenOn && styles.toolLabelOnColor]}>
              {isSirenOn ? t.sirenOn : t.sirenOff}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.gridRow}>
          <TouchableOpacity
            style={[styles.toolTile, isScanning ? styles.toolTileRadar : styles.toolTileNeutral]}
            onPress={startRadar}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={isScanning ? t.scanning : t.radar}
          >
            <View
              style={[
                styles.toolIconRing,
                isScanning ? styles.toolIconRingLight : styles.toolIconRingMuted,
              ]}
            >
              {isScanning ? (
                <ActivityIndicator color={palette.text} size="small" />
              ) : (
                <Text style={styles.toolIcon}>📡</Text>
              )}
            </View>
            <Text style={[styles.toolLabel, isScanning && styles.toolLabelOnColor]}>
              {isScanning ? t.scanning : t.radar}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.toolTile,
              styles.toolTileSos,
              !canSendSos && styles.toolTileSosDisabled,
            ]}
            onPress={triggerSos}
            disabled={!canSendSos}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={sosLabel}
            {...(!userLocation ? { accessibilityHint: t.sosNeedsGpsHint } : {})}
            accessibilityState={{ disabled: !canSendSos }}
          >
            <View style={[styles.toolIconRing, styles.toolIconRingLight]}>
              <Text style={styles.toolIcon}>🆘</Text>
            </View>
            <Text style={[styles.toolLabel, styles.toolLabelOnColor]}>{sosLabel}</Text>
          </TouchableOpacity>
        </View>

        {!userLocation ? (
          <View style={styles.sosHintRow}>
            <View style={styles.sosHintSpacer} />
            <View style={styles.sosHintCol}>
              <Text style={styles.sosGpsHintText} numberOfLines={2}>
                {t.sosNeedsGpsHint}
              </Text>
            </View>
          </View>
        ) : null}

        <TouchableOpacity
          style={styles.identityRow}
          onPress={() => setIsProfileOpen(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t.identity}
          accessibilityHint={isSaved ? t.editInfo : t.enterInfo}
        >
          <View style={styles.identityIconWrap}>
            <Text style={styles.identityIcon}>🪪</Text>
          </View>
          <View style={styles.identityTextBlock}>
            <Text style={styles.identityTitle}>{t.identity}</Text>
            <Text style={styles.identityHint}>
              {isSaved ? t.editInfo : t.enterInfo}
            </Text>
          </View>
          <Text style={styles.identityChevron}>›</Text>
        </TouchableOpacity>
      </View>

      <Modal visible={isProfileOpen} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalRoot} edges={['top', 'left', 'right', 'bottom']}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalEyebrow}>{t.identity}</Text>
              <Text style={styles.modalTitle}>{t.identityCardTitle}</Text>
            </View>
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setIsProfileOpen(false)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel={t.close}
            >
              <Text style={styles.modalCloseText}>✕</Text>
            </TouchableOpacity>
          </View>

          <KeyboardAvoidingView
            style={styles.modalKeyboard}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
          >
            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
            >
              {isSaved && (
                <View style={styles.idCard}>
                  <Text style={styles.idCardBadge}>{t.savedCardTitle}</Text>
                  <View style={styles.idRow}>
                    <View style={styles.idCol}>
                      <Text style={styles.idLabel}>{t.fullName}</Text>
                      <Text style={styles.idValue}>{name || t.notProvided}</Text>
                    </View>
                    <View style={styles.idBloodCol}>
                      <Text style={styles.idLabel}>{t.bloodType}</Text>
                      <Text style={styles.idValueBig}>{bloodType || '—'}</Text>
                    </View>
                  </View>
                  <Text style={styles.idLabel}>{t.emergencyNo}</Text>
                  <Text style={styles.idValue}>{emergencyPhone || '—'}</Text>
                  <Text style={styles.idLabel}>{t.notesIllnesses}</Text>
                  <Text style={styles.idValueSmall}>{notes || t.none}</Text>
                </View>
              )}

              <Text style={styles.sectionTitle}>{isSaved ? t.editInfo : t.enterInfo}</Text>

              <Text style={styles.inputLabel}>{t.nameSurname}</Text>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder={t.namePlaceholder}
                placeholderTextColor={palette.textMuted}
                autoCapitalize="words"
                autoCorrect={false}
                returnKeyType="next"
                blurOnSubmit={false}
              />

              <Text style={styles.inputLabel}>{t.bloodTypeInput}</Text>
              <TextInput
                style={styles.input}
                value={bloodType}
                onChangeText={setBloodType}
                placeholder={t.bloodPlaceholder}
                placeholderTextColor={palette.textMuted}
                autoCapitalize="characters"
                autoCorrect={false}
                returnKeyType="next"
                blurOnSubmit={false}
              />

              <Text style={styles.inputLabel}>{t.emergencyPhoneInput}</Text>
              <TextInput
                style={styles.input}
                value={emergencyPhone}
                onChangeText={setEmergencyPhone}
                placeholder="0555…"
                keyboardType="phone-pad"
                placeholderTextColor={palette.textMuted}
                returnKeyType="next"
                blurOnSubmit={false}
              />

              <Text style={styles.inputLabel}>{t.medicalNotes}</Text>
              <TextInput
                style={[styles.input, styles.inputMultiline]}
                value={notes}
                onChangeText={setNotes}
                placeholder={t.medicalPlaceholder}
                multiline
                placeholderTextColor={palette.textMuted}
                textAlignVertical="top"
                returnKeyType="default"
              />

              <TouchableOpacity style={styles.saveButton} onPress={saveProfile} activeOpacity={0.9}>
                <Text style={styles.saveButtonText}>{t.save}</Text>
              </TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      <Modal
        visible={languagePickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setLanguagePickerVisible(false)}
      >
        <View style={styles.langModalWrap}>
          <Pressable
            style={styles.langModalDim}
            onPress={() => setLanguagePickerVisible(false)}
            accessibilityRole="button"
            accessibilityLabel={t.close}
          />
          <SafeAreaView style={styles.langModalSheet} edges={['bottom']}>
            <View style={styles.langSheetHandle} />
            <Text style={styles.langModalTitle}>{t.languagePickerTitle}</Text>
            <ScrollView
              style={styles.langScroll}
              bounces={false}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.code}
                  style={[styles.langRow, language === opt.code && styles.langRowSelected]}
                  onPress={() => chooseLanguage(opt.code)}
                  activeOpacity={0.88}
                  accessibilityRole="button"
                  accessibilityState={{ selected: language === opt.code }}
                >
                  <View style={styles.langRowTexts}>
                    <Text style={styles.langRowNative}>{opt.labelNative}</Text>
                    <Text style={styles.langRowEn}>{opt.labelEn}</Text>
                  </View>
                  {language === opt.code ? (
                    <Text style={styles.langCheck}>✓</Text>
                  ) : null}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.bg,
  },

  header: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: palette.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.22,
        shadowRadius: 10,
      },
      android: { elevation: 4 },
    }),
  },
  headerAccentBar: {
    position: 'absolute',
    bottom: 0,
    left: '18%',
    right: '18%',
    height: 2,
    borderRadius: 2,
    backgroundColor: palette.amber,
    opacity: 0.45,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 12,
  },
  logoBadge: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: palette.amberDim,
    borderWidth: 1,
    borderColor: 'rgba(232, 178, 74, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: palette.amber,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.35,
        shadowRadius: 8,
      },
      android: { elevation: 3 },
    }),
  },
  logoGlyph: {
    color: palette.amber,
    fontSize: 20,
    fontWeight: '700',
  },
  headerTitles: {
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    color: palette.text,
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: 0.15,
  },
  headerSubtitle: {
    color: palette.textMuted,
    fontSize: 13,
    marginTop: 4,
    lineHeight: 19,
  },
  languagePill: {
    backgroundColor: palette.surface3,
    paddingVertical: 9,
    paddingHorizontal: 11,
    minWidth: 44,
    maxWidth: 72,
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.borderSoft,
  },
  languagePillText: {
    color: palette.amber,
    fontWeight: '700',
    fontSize: 13,
    letterSpacing: 0.4,
    maxWidth: 64,
    textAlign: 'center',
  },

  langModalWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  langModalDim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: palette.scrim,
  },
  langModalSheet: {
    backgroundColor: palette.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderTopColor: palette.borderSoft,
    paddingTop: 6,
    paddingBottom: 4,
    maxHeight: 500,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -8 },
        shadowOpacity: 0.35,
        shadowRadius: 16,
      },
      android: { elevation: 24 },
    }),
  },
  langSheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.border,
    marginBottom: 10,
    opacity: 0.85,
  },
  langModalTitle: {
    color: palette.text,
    fontSize: 18,
    fontWeight: '700',
    paddingHorizontal: 22,
    paddingBottom: 8,
    letterSpacing: 0.2,
  },
  langScroll: {
    maxHeight: 400,
  },
  langRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
    paddingHorizontal: 22,
    marginHorizontal: 10,
    marginBottom: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  langRowSelected: {
    backgroundColor: palette.amberDim,
    borderColor: 'rgba(232, 178, 74, 0.28)',
  },
  langRowTexts: {
    flex: 1,
    paddingRight: 12,
  },
  langRowNative: {
    color: palette.text,
    fontSize: 17,
    fontWeight: '600',
    writingDirection: 'ltr',
  },
  langRowEn: {
    color: palette.textMuted,
    fontSize: 13,
    marginTop: 3,
  },
  langCheck: {
    color: palette.amber,
    fontSize: 20,
    fontWeight: '700',
  },

  mapSection: {
    flex: 1,
    minHeight: 220,
  },
  map: { ...StyleSheet.absoluteFillObject },

  mapLazyFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#e8eaed',
  },

  infoOverlay: {
    position: 'absolute',
    top: 16,
    left: 14,
    right: 14,
    maxWidth: 420,
    alignSelf: 'center',
    backgroundColor: palette.mapOverlay,
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(232, 178, 74, 0.28)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 10,
  },
  overlayEyebrow: {
    color: palette.amber,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  overlayTitle: {
    color: palette.text,
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 24,
  },
  overlayDistanceRow: {
    marginTop: 8,
  },
  overlayDistance: {
    color: palette.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },
  overlayPathHint: {
    color: palette.textMuted,
    fontSize: 11,
    fontWeight: '500',
    marginTop: 8,
    lineHeight: 15,
    fontStyle: 'italic',
  },
  overlayDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.border,
    marginVertical: 12,
  },
  overlaySosRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  overlaySosLabel: {
    color: palette.textMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    marginRight: 8,
  },
  overlayCountPill: {
    backgroundColor: palette.amberDim,
    borderWidth: 1,
    borderColor: 'rgba(232, 178, 74, 0.35)',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
  },
  overlayCountPillText: {
    color: palette.amberBright,
    fontSize: 13,
    fontWeight: '800',
  },
  overlayHopsText: {
    color: palette.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
  overlayWaiting: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 2,
  },
  overlayWaitingTextCol: {
    flex: 1,
    marginLeft: 12,
  },
  overlayWaitingText: {
    color: palette.text,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  overlayWaitingHelper: {
    color: palette.textMuted,
    fontSize: 12,
    marginTop: 6,
    lineHeight: 17,
  },

  toolsSection: {
    backgroundColor: palette.surface,
    paddingHorizontal: 18,
    paddingTop: 18,
    marginTop: -14,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderTopColor: palette.borderSoft,
    zIndex: 4,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -6 },
        shadowOpacity: 0.28,
        shadowRadius: 14,
      },
      android: { elevation: 12 },
    }),
  },
  toolsSectionLabel: {
    color: palette.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 6,
    opacity: 0.95,
  },
  toolsHintText: {
    color: palette.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 14,
    opacity: 0.92,
  },
  gridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 11,
  },
  toolTile: {
    width: '48%',
    minHeight: 112,
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.22,
        shadowRadius: 8,
      },
      android: { elevation: 3 },
    }),
  },
  toolTileNeutral: {
    backgroundColor: palette.surface2,
    borderColor: palette.border,
  },
  toolTileTorchOn: {
    backgroundColor: palette.amber,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  toolTileSiren: {
    backgroundColor: palette.red,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  toolTileRadar: {
    backgroundColor: palette.blue,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  toolTileSos: {
    backgroundColor: palette.green,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  toolTileSosDisabled: {
    opacity: 0.42,
  },
  toolIconRing: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  toolIconRingMuted: {
    backgroundColor: palette.iconPlate,
    borderWidth: 1,
    borderColor: palette.borderSoft,
  },
  toolIconRingLight: {
    backgroundColor: palette.iconPlateActive,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  toolIcon: {
    fontSize: 26,
  },
  toolLabel: {
    color: palette.text,
    fontWeight: '700',
    fontSize: 12,
    textAlign: 'center',
    letterSpacing: 0.35,
    lineHeight: 16,
    maxWidth: '100%',
  },
  toolLabelOnLight: {
    color: '#1a1204',
  },
  toolLabelOnColor: {
    color: '#0d0d12',
  },

  sosHintRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sosHintSpacer: {
    width: '48%',
  },
  sosHintCol: {
    width: '48%',
    paddingLeft: 2,
  },
  sosGpsHintText: {
    color: palette.amberBright,
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 15,
    textAlign: 'center',
  },

  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.surface2,
    borderRadius: 18,
    paddingVertical: 15,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: palette.border,
    borderLeftWidth: 3,
    borderLeftColor: palette.amber,
    marginTop: 4,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 6,
      },
      android: { elevation: 2 },
    }),
  },
  identityIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: palette.iconPlate,
    borderWidth: 1,
    borderColor: palette.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  identityIcon: {
    fontSize: 24,
  },
  identityTextBlock: {
    flex: 1,
  },
  identityTitle: {
    color: palette.text,
    fontSize: 16,
    fontWeight: '700',
  },
  identityHint: {
    color: palette.textMuted,
    fontSize: 13,
    marginTop: 2,
  },
  identityChevron: {
    color: palette.textMuted,
    fontSize: 22,
    fontWeight: '300',
  },

  modalRoot: {
    flex: 1,
    backgroundColor: palette.bg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.borderSoft,
  },
  modalEyebrow: {
    color: palette.textMuted,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  modalTitle: {
    color: palette.text,
    fontSize: 20,
    fontWeight: '700',
    maxWidth: 280,
  },
  modalCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: palette.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: palette.borderSoft,
  },
  modalCloseText: {
    color: palette.textSecondary,
    fontSize: 18,
    fontWeight: '500',
  },
  modalKeyboard: {
    flex: 1,
  },
  modalScroll: {
    flex: 1,
  },
  modalScrollContent: {
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 36,
  },

  idCard: {
    backgroundColor: '#3a1518',
    borderRadius: 18,
    padding: 20,
    marginBottom: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 122, 122, 0.32)',
  },
  idCardBadge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(0,0,0,0.25)',
    color: palette.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 14,
    textTransform: 'uppercase',
  },
  idRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  idCol: {
    flex: 1,
  },
  idBloodCol: {
    alignItems: 'flex-end',
    minWidth: 72,
  },
  idLabel: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  idValue: {
    color: palette.text,
    fontSize: 17,
    fontWeight: '600',
    marginBottom: 12,
  },
  idValueBig: {
    color: palette.amber,
    fontSize: 36,
    fontWeight: '800',
    lineHeight: 40,
  },
  idValueSmall: {
    color: palette.text,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
  },

  sectionTitle: {
    color: palette.text,
    fontSize: 18,
    fontWeight: '700',
    marginTop: 4,
    marginBottom: 14,
  },
  inputLabel: {
    color: palette.textSecondary,
    marginTop: 4,
    marginBottom: 8,
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    backgroundColor: palette.surface2,
    color: palette.text,
    paddingVertical: 15,
    paddingHorizontal: 17,
    borderRadius: 16,
    fontSize: 16,
    borderWidth: 1,
    borderColor: palette.borderSoft,
  },
  inputMultiline: {
    minHeight: 100,
    paddingTop: 14,
  },
  saveButton: {
    backgroundColor: palette.green,
    paddingVertical: 17,
    borderRadius: 16,
    marginTop: 30,
    alignItems: 'center',
    shadowColor: palette.green,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 5,
  },
  saveButtonText: {
    color: '#06281f',
    fontWeight: '800',
    fontSize: 16,
    letterSpacing: 0.4,
  },
});

export default App;
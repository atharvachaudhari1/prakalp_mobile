import React, { useEffect, useState, useRef } from 'react';
import {
  SafeAreaView,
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
} from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, Polyline } from 'react-native-maps';
import { BleManager } from 'react-native-ble-plx';
import Geolocation from '@react-native-community/geolocation';
import Sound from 'react-native-sound';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { meshService } from './src/mesh/service';
import { MeshStatusEvent, SosPacket } from './src/mesh/types';

const bleManager = new BleManager();

// Setup Sound
Sound.setCategory('Playback');

const TRANSLATIONS = {
  en: {
    permissionErrorTitle: 'Permission Error',
    permissionErrorMessage: 'Location permission was not granted.',
    locationEstimateTitle: 'Location Estimate',
    locationEstimateMessage: 'GPS signal is weak. Showing Mumbai disaster control center.',
    torchErrorTitle: 'Error',
    torchErrorMessage: 'Flashlight error: ',
    sirenLoadError: 'Siren sound could not be loaded (file may be missing).',
    sirenPlayError: 'An error occurred while playing the siren.',
    sirenModuleError: 'Siren module error.',
    scanDoneTitle: 'Scan Complete',
    scanDoneMessage: 'Detected {count} signals nearby.',
    waitingLocationTitle: 'Waiting for Location',
    waitingLocationMessage: 'Please wait until the blue location dot appears.',
    smsAppError: 'SMS app not found.',
    smsMessage: 'EMERGENCY! I AM SAFE. My location: ',
    saveSuccessTitle: 'Saved',
    saveSuccessMessage: 'Your identity details have been saved.',
    saveErrorTitle: 'Error',
    saveErrorMessage: 'Something went wrong while saving.',
    appTitle: '[Yanki] - Disaster Assistant',
    nearest: 'Nearest',
    waitingLocation: 'Waiting for location...',
    torchOn: 'ON',
    torchOff: 'FLASHLIGHT',
    sirenOn: 'PLAYING',
    sirenOff: 'SIREN',
    scanning: 'SCANNING...',
    radar: 'RADAR',
    sendSms: 'SEND SMS',
    sosButtonIdle: 'SOS MESH',
    sosButtonPreparing: 'SOS PREPARING',
    sosButtonBroadcasting: 'SOS SENT',
    sosButtonFailed: 'SOS FAILED',
    bluetoothEnablePrompt: 'Please enable Bluetooth to broadcast SOS.',
    sosUnavailableTitle: 'Mesh Unavailable',
    sosUnavailableMessage: 'Bluetooth mesh is unavailable. Opening SMS fallback.',
    receivedSosTitle: 'SOS RECEIVED',
    receivedSosMessage: 'Distress signal relayed from nearby network.',
    timestampLabel: 'Timestamp',
    identity: 'IDENTITY',
    identityCardTitle: 'DISASTER ID CARD',
    close: 'CLOSE',
    savedCardTitle: 'EMERGENCY INFO CARD',
    fullName: 'FULL NAME',
    notProvided: 'Not provided',
    bloodType: 'BLOOD TYPE',
    emergencyNo: 'EMERGENCY NO',
    notesIllnesses: 'NOTES / ILLNESSES',
    none: 'None',
    editInfo: 'Edit Information',
    enterInfo: 'Enter Your Information',
    nameSurname: 'Full Name',
    namePlaceholder: 'Ex: John Doe',
    bloodTypeInput: 'Blood Type',
    bloodPlaceholder: 'Ex: O Rh+',
    emergencyPhoneInput: 'Emergency Phone Number (Relative)',
    medicalNotes: 'Medical Notes / Allergies',
    medicalPlaceholder: 'Diabetes, Drug allergy, etc.',
    save: 'SAVE',
    nearestTag: ' (NEAREST)',
    distanceLabel: 'Distance',
    safeArea: 'Emergency Point',
    shortestPathHint: 'Shortest path to nearest point is shown in gold.',
  },
} as const;

// Mumbai emergency points: open grounds, fire stations, shelters, and DMU.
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

function App(): React.JSX.Element {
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

  const [region, setRegion] = useState({
    latitude: 19.0760,
    longitude: 72.8777,
    latitudeDelta: 0.0922,
    longitudeDelta: 0.0421,
  });

  const watchId = useRef<number | null>(null);
  const locationFound = useRef(false);
  const t = TRANSLATIONS.en;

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
      } else {
        Flashlight.turnOff();
        setIsTorchOn(false);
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
      } else {
        sirenSound.play((success) => {
          if (!success) {
            Alert.alert(t.saveErrorTitle, t.sirenPlayError);
            setIsSirenOn(false);
          }
        });
        setIsSirenOn(true);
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
      return;
    }
    setIsScanning(true);
    setFoundDevices(0);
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
      Alert.alert(t.saveSuccessTitle, t.saveSuccessMessage);
    } catch {
      Alert.alert(t.saveErrorTitle, t.saveErrorMessage);
    }
  };

  return (
    <SafeAreaView style={styles.container}>

      {/* HEADER */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.logoBadge}>
            <Text style={styles.logoPin}>📍</Text>
            <Text style={styles.logoText}>Y</Text>
          </View>
          <Text style={styles.headerTitle}>{t.appTitle}</Text>
        </View>
      </View>

      {/* MAP SECTION */}
      <View style={styles.mapSection}>
        <MapView
          provider={PROVIDER_GOOGLE}
          style={styles.map}
          region={region}
          showsUserLocation={true}
          showsMyLocationButton={true}
        >
          {ASSEMBLY_POINTS.map((p) => {
            const isNearest = nearestPoint && nearestPoint.id === p.id;
            return (
              <Marker
                key={p.id}
                coordinate={{ latitude: p.lat, longitude: p.long }}
                title={p.title + (isNearest ? t.nearestTag : '')}
                description={isNearest ? `${t.distanceLabel}: ${nearestPoint.distance} km` : t.safeArea}
                pinColor={isNearest ? "orange" : "red"}
              />
            );
          })}
          {userLocation && nearestPoint && (
            <Polyline
              coordinates={[
                userLocation,
                { latitude: nearestPoint.lat, longitude: nearestPoint.long }
              ]}
              strokeColor="#FFD700"
              strokeWidth={4}
              lineDashPattern={[10, 5]}
            />
          )}
        </MapView>

        {/* INFO OVERLAY */}
        <View style={styles.infoOverlay}>
          <Text style={styles.infoText}>
            {nearestPoint
              ? `📍 ${t.nearest}: ${nearestPoint.title} \n (${nearestPoint.distance} km)\n${t.shortestPathHint}\n📶 SOS: ${receivedSosCount}${lastReceivedSos ? ` | ${lastReceivedSos.hops} hops` : ''}`
              : t.waitingLocation}
          </Text>
        </View>
      </View>

      {/* TOOLS GRID */}
      <View style={styles.gridContainer}>

        <TouchableOpacity
          style={[styles.gridButton, isTorchOn ? styles.activeBtn : styles.inactiveBtn]}
          onPress={toggleTorch}
        >
          <Text style={styles.btnEmoji}>🔦</Text>
          <Text style={styles.btnLabel}>{isTorchOn ? t.torchOn : t.torchOff}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.gridButton, isSirenOn ? styles.alarmBtn : styles.inactiveBtn]}
          onPress={toggleSiren}
        >
          <Text style={styles.btnEmoji}>📢</Text>
          <Text style={styles.btnLabel}>{isSirenOn ? t.sirenOn : t.sirenOff}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.gridButton, isScanning ? styles.scanningBtn : styles.inactiveBtn]}
          onPress={startRadar}
        >
          {isScanning
            ? <ActivityIndicator color="white" />
            : <Text style={styles.btnEmoji}>📡</Text>
          }
          <Text style={styles.btnLabel}>{isScanning ? t.scanning : t.radar}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.gridButton, styles.smsBtn]}
          onPress={triggerSos}
        >
          <Text style={styles.btnEmoji}>💬</Text>
          <Text style={styles.btnLabel}>
            {isSosPreparing
              ? t.sosButtonPreparing
              : meshStatus === 'broadcasting'
                ? t.sosButtonBroadcasting
                : meshStatus === 'failed'
                  ? t.sosButtonFailed
                  : t.sosButtonIdle}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.gridButton, styles.identityBtn]}
          onPress={() => setIsProfileOpen(true)}
        >
          <Text style={styles.btnEmoji}>🪪</Text>
          <Text style={styles.btnLabel}>{t.identity}</Text>
        </TouchableOpacity>

      </View>

      {/* IDENTITY MODAL */}
      <Modal
        visible={isProfileOpen}
        animationType="slide"
        presentationStyle="pageSheet"
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{t.identityCardTitle}</Text>
            <TouchableOpacity onPress={() => setIsProfileOpen(false)}>
              <Text style={styles.closeText}>{t.close}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalBody}>

            {/* READ ONLY CARD (IF SAVED) */}
            {isSaved && (
              <View style={styles.idCard}>
                <Text style={styles.idCardTitle}>{t.savedCardTitle}</Text>
                <View style={styles.idRow}>
                  <View>
                    <Text style={styles.idLabel}>{t.fullName}</Text>
                    <Text style={styles.idValue}>{name || t.notProvided}</Text>
                  </View>
                  <View>
                    <Text style={styles.idLabel}>{t.bloodType}</Text>
                    <Text style={styles.idValueBig}>{bloodType || "-"}</Text>
                  </View>
                </View>
                <Text style={styles.idLabel}>{t.emergencyNo}</Text>
                <Text style={styles.idValue}>{emergencyPhone || "-"}</Text>

                <Text style={styles.idLabel}>{t.notesIllnesses}</Text>
                <Text style={styles.idValue}>{notes || t.none}</Text>
              </View>
            )}

            <Text style={styles.sectionTitle}>{isSaved ? t.editInfo : t.enterInfo}</Text>

            <Text style={styles.inputLabel}>{t.nameSurname}</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder={t.namePlaceholder}
              placeholderTextColor="#666"
            />

            <Text style={styles.inputLabel}>{t.bloodTypeInput}</Text>
            <TextInput
              style={styles.input}
              value={bloodType}
              onChangeText={setBloodType}
              placeholder={t.bloodPlaceholder}
              placeholderTextColor="#666"
            />

            <Text style={styles.inputLabel}>{t.emergencyPhoneInput}</Text>
            <TextInput
              style={styles.input}
              value={emergencyPhone}
              onChangeText={setEmergencyPhone}
              placeholder="0555..."
              keyboardType="phone-pad"
              placeholderTextColor="#666"
            />

            <Text style={styles.inputLabel}>{t.medicalNotes}</Text>
            <TextInput
              style={[styles.input, { height: 80 }]}
              value={notes}
              onChangeText={setNotes}
              placeholder={t.medicalPlaceholder}
              multiline
              placeholderTextColor="#666"
            />

            <TouchableOpacity style={styles.saveButton} onPress={saveProfile}>
              <Text style={styles.saveButtonText}>{t.save}</Text>
            </TouchableOpacity>

          </ScrollView>
        </SafeAreaView>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },

  header: {
    backgroundColor: '#1c1c1e',
    padding: 15,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#333',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#2a2a2c',
    borderWidth: 1,
    borderColor: '#FFD700',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    position: 'relative',
  },
  logoPin: {
    position: 'absolute',
    top: -8,
    left: -6,
    fontSize: 11,
  },
  logoText: {
    color: '#FFD700',
    fontSize: 16,
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
  headerTitle: {
    color: '#FFD700',
    fontSize: 20,
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  languageButton: {
    position: 'absolute',
    right: 12,
    top: 12,
    backgroundColor: '#333',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  languageButtonText: {
    color: '#FFD700',
    fontWeight: 'bold',
    fontSize: 12,
  },

  mapSection: { flex: 2 },
  map: { ...StyleSheet.absoluteFillObject },

  infoOverlay: {
    position: 'absolute',
    top: 20,
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.7)',
    padding: 10,
    borderRadius: 10,
  },
  infoText: { color: '#FFD700', fontWeight: 'bold', textAlign: 'center' },

  gridContainer: {
    flex: 1,
    backgroundColor: '#1c1c1e',
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 10,
    justifyContent: 'space-between',
    alignContent: 'center',
  },
  gridButton: {
    width: '48%',
    height: '45%',
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
    elevation: 3,
  },

  inactiveBtn: { backgroundColor: '#333' },
  activeBtn: { backgroundColor: '#fff' },
  alarmBtn: { backgroundColor: '#FF3B30' },
  scanningBtn: { backgroundColor: '#32ADE6' },
  smsBtn: { backgroundColor: '#34C759' },
  identityBtn: { backgroundColor: '#FF9500', width: '100%', marginTop: 5 },

  btnEmoji: { fontSize: 32, marginBottom: 5 },
  btnLabel: {
    color: 'white',
    fontWeight: 'bold',
    fontSize: 14,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowRadius: 2,
  },

  // Modal Styles
  modalContainer: { flex: 1, backgroundColor: '#1c1c1e' },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#333',
  },
  modalTitle: { color: 'white', fontSize: 18, fontWeight: 'bold' },
  closeText: { color: '#FF3B30', fontSize: 16, fontWeight: 'bold' },
  modalBody: { padding: 20 },

  inputLabel: { color: '#888', marginTop: 15, marginBottom: 5, fontSize: 14 },
  input: {
    backgroundColor: '#333',
    color: 'white',
    padding: 15,
    borderRadius: 10,
    fontSize: 16,
  },
  saveButton: {
    backgroundColor: '#34C759',
    padding: 15,
    borderRadius: 10,
    marginTop: 30,
    marginBottom: 50,
    alignItems: 'center',
  },
  saveButtonText: { color: 'white', fontWeight: 'bold', fontSize: 16 },

  sectionTitle: { color: 'white', fontSize: 20, fontWeight: 'bold', marginTop: 20, marginBottom: 10 },

  // ID Card Styles
  idCard: {
    backgroundColor: '#FF3B30', // Red Emergency Card
    borderRadius: 15,
    padding: 20,
    marginBottom: 20,
  },
  idCardTitle: { color: 'rgba(255,255,255,0.8)', fontSize: 14, fontWeight: 'bold', marginBottom: 15, textAlign: 'right' },
  idRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 15 },
  idLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 12, marginBottom: 2 },
  idValue: { color: 'white', fontSize: 18, fontWeight: 'bold', marginBottom: 10 },
  idValueBig: { color: 'white', fontSize: 32, fontWeight: 'bold' },
});

export default App;
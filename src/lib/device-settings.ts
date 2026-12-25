import { Alert, Linking, Platform } from 'react-native';

export async function openDeviceSettings() {
  if (Platform.OS === 'web') {
    Alert.alert('Device settings', 'Manage browser permissions using your browser settings.');
    return;
  }
  try { await Linking.openSettings(); }
  catch { Alert.alert('Open Settings', 'Open your device Settings app, then choose OutNow Tickets.'); }
}

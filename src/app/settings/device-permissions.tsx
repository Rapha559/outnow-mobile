import { Camera } from 'expo-camera';
import { getMediaLibraryPermissionsAsync } from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { openDeviceSettings } from '@/lib/device-settings';
import { readNotificationPermission } from '@/lib/native-notifications';
import { permissionState, type DevicePermissionState } from '@/lib/native-permission-policy';
import { readLocationPermission } from '@/lib/user-location';

const labels: Record<DevicePermissionState, string> = {
  granted: 'Allowed', limited: 'Limited access', 'not-determined': 'Not requested',
  denied: 'Not allowed', blocked: 'Blocked in Settings', unavailable: 'Unavailable',
};
type Entry = { name: string; purpose: string; state: DevicePermissionState };
async function read<T extends Parameters<typeof permissionState>[0]>(get: () => Promise<T>): Promise<DevicePermissionState> {
  try { return permissionState(await get()); } catch { return 'unavailable'; }
}

export default function DevicePermissionsScreen() {
  const [entries,setEntries] = useState<Entry[] | null>(null);
  useFocusEffect(useCallback(()=>{
    let active=true;
    let generation=0;
    async function refresh(){
      const current=++generation;
      const [camera,photos,location,notifications]=await Promise.all([
        read(()=>Camera.getCameraPermissionsAsync()), read(()=>getMediaLibraryPermissionsAsync()),
        readLocationPermission(false), readNotificationPermission(),
      ]);
      if(active&&current===generation)setEntries([
        {name:'Camera',purpose:'Ticket QR scanning, only when the scanner is open.',state:camera},
        {name:'Photo library',purpose:'You choose the files you want to upload. Full library access is not required for the selected-file picker.',state:photos},
        {name:'Location',purpose:'Nearby events when you choose Near me, and organiser Tap to Pay connection.',state:location},
        {name:'Notifications',purpose:'Push delivery requires account preference and device permission; local reminders are optional.',state:notifications},
      ]);
    }
    void refresh();
    const listener=AppState.addEventListener('change',state=>{if(state==='active')void refresh();});
    return()=>{active=false;listener.remove();};
  },[]));

  return <SafeAreaView style={styles.screen}>
    <View style={styles.top}><Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={()=>router.back()}><Text style={styles.back}>‹</Text></Pressable><Text style={styles.heading}>Device permissions</Text><View style={{width:30}}/></View>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>Your device, your choice</Text>
      <Text style={styles.description}>Permission is requested only when you choose a feature that needs it. You can browse and manage tickets without enabling optional access.</Text>
      <View style={styles.card}>{entries?entries.map(entry=><View key={entry.name} style={styles.row}>
        <Text style={styles.name}>{entry.name}</Text><Text style={styles.state}>{labels[entry.state]}</Text><Text style={styles.description}>{entry.purpose}</Text>
      </View>):<Text style={styles.description}>Checking device permissions…</Text>}</View>
      <Text style={styles.description}>Face ID protects authorised merchant actions through the device biometric system. OutNow does not receive your facial or fingerprint template. Bluetooth and local-network access are reserved for supported Stripe reader features.</Text>
      <Text style={styles.description}>Microphone, background location and motion access are not required by OutNow's current features. For changes to marketing or personalisation, use Audience & privacy.</Text>
      <Pressable accessibilityRole="button" style={styles.primary} onPress={()=>void openDeviceSettings()}><Text style={styles.primaryText}>Open device settings</Text></Pressable>
      <Pressable accessibilityRole="button" style={styles.secondary} onPress={()=>router.push({pathname:'/settings/[section]',params:{section:'audience-privacy'}})}><Text style={styles.secondaryText}>Account privacy preferences</Text></Pressable>
    </ScrollView>
  </SafeAreaView>;
}

const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},top:{height:58,paddingHorizontal:20,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},back:{fontSize:34,color:'#111827'},heading:{fontWeight:'900',color:'#111827',fontSize:16},content:{padding:20,gap:16},title:{fontWeight:'900',fontSize:30,color:'#111827'},description:{fontSize:13,lineHeight:20,color:'#6b7280'},card:{borderWidth:1,borderColor:'#e5e7eb',borderRadius:18,paddingHorizontal:16},row:{paddingVertical:16,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#e5e7eb',gap:4},name:{fontWeight:'800',color:'#111827',fontSize:16},state:{fontWeight:'700',color:'#7c3aed',fontSize:13},primary:{backgroundColor:'#7c3aed',borderRadius:14,padding:16,alignItems:'center'},primaryText:{color:'#fff',fontWeight:'900'},secondary:{borderWidth:1,borderColor:'#ddd6fe',borderRadius:14,padding:16,alignItems:'center'},secondaryText:{color:'#6d28d9',fontWeight:'800'}});

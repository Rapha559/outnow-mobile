import * as SecureStore from 'expo-secure-store';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiRequest } from '@/lib/api';

type Status = { status: 'PENDING'|'CANCELLED'|'REJECTED'|'APPROVED'; requestedAt: string; reviewedAt?: string | null; appleRevocationState: string };
const KEY = 'outnow.deletion-receipt';

export default function AccountDeletionStatus() {
  const [receipt,setReceipt] = useState('');
  const [status,setStatus] = useState<Status|null>(null);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  useEffect(()=>{void SecureStore.getItemAsync(KEY).then(value=>{if(value)setReceipt(value);}).catch(()=>undefined);},[]);
  async function check() {
    if (!/^[a-f0-9]{64}$/.test(receipt.trim()) || loading) return;
    setLoading(true);setError('');setStatus(null);
    try {
      const result=await apiRequest<Status>('/api/mobile/settings/account/receipt',{method:'POST',body:JSON.stringify({receipt:receipt.trim()})});
      setStatus(result);
    } catch (e) {setError(e instanceof Error?e.message:'Unable to check status.');}
    finally {setLoading(false);}
  }
  return <SafeAreaView style={styles.screen}><ScrollView contentContainerStyle={styles.content}>
    <Pressable accessibilityRole="button" onPress={()=>router.canGoBack()?router.back():router.replace('/(tabs)/profile')}><Text style={styles.link}>‹ Back</Text></Pressable>
    <Text style={styles.title}>Account deletion status</Text>
    <Text style={styles.copy}>Enter your private receipt to check your request, even after your account has been closed. Keep the receipt private.</Text>
    <TextInput accessibilityLabel="Deletion receipt" style={styles.input} value={receipt} onChangeText={value=>{setReceipt(value);setStatus(null);setError('');}} autoCapitalize="none" autoCorrect={false} secureTextEntry />
    <Pressable accessibilityRole="button" disabled={loading||!(/^[a-f0-9]{64}$/.test(receipt.trim()))} style={styles.button} onPress={()=>void check()}><Text style={styles.buttonText}>{loading?'Checking…':'Check status'}</Text></Pressable>
    {error?<Text style={styles.error}>{error}</Text>:null}
    {status?<Text style={styles.heading}>{status.status==='APPROVED'?'Account closure confirmed':status.status==='PENDING'?'Under review':status.status==='CANCELLED'?'Request cancelled':'Request not approved — contact support'}</Text>:null}
    {status?.status==='APPROVED'?<Text style={styles.copy}>Your OutNow account has been closed and profile and optional activity records have been removed. Financial, safety and legal records may be retained where necessary.{status.appleRevocationState==='PENDING'?' Apple token revocation remains pending.':status.appleRevocationState==='MANUAL_REQUIRED'?' We could not revoke legacy Apple credentials automatically. You can also stop using Sign in with Apple for OutNow in your Apple Account settings.':status.appleRevocationState==='REVOKED'?' Apple credential revocation is confirmed.':''}</Text>:null}
    {status?.status==='PENDING'?<Text style={styles.copy}>We aim to complete review within 30 days. Contact support if the request needs further attention.</Text>:null}
    <Pressable accessibilityRole="button" onPress={()=>{setReceipt('');setStatus(null);void SecureStore.deleteItemAsync(KEY).catch(()=>undefined);}}><Text style={styles.link}>Forget receipt on this device</Text></Pressable>
  </ScrollView></SafeAreaView>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},content:{padding:22,gap:16},title:{fontSize:28,fontWeight:'800',color:'#111827'},heading:{fontSize:19,fontWeight:'800',color:'#111827'},copy:{fontSize:15,lineHeight:22,color:'#374151'},input:{borderWidth:1,borderColor:'#9ca3af',borderRadius:12,padding:14,color:'#111827'},button:{backgroundColor:'#7c3aed',padding:15,borderRadius:12,alignItems:'center'},buttonText:{color:'#fff',fontWeight:'700'},link:{color:'#6d28d9',fontWeight:'700',paddingVertical:8},error:{color:'#b91c1c'}});

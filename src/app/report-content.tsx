import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';

const REASONS = [
  ['SPAM','Spam or unwanted promotion'],
  ['HARASSMENT','Harassment or bullying'],
  ['HATE_OR_ABUSE','Hateful, abusive or inappropriate content'],
  ['MISLEADING','Misleading event or information'],
  ['SCAM','Fraud or scam'],
  ['OTHER','Something else'],
] as const;
type Reason = typeof REASONS[number][0];
export default function ReportContentScreen(){
  const params=useLocalSearchParams<{targetType:string;targetId:string}>();
  const {sessionToken}=useAuth();
  const targetType=Array.isArray(params.targetType)?params.targetType[0]:params.targetType;
  const targetId=Array.isArray(params.targetId)?params.targetId[0]:params.targetId;
  const valid=Boolean(targetId&&['EVENT','USER','REVIEW'].includes(targetType||''));
  const [reason,setReason]=useState<Reason|null>(null);
  const [details,setDetails]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [sent,setSent]=useState(false);
  async function submit(){
    if(!valid||!reason||!sessionToken||busy||sent)return;
    setBusy(true);setError('');
    try{
      await apiRequest('/api/content-safety/reports',{method:'POST',body:JSON.stringify({targetType,targetId,reason,details:details.trim()})},sessionToken);
      setSent(true);
    }catch(e){setError(e instanceof Error?e.message:'Unable to submit this report.');}
    finally{setBusy(false);}
  }
  return <SafeAreaView style={styles.screen}>
    <View style={styles.top}><Pressable accessibilityRole="button" onPress={()=>router.back()}><Text style={styles.link}>‹ Back</Text></Pressable><Text style={styles.title}>Report content</Text></View>
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      {sent?<><Text style={styles.heading} accessibilityRole="header">Report received</Text><Text style={styles.copy}>OutNow's moderation team will review your report. You can also block the user to hide their public content.</Text><Pressable style={styles.primary} onPress={()=>router.back()}><Text style={styles.primaryText}>Done</Text></Pressable></>:!sessionToken||!valid?<Text style={styles.copy}>Sign in and select content to make a report.</Text>:<>
        <Text style={styles.heading} accessibilityRole="header">What is the problem?</Text>
        {REASONS.map(([key,label])=><Pressable key={key} accessibilityRole="radio" accessibilityState={{checked:reason===key,disabled:busy}} disabled={busy} onPress={()=>setReason(key)} style={[styles.option,reason===key&&styles.selected]}><Text style={styles.optionText}>{reason===key?'●':'○'}  {label}</Text></Pressable>)}
        <Text style={styles.label}>Additional details (optional)</Text><TextInput accessibilityLabel="Additional details" editable={!busy} value={details} onChangeText={setDetails} multiline maxLength={1000} style={styles.input} placeholder="Describe what you encountered. Do not include payment details or passwords."/>
        <Text style={styles.copy}>{details.length}/1000 characters</Text>
        {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <Pressable accessibilityRole="button" disabled={!reason||busy} style={[styles.primary,(!reason||busy)&&styles.disabled]} onPress={()=>void submit()}>{busy?<ActivityIndicator color="#fff"/>:<Text style={styles.primaryText}>Submit report</Text>}</Pressable>
      </>}
      <Text style={styles.copy}>Need help with an urgent safety concern?</Text><Pressable accessibilityRole="link" onPress={()=>void Linking.openURL('mailto:support@outnowtickets.com')}><Text style={styles.link}>support@outnowtickets.com</Text></Pressable>
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},top:{flexDirection:'row',alignItems:'center',gap:20,padding:20,borderBottomWidth:1,borderBottomColor:'#eee'},title:{fontSize:18,fontWeight:'900',color:'#111827'},body:{padding:20,gap:13},heading:{fontSize:25,fontWeight:'900',color:'#111827'},copy:{color:'#4b5563',fontSize:14,lineHeight:21},label:{fontWeight:'800',color:'#111827',marginTop:8},option:{borderWidth:1,borderColor:'#d1d5db',borderRadius:14,padding:15},selected:{borderColor:'#7c3aed',backgroundColor:'#f5f3ff'},optionText:{color:'#111827',fontWeight:'700'},input:{minHeight:110,borderWidth:1,borderColor:'#d1d5db',borderRadius:12,padding:12,textAlignVertical:'top',color:'#111827'},primary:{padding:16,backgroundColor:'#7c3aed',borderRadius:14,alignItems:'center'},primaryText:{color:'#fff',fontWeight:'900'},disabled:{opacity:0.5},link:{color:'#6d28d9',fontWeight:'800'},error:{color:'#b91c1c',fontWeight:'700'}});

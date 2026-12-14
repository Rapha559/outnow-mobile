import {useCallback,useEffect,useState} from 'react';
import {ActivityIndicator,Alert,Pressable,Text,TextInput,View,useColorScheme} from 'react-native';
import {useAuth} from '@/context/auth-context';
import {apiRequest} from '@/lib/api';

type Invitation={id:string;email:string;expiresAt:string;acceptedAt:string|null;revocationRequestedAt:string|null;revokedAt:string|null;deliveryStatus:string};
export function EventFinancialReport({eventId,status}:{eventId:string;status:string}){
 const {sessionToken}=useAuth();
 const dark=useColorScheme()==='dark';
 const fg=dark?'#f5f1ff':'#111827',muted=dark?'#c6bfd4':'#475569';
 const [invitations,setInvitations]=useState<Invitation[]>([]);
 const [email,setEmail]=useState('');
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const path='/api/mobile/promoter/events/'+encodeURIComponent(eventId)+'/financial-report';
 const load=useCallback(async()=>{
  if(!sessionToken){setInvitations([]);setLoading(false);return;}
  setLoading(true);setError('');
  try{setInvitations((await apiRequest<{invitations:Invitation[]}>(path,{},sessionToken)).invitations);}
  catch{setInvitations([]);setError('Financial report invitations could not be loaded.');}
  finally{setLoading(false);}
 },[path,sessionToken]);
 useEffect(()=>{void load();},[load]);
 async function action(body:object){
  if(!sessionToken||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const result=await apiRequest<{message:string;notified?:boolean}>(path,{method:'POST',body:JSON.stringify(body)},sessionToken);
   setNotice(result.message+(result.notified===false?' Notification delivery could not be confirmed.':''));
   setEmail('');await load();
  }catch(e){setError(e instanceof Error?e.message:'Unable to update report access.');}
  finally{setBusy(false);}
 }
 const allowed=['APPROVED','PUBLISHED','COMPLETED'].includes(status);
 const text={color:muted,fontSize:13,lineHeight:19};
 const button={paddingVertical:12,paddingHorizontal:16,borderRadius:12,backgroundColor:'#7c3aed',alignItems:'center' as const};
 return <View style={{marginTop:24,padding:16,gap:10,borderRadius:18,borderWidth:1,borderColor:dark?'#473856':'#e5e7eb',backgroundColor:dark?'#1c1628':'#fff'}}>
  <Text style={{color:fg,fontSize:19,fontWeight:'800'}}>Headliner financial report</Text>
  <Text style={text}>Invite your headliner or authorised partner to view this event’s read-only financial report. OutNow sends a secure email link and verifies their email. Access expires after 365 days.</Text>
  {allowed?<><TextInput accessibilityLabel="Headliner email address" autoCapitalize="none" keyboardType="email-address" autoCorrect={false} maxLength={254} value={email} onChangeText={setEmail} placeholder="Headliner email" placeholderTextColor={muted} style={{borderWidth:1,borderColor:dark?'#655671':'#d1d5db',borderRadius:12,padding:12,color:fg}}/>
   <Pressable accessibilityRole="button" disabled={busy||loading||!email.trim()} style={[button,{opacity:busy||loading||!email.trim() ? 0.5 : 1}]} onPress={()=>Alert.alert('Share financial report?',email.trim()+' will receive access to recorded financial details for this event. Only invite an authorised recipient.',[{text:'Cancel',style:'cancel'},{text:'Send invitation',onPress:()=>void action({action:'INVITE',email:email.trim()})}])}><Text style={{color:'#fff',fontWeight:'700'}}>Send secure invitation</Text></Pressable></>:<Text style={text}>Sharing opens once the event is approved, published or completed.</Text>}
  {loading||busy?<ActivityIndicator color="#7c3aed"/>:null}
  {!!error&&<Text accessibilityRole="alert" style={text}>{error}</Text>}{!!notice&&<Text style={text}>{notice}</Text>}
  {invitations.map(invite=>{
   const expired=Date.parse(invite.expiresAt)<=Date.now();
   const state=invite.revokedAt?'Revoked':expired?'Expired':invite.revocationRequestedAt?'Revocation under review':invite.deliveryStatus!=='SENT'?invite.deliveryStatus:invite.acceptedAt?'Access verified':'Invited';
   return <View key={invite.id} style={{paddingVertical:8,gap:6,borderTopWidth:1,borderColor:dark?'#473856':'#e5e7eb'}}><Text style={{color:fg,fontWeight:'700'}}>{invite.email}</Text><Text style={text}>{state}</Text>
    {!invite.revokedAt&&!expired&&!invite.revocationRequestedAt&&invite.deliveryStatus==='SENT'&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>Alert.alert('Request access revocation?','Access stays active until OutNow independently approves revocation.',[{text:'Cancel',style:'cancel'},{text:'Request review',onPress:()=>void action({action:'REVOKE_REQUEST',invitationId:invite.id})}])}><Text style={{color:dark?'#c4b5fd':'#6d28d9',fontWeight:'700'}}>Request revocation</Text></Pressable>}
   </View>
  })}
  <Pressable accessibilityRole="button" disabled={busy||loading} onPress={()=>void load()}><Text style={{color:dark?'#c4b5fd':'#6d28d9',fontWeight:'700'}}>Refresh invitations</Text></Pressable>
 </View>;
}

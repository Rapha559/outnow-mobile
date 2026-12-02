import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';

type TicketType = {id:string;name:string;price:number;quantity:number;sold:number;isActive:boolean};
type Guest={id:string;guestName:string;email:string;phone:string|null;quantity:number;status:string;ticketsIssued:number;checkedIn:number};
type PrivateResponse={success:true;event:{id:string;title:string;status:string;accessMode:string;eligible:boolean;
  ticketTypes:TicketType[];privateEventSettings?:{rsvpDeadline:string|null;allowTransfers:boolean}|null};invitations:Guest[]};
type InviteResponse={success:true;message?:string;guests?:Array<{id:string;name:string;email:string;inviteUrl:string;emailed:boolean}>;inviteUrl?:string;emailed?:boolean};
const modes=['PUBLIC','UNLISTED','PRIVATE'];

export default function PrivateEventGuests(){
  const params=useLocalSearchParams<{id:string}>();const id=Array.isArray(params.id)?params.id[0]:params.id;
  const {sessionToken,user}=useAuth();
  const [data,setData]=useState<PrivateResponse|null>(null);const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);const [working,setWorking]=useState(false);
  const [error,setError]=useState('');const [message,setMessage]=useState('');
  const [mode,setMode]=useState('PRIVATE');const [allowTransfers,setAllowTransfers]=useState(false);
  const [rsvpDeadline,setRsvpDeadline]=useState('');
  const [name,setName]=useState('');const [email,setEmail]=useState('');
  const [phone,setPhone]=useState('');const [quantity,setQuantity]=useState('1');
  const [ticketTypeId,setTicketTypeId]=useState('');
  const [csv,setCsv]=useState('');
  const [created,setCreated]=useState<Array<{name:string;email:string;inviteUrl:string;emailed:boolean}>>([]);
  const path='/api/promoter/events/'+encodeURIComponent(id||'')+'/private';
  const load=useCallback(async (refresh=false)=>{
    if(!sessionToken||!id||user?.role!=='PROMOTER')return;
    refresh?setRefreshing(true):setLoading(true);
    try{
      const d=await apiRequest<PrivateResponse>(path,{},sessionToken);
      setData(d);setMode(d.event.accessMode);setAllowTransfers(!!d.event.privateEventSettings?.allowTransfers);
      setRsvpDeadline(d.event.privateEventSettings?.rsvpDeadline||'');
      setTicketTypeId(old=>old||d.event.ticketTypes.find(t=>t.isActive)?.id||'');
      setError('');
    }catch(e){setError(e instanceof Error?e.message:'Unable to open guest management.');}
    finally{setLoading(false);setRefreshing(false);}
  },[id,path,sessionToken,user?.role]);
  useEffect(()=>{void load();},[load]);
  async function post(payload:Record<string,unknown>){
    if(!sessionToken)return;
    try{
      setWorking(true);setError('');setMessage('');
      const r=await apiRequest<InviteResponse>(path,{method:'POST',body:JSON.stringify(payload)},sessionToken);
      setMessage(r.message||'Saved.');
      if(r.guests)setCreated(r.guests);
      if(r.inviteUrl)setCreated([{name:'Invitation',email:'',inviteUrl:r.inviteUrl,emailed:!!r.emailed}]);
      await load(true);
    }catch(e){setError(e instanceof Error?e.message:'Unable to save.');}
    finally{setWorking(false);}
  }
  async function shareInvite(url:string){await Share.share({message:'You have a private invitation on OutNow. RSVP securely: '+url});}
  function importGuestList(){
    const rows=csv.trim().split(/\r?\n/).filter(Boolean);
    if(rows.length<2){setError('Paste CSV with header name,email,phone,quantity.');return;}
    const headers=rows.shift()!.split(',').map(x=>x.trim().toLowerCase());
    const nameIndex=headers.indexOf('name'),emailIndex=headers.indexOf('email');
    if(nameIndex<0||emailIndex<0||rows.length>25){setError('CSV needs name,email and at most 25 guests per batch.');return;}
    const guests=rows.map(line=>{const parts=line.split(',').map(x=>x.trim());return {
      name:parts[nameIndex],email:parts[emailIndex],phone:parts[headers.indexOf('phone')]||'',
      quantity:Number(parts[headers.indexOf('quantity')]||1),ticketTypeId
    };});
    void post({action:'IMPORT',guests});
  }
  const button=(text:string,fn:()=>void,secondary=false,disabled=false)=><Pressable disabled={working||disabled}
    style={[styles.button,secondary&&styles.buttonAlt,(working||disabled)&&styles.disabled]} onPress={fn}>
      <Text style={styles.buttonText}>{text}</Text></Pressable>;
  return <View style={styles.screen}><SafeAreaView edges={['top']} style={{flex:1}}>
    <ScrollView contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>void load(true)} tintColor="#a78bfa"/>}>
      <Pressable onPress={()=>router.back()}><Text style={styles.link}>‹ Back to event</Text></Pressable>
      <Text style={styles.eyebrow}>OUTNOW PRIVATE EVENTS</Text><Text style={styles.title}>Guest list & invitations</Text>
      <Text style={styles.sub}>Verified invitations for free Nigerian weddings and celebrations. No payment or OutNow account is required for invited guests.</Text>
      {loading&&<ActivityIndicator color="#a78bfa" size="large"/>}
      {data&&<>
        <View style={styles.card}><Text style={styles.cardTitle}>{data.event.title}</Text>
          <Text style={styles.muted}>Approval: {data.event.status} · Visibility: {data.event.accessMode}</Text>
          {!data.event.eligible&&<Text style={styles.error}>Only Nigerian ₦0 events in Lagos timezone can use this feature.</Text>}
          <Text style={styles.label}>Visibility</Text>
          <View style={styles.row}>{modes.map(value=><Pressable key={value}
            style={[styles.pill,mode===value&&styles.selected]} onPress={()=>setMode(value)}>
              <Text style={styles.pillText}>{value}</Text></Pressable>)}</View>
          <Text style={styles.label}>RSVP deadline (ISO date, e.g. 2027-01-05T14:00:00Z; blank = none)</Text>
          <TextInput value={rsvpDeadline} onChangeText={setRsvpDeadline} style={styles.input}
            placeholder="YYYY-MM-DDTHH:mm:ssZ" placeholderTextColor="#a99dbb"/>
          <View style={[styles.row,{justifyContent:'space-between'}]}>
            <Text style={styles.muted}>Permit verified account ticket transfers</Text>
            <Switch value={allowTransfers} onValueChange={setAllowTransfers} trackColor={{true:'#7c3aed'}}/>
          </View>
          {button('Save event privacy settings',()=>void post({action:'SETTINGS',accessMode:mode,
            rsvpDeadline:rsvpDeadline.trim()||null,allowTransfers}),false,!data.event.eligible)}
          <Text style={styles.muted}>Visibility must be selected before admin approval. Guest invitations are managed after setting the event to PRIVATE.</Text>
        </View>
        {data.event.accessMode==='PRIVATE'&&<>
          <View style={styles.card}><Text style={styles.cardTitle}>Invite a guest</Text>
            <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Full name" placeholderTextColor="#a99dbb"/>
            <TextInput style={styles.input} value={email} onChangeText={setEmail} placeholder="Email" autoCapitalize="none" keyboardType="email-address" placeholderTextColor="#a99dbb"/>
            <TextInput style={styles.input} value={phone} onChangeText={setPhone} placeholder="WhatsApp phone (optional)" placeholderTextColor="#a99dbb"/>
            <TextInput style={styles.input} value={quantity} onChangeText={setQuantity} keyboardType="number-pad" placeholder="Tickets (1–10)" placeholderTextColor="#a99dbb"/>
            <Text style={styles.label}>Ticket type</Text>
            <View style={[styles.row,{flexWrap:'wrap'}]}>{data.event.ticketTypes.filter(t=>t.isActive&&t.price===0).map(t=>
              <Pressable key={t.id} onPress={()=>setTicketTypeId(t.id)}
                style={[styles.pill,ticketTypeId===t.id&&styles.selected]}><Text style={styles.pillText}>{t.name} · {t.sold}/{t.quantity}</Text></Pressable>
            )}</View>
            {button('Send guest invitation',()=>void post({action:'INVITE',name,email,phone,quantity:Number(quantity),ticketTypeId}),false,!name.trim()||!email.trim())}
          </View>
          <View style={styles.card}><Text style={styles.cardTitle}>Import guests (CSV)</Text>
            <Text style={styles.muted}>Paste Excel-exported CSV with name,email,phone,quantity. Up to 25 rows per batch.</Text>
            <TextInput multiline numberOfLines={5} style={[styles.input,{minHeight:115,textAlignVertical:'top'}]}
              value={csv} onChangeText={setCsv} placeholder={"name,email,phone,quantity\nAda Example,ada@example.com,+2348000000000,2"}
              placeholderTextColor="#a99dbb"/>
            {button('Import guest list',importGuestList,false,!csv.trim())}
          </View>
          <View style={styles.card}><Text style={styles.cardTitle}>Guests ({data.invitations.length})</Text>
            {data.invitations.map(g=><View key={g.id} style={styles.guest}>
              <Text style={styles.label}>{g.guestName} · {g.status}</Text>
              <Text style={styles.muted}>{g.email} · {g.ticketsIssued}/{g.quantity} tickets · {g.checkedIn} checked in</Text>
              <View style={styles.row}>
                {g.status==='INVITED'&&button('Renew link',()=>void post({action:'RESEND',invitationId:g.id}),true)}
                {g.status!=='REVOKED'&&button('Revoke',()=>Alert.alert('Revoke invitation?',
                  'This will invalidate all QR tickets that have been issued to this guest.',
                  [{text:'Cancel',style:'cancel'},{text:'Revoke',style:'destructive',
                    onPress:()=>void post({action:'REVOKE',invitationId:g.id})}]),true)}
              </View>
            </View>)}
          </View>
        </>}
        {created.length>0&&<View style={styles.card}><Text style={styles.cardTitle}>New invitation links</Text>
          <Text style={styles.muted}>Share privately via WhatsApp. Each guest still verifies their email before claiming tickets.</Text>
          {created.map((x,i)=><View key={i} style={styles.guest}>
            <Text style={styles.label}>{x.name} {x.email} {x.emailed?'· Email sent':'· Email not sent'}</Text>
            {button('Share invitation',()=>void shareInvite(x.inviteUrl))}
          </View>)}
        </View>}
      </>}
      {!!error&&<Text style={styles.error}>{error}</Text>}
      {!!message&&<Text style={styles.success}>{message}</Text>}
    </ScrollView>
  </SafeAreaView></View>;
}
const styles=StyleSheet.create({
  screen:{flex:1,backgroundColor:'#0d0b14'},content:{padding:18,paddingBottom:65,gap:15},
  link:{color:'#c4b5fd',fontSize:16},eyebrow:{color:'#a78bfa',fontSize:11,fontWeight:'800',letterSpacing:1},
  title:{color:'#fff',fontSize:26,fontWeight:'900'},sub:{color:'#c7bfd5',lineHeight:22},
  card:{borderWidth:1,borderColor:'#3f3151',backgroundColor:'#1c1628',borderRadius:16,padding:16,gap:12},
  cardTitle:{color:'#fff',fontWeight:'800',fontSize:19},
  label:{color:'#f5f1ff',fontWeight:'700',fontSize:14},muted:{color:'#b8aeca',fontSize:12,lineHeight:20,flexShrink:1},
  input:{backgroundColor:'#120e1c',color:'#fff',borderWidth:1,borderColor:'#554365',borderRadius:9,padding:12,fontSize:14},
  row:{flexDirection:'row',alignItems:'center',gap:8,flexWrap:'wrap'},
  pill:{borderWidth:1,borderColor:'#66527a',borderRadius:18,paddingVertical:9,paddingHorizontal:12},
  selected:{backgroundColor:'#5c338f',borderColor:'#9b68e9'},pillText:{color:'#f2eaff',fontWeight:'700',fontSize:12},
  button:{backgroundColor:'#7c3aed',paddingVertical:12,paddingHorizontal:16,borderRadius:10,alignSelf:'flex-start'},
  buttonAlt:{backgroundColor:'#5b426f'},disabled:{opacity:0.5},buttonText:{color:'#fff',fontWeight:'800'},
  error:{color:'#fda4af'},success:{color:'#86efac'},guest:{paddingVertical:12,borderTopWidth:1,borderTopColor:'#3f3151',gap:6},
});

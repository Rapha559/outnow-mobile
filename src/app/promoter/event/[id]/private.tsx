import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Switch, Text, TextInput, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';

type TicketType = {id:string;name:string;price:number;quantity:number;sold:number;isActive:boolean};
type Guest={id:string;guestName:string;email:string;phone:string|null;quantity:number;status:string;ticketsIssued:number;checkedIn:number;revokedAt?:string|null;revocationReason?:string|null;revocationEmailSentAt?:string|null;reminder7SentAt?:string|null;reminder2SentAt?:string|null};
type PrivateResponse={success:true;event:{id:string;title:string;status:string;accessMode:string;eligible:boolean;
  ticketTypes:TicketType[];privateEventSettings?:{rsvpDeadline:string|null;allowTransfers:boolean;sendRsvpReminders:boolean}|null};invitations:Guest[];summary?:{invited:number;pending:number;accepted:number;declined:number;revoked:number;waitlisted:number;ticketsIssued:number;checkedIn:number}};
type InviteResponse={success:true;message?:string;guests?:Array<{id:string;name:string;email:string;phone?:string|null;inviteUrl:string;emailed:boolean}>;inviteUrl?:string;emailed?:boolean};
const modes=['PUBLIC','UNLISTED','PRIVATE'];
const lagosDeadlineInput=(iso:string)=> {
  if (!iso) return '';
  const date=new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  // Nigeria is UTC+1 year-round; show calendar values rather than raw UTC.
  return new Date(date.getTime()+60*60*1000).toISOString().slice(0,16).replace('T',' ');
};
const lagosDeadlineIso=(local:string):string|null=>{
  const value=local.trim();
  if (!value) return null;
  const match=/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error('Use the Nigeria local date and time format YYYY-MM-DD HH:mm.');
  const [year,month,day,hour,minute]=match.slice(1).map(Number);
  const stamp=Date.UTC(year,month-1,day,hour-1,minute);
  const parsed=new Date(stamp+60*60*1000);
  if (parsed.getUTCFullYear()!==year || parsed.getUTCMonth()!==month-1 ||
      parsed.getUTCDate()!==day || parsed.getUTCHours()!==hour ||
      parsed.getUTCMinutes()!==minute) throw new Error('Enter a valid Nigerian date and time.');
  return new Date(stamp).toISOString();
};

export default function PrivateEventGuests(){
  const scheme=useColorScheme();
  const dark=scheme==="dark";
  const styles=useMemo(()=>createStyles(dark),[dark]);
  const params=useLocalSearchParams<{id:string}>();const id=Array.isArray(params.id)?params.id[0]:params.id;
  const {sessionToken,user}=useAuth();
  const [data,setData]=useState<PrivateResponse|null>(null);const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);const [working,setWorking]=useState(false);
  const [error,setError]=useState('');const [message,setMessage]=useState('');
  const [mode,setMode]=useState('PRIVATE');const [allowTransfers,setAllowTransfers]=useState(false);
  const [rsvpDeadline,setRsvpDeadline]=useState('');
  const [reminders,setReminders]=useState(false);
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("ALL");
  const [revokeId,setRevokeId]=useState<string|null>(null);
  const [revokeReason,setRevokeReason]=useState("");
  const [name,setName]=useState('');const [email,setEmail]=useState('');
  const [phone,setPhone]=useState('');const [quantity,setQuantity]=useState('1');
  const [ticketTypeId,setTicketTypeId]=useState('');
  const [csv,setCsv]=useState('');
  const [created,setCreated]=useState<Array<{name:string;email:string;phone?:string|null;inviteUrl:string;emailed:boolean}>>([]);
  const path='/api/promoter/events/'+encodeURIComponent(id||'')+'/private';
  const load=useCallback(async (refresh=false)=>{
    if(!sessionToken||!id||user?.role!=='PROMOTER')return;
    refresh?setRefreshing(true):setLoading(true);
    try{
      const d=await apiRequest<PrivateResponse>(path,{},sessionToken);
      setData(d);setMode(d.event.accessMode);setAllowTransfers(!!d.event.privateEventSettings?.allowTransfers);
      setReminders(!!d.event.privateEventSettings?.sendRsvpReminders);
      setRsvpDeadline(lagosDeadlineInput(d.event.privateEventSettings?.rsvpDeadline||''));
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
      if(r.inviteUrl)setCreated([{name:'Invitation',email:'',phone:data?.invitations.find(g=>g.id===String(payload.invitationId))?.phone||null,inviteUrl:r.inviteUrl,emailed:!!r.emailed}]);
      await load(true);
    }catch(e){setError(e instanceof Error?e.message:'Unable to save.');}
    finally{setWorking(false);}
  }
  async function savePrivacy(){
    try {
      const deadline=lagosDeadlineIso(rsvpDeadline);
      await post({action:'SETTINGS',accessMode:mode,rsvpDeadline:deadline,allowTransfers});
    } catch(e){setError(e instanceof Error?e.message:'Invalid RSVP deadline.');}
  }
  async function shareInvite(url:string,phone?:string|null){
    const message='You have a private invitation on OutNow. Open your personal link and verify your invited email to RSVP: '+url;
    const digits=(phone||'').replace(/\D/g,'');
    const to=digits.length>=10&&digits.length<=15?digits:'';
    const deepLink='https://wa.me/'+to+'?text='+encodeURIComponent(message);
    try { await Linking.openURL(deepLink); }
    catch { await Share.share({message}); }
  }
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
  const filteredGuests=(data?.invitations||[]).filter(g=>
    (filter==="ALL"||g.status===filter) &&
    [g.guestName,g.email,g.phone||""].some(v=>v.toLowerCase().includes(query.trim().toLowerCase())));
  const button=(text:string,fn:()=>void,secondary=false,disabled=false)=><Pressable disabled={working||disabled}
    style={[styles.button,secondary&&styles.buttonAlt,(working||disabled)&&styles.disabled]} onPress={fn}>
      <Text style={[styles.buttonText,secondary&&styles.buttonAltText]}>{text}</Text></Pressable>;
  return <View style={styles.screen}><SafeAreaView edges={['top']} style={{flex:1}}>
    <ScrollView contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>void load(true)} tintColor={dark?"#a78bfa":"#6d28d9"}/>}>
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
          <Text style={styles.label}>RSVP deadline · Nigeria time (WAT)</Text>
          <TextInput value={rsvpDeadline} onChangeText={setRsvpDeadline} style={styles.input}
            placeholder="2027-01-05 15:00" autoCapitalize="none" autoCorrect={false}
            accessibilityLabel="RSVP deadline in Nigeria local time"
            placeholderTextColor={dark?"#a99dbb":"#64748b"}/>
          <Text style={styles.muted}>Format: YYYY-MM-DD HH:mm (24-hour Nigeria time). Leave blank for no deadline.</Text>
          <View style={[styles.row,{justifyContent:'space-between'}]}>
            <Text style={styles.muted}>Permit verified account ticket transfers</Text>
            <Switch value={allowTransfers} onValueChange={setAllowTransfers} trackColor={{true:'#7c3aed'}}/>
          </View>
          {button('Save event privacy settings',()=>void savePrivacy(),false,
            !data.event.eligible||!['DRAFT','PENDING_REVIEW','REJECTED'].includes(data.event.status))}
          <Text style={styles.muted}>Visibility must be selected before admin approval. Guest invitations are managed after setting the event to PRIVATE.</Text>
        </View>
        {data.event.accessMode==='PRIVATE'&&<>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>RSVP & attendance overview</Text>
            <View style={styles.statsGrid}>
              {([
                ["Invited",data.summary?.invited??data.invitations.length],
                ["Awaiting RSVP",data.summary?.pending??0],
                ["Accepted",data.summary?.accepted??0],
                ["Declined",data.summary?.declined??0],
                ["Revoked",data.summary?.revoked??0],
                ["Standby",data.summary?.waitlisted??0],
                ["Tickets issued",data.summary?.ticketsIssued??0],
                ["Checked in",data.summary?.checkedIn??0],
              ] as Array<[string,number]>).map(([label,value])=>
                <View key={label} style={styles.statTile}>
                  <Text style={[styles.label,{fontSize:22}]}>{value}</Text>
                  <Text style={styles.muted}>{label}</Text>
                </View>)}
            </View>
            <Text style={styles.muted}>Guest count and issued tickets differ when a guest has plus-one allocations.</Text>
          </View>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Automatic RSVP email reminders</Text>
            <Text style={styles.muted}>Optional transactional emails for guests still awaiting a response, approximately seven and two days before the RSVP deadline. No automatic WhatsApp messages.</Text>
            <View style={[styles.row,{justifyContent:"space-between"}]}>
              <Text style={styles.label}>Enable reminders</Text>
              <Switch value={reminders} onValueChange={setReminders} trackColor={{true:"#7c3aed"}}/>
            </View>
            {button("Save reminder preference",()=>void post({action:"REMINDERS",enabled:reminders}),false,
              !data.event.privateEventSettings?.rsvpDeadline||!["APPROVED","PUBLISHED"].includes(data.event.status))}
            <Text style={styles.muted}>Disabled by default. Set a future RSVP deadline before approval.</Text>
          </View>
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
            {button('Add to standby waitlist',()=>void post({action:'WAITLIST_ADD',name,email,phone,quantity:Number(quantity),ticketTypeId}),true,!name.trim()||!email.trim())}
            <Text style={styles.muted}>Standby entries do not reserve tickets or send an invitation. Once space becomes available, offer tickets from the guest list below.</Text>
          </View>
          <View style={styles.card}><Text style={styles.cardTitle}>Import guests (CSV)</Text>
            <Text style={styles.muted}>The ticket quantity includes any plus-ones; unused invitations can be replaced after decline or revocation.</Text>
            <Text style={styles.muted}>Paste Excel-exported CSV with name,email,phone,quantity. Up to 25 rows per batch.</Text>
            <TextInput multiline numberOfLines={5} style={[styles.input,{minHeight:115,textAlignVertical:'top'}]}
              value={csv} onChangeText={setCsv} placeholder={"name,email,phone,quantity\nAda Example,ada@example.com,+2348000000000,2"}
              placeholderTextColor="#a99dbb"/>
            {button('Import guest list',importGuestList,false,!csv.trim())}
          </View>
          <View style={styles.card}><Text style={styles.cardTitle}>Guests ({filteredGuests.length} of {data.invitations.length})</Text>
            <TextInput value={query} onChangeText={setQuery} style={styles.input} placeholder="Search guests by name or email"
              placeholderTextColor={dark?"#a99dbb":"#64748b"}/>
            <View style={styles.row}>{["ALL","INVITED","ACCEPTED","DECLINED","WAITLISTED","REVOKED"].map(value=>
              <Pressable key={value} accessibilityRole="button" onPress={()=>setFilter(value)}
                style={[styles.pill,filter===value&&styles.selected]}>
                <Text style={styles.pillText}>{value}</Text>
              </Pressable>)}</View>
            {filteredGuests.map(g=><View key={g.id} style={styles.guest}>
              <Text style={styles.label}>{g.guestName} · {g.status}</Text>
              <Text style={styles.muted}>{g.email} · {g.ticketsIssued}/{g.quantity} tickets · {g.checkedIn} checked in</Text>
              <View style={styles.row}>
                {g.status==='WAITLISTED'&&button('Offer available tickets',()=>void post({action:'OFFER_WAITLIST',invitationId:g.id}),true)}
                {g.status==='INVITED'&&button('Renew link',()=>void post({action:'RESEND',invitationId:g.id}),true)}
                {g.status!=='REVOKED'&&button(g.checkedIn>0?'Check-in complete — admin review':'Revoke invitation',()=>{
                  setRevokeId(revokeId===g.id?null:g.id);setRevokeReason('');
                },true,g.checkedIn>0)}
                {g.status==='REVOKED'&&<View style={{gap:6,flex:1}}>
                  {!!g.revocationReason&&<Text style={styles.muted}>Reason: {g.revocationReason}</Text>}
                  <Text style={styles.muted}>Guest notification: {g.revocationEmailSentAt?'Email sent':'Not confirmed'}</Text>
                  {!!g.revocationReason&&!g.revocationEmailSentAt&&button('Retry guest notification',()=>void post({action:'RETRY_REVOCATION_EMAIL',invitationId:g.id}),true)}
                </View>}
              </View>
              {revokeId===g.id && g.status!=='REVOKED'&&<View style={styles.revokePanel}>
                <Text style={styles.label}>Confirm invitation cancellation</Text>
                <Text style={styles.muted}>This revokes {g.quantity} allocated ticket(s) and cancels {g.ticketsIssued} issued QR ticket(s). The guest will receive your reason by email. This action cannot be undone.</Text>
                <TextInput style={[styles.input,{minHeight:94,textAlignVertical:'top'}]}
                  multiline maxLength={500} value={revokeReason} onChangeText={setRevokeReason}
                  placeholder="Reason for revocation (10–500 characters)"
                  placeholderTextColor={dark?'#a99dbb':'#64748b'}/>
                {button('Confirm and revoke',()=>{
                  const reason=revokeReason.trim();
                  if(reason.length<10){Alert.alert('Reason required','Please enter at least 10 characters.');return;}
                  setRevokeId(null);setRevokeReason('');
                  void post({action:'REVOKE',invitationId:g.id,reason});
                },false,revokeReason.trim().length<10)}
                {button('Keep invitation',()=>{setRevokeId(null);setRevokeReason('');},true)}
              </View>}
            </View>)}
          </View>
        </>}
        {created.length>0&&<View style={styles.card}><Text style={styles.cardTitle}>New invitation links</Text>
          <Text style={styles.muted}>WhatsApp opens a draft for you to send manually. Each guest must still verify their invited email to claim tickets.</Text>
          {created.map((x,i)=><View key={i} style={styles.guest}>
            <Text style={styles.label}>{x.name} {x.email} {x.emailed?'· Email sent':'· Email not sent'}</Text>
            {button('Share via WhatsApp',()=>void shareInvite(x.inviteUrl,x.phone))}
          </View>)}
        </View>}
      </>}
      {!!error&&<Text style={styles.error}>{error}</Text>}
      {!!message&&<Text style={styles.success}>{message}</Text>}
    </ScrollView>
  </SafeAreaView></View>;
}
function createStyles(dark:boolean){
  const palette={
    bg:dark?'#0d0b14':'#f5f7fb',
    card:dark?'#1c1628':'#ffffff',
    input:dark?'#120e1c':'#f8fafc',
    text:dark?'#f5f1ff':'#172033',
    muted:dark?'#b8aeca':'#475569',
    border:dark?'#3f3151':'#e2e8f0',
    borderStrong:dark?'#554365':'#cbd5e1',
    purple:dark?'#c4b5fd':'#6d28d9',
    purpleSecondary:dark?'#a78bfa':'#6d28d9',
    chipSelected:dark?'#5c338f':'#ede9fe',
    chipText:dark?'#f2eaff':'#4c1d95',
    buttonAlt:dark?'#5b426f':'#ede9fe',
    buttonAltText:dark?'#ffffff':'#4c1d95',
    error:dark?'#fda4af':'#b91c1c',
    success:dark?'#86efac':'#166534'
  };
  return StyleSheet.create({
  screen:{flex:1,backgroundColor:palette.bg},content:{paddingHorizontal:16,paddingTop:18,paddingBottom:65,gap:15},
  link:{color:palette.purple,fontSize:16},eyebrow:{color:palette.purpleSecondary,fontSize:11,fontWeight:'800',letterSpacing:1},
  title:{color:palette.text,fontSize:26,fontWeight:'900'},sub:{color:palette.muted,lineHeight:22},
  card:{borderWidth:1,borderColor:palette.border,backgroundColor:palette.card,borderRadius:16,padding:16,gap:12},
  cardTitle:{color:palette.text,fontWeight:'800',fontSize:19},
  label:{color:palette.text,fontWeight:'700',fontSize:14},muted:{color:palette.muted,fontSize:12,lineHeight:20,flexShrink:1},
  revokePanel:{padding:12,borderWidth:1,borderColor:palette.error,borderRadius:12,gap:10},
  input:{backgroundColor:palette.input,color:palette.text,borderWidth:1,borderColor:palette.borderStrong,borderRadius:9,padding:12,fontSize:16,minHeight:48},
  row:{flexDirection:'row',alignItems:'center',gap:8,flexWrap:'wrap'},
  statsGrid:{flexDirection:'row',flexWrap:'wrap',gap:10},
  statTile:{width:'47%',flexGrow:1,minWidth:0,padding:12,borderWidth:1,borderColor:palette.borderStrong,borderRadius:12,backgroundColor:palette.input},
  pill:{borderWidth:1,borderColor:palette.borderStrong,borderRadius:18,paddingVertical:9,paddingHorizontal:12},
  selected:{backgroundColor:palette.chipSelected,borderColor:palette.purple},pillText:{color:palette.chipText,fontWeight:'700',fontSize:12},
  button:{backgroundColor:'#7c3aed',paddingVertical:13,paddingHorizontal:16,minHeight:46,borderRadius:10,alignSelf:'stretch',alignItems:'center',justifyContent:'center'},
  buttonAlt:{backgroundColor:palette.buttonAlt},buttonAltText:{color:palette.buttonAltText},disabled:{opacity:0.5},buttonText:{color:"#ffffff",fontWeight:'800'},
  error:{color:palette.error},success:{color:palette.success},guest:{paddingVertical:12,borderTopWidth:1,borderTopColor:palette.border,gap:6},
});
}

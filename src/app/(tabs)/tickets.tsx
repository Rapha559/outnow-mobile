import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth-context';
import { API_BASE, ApiRequestError, apiRequest } from '@/lib/api';
import { syncEventReminders } from '@/lib/event-reminders';
import { offlineTicketKeys, readOfflineValue, writeOfflineValue, invalidateOfflineTicketDetails, clearAccountOfflineTickets } from '@/lib/offline-ticket-cache';
import { passIsUsable } from '@/lib/recorded-money';
import { subscribeTicketRefresh } from '@/lib/ticket-sync';

type MobileTicket={id:string;ticketNumber:string;status:string;checkedInAt?:string|null;attendeeName?:string|null;attendeeEmail?:string|null;qrCode:string;qrDataUrl:string;ticketType:{id:string;name:string;price:number|null;currency:string};order:{id:string;orderNumber:string;status:string;total:number|null;currency:string};event:{id:string;title:string;date:string;endDate?:string|null;venue:string;location:string;image?:string|null;status:string}};
function imageUrl(value?:string|null){if(!value)return `${API_BASE}/images/event-placeholder.jpg`;return /^https?:\/\//i.test(value)?value:`${API_BASE}${value.startsWith('/')?value:`/${value}`}`;}
function dateLabel(value:string){const d=new Date(value);return Number.isNaN(d.getTime())?value:new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(d);}
function statusLabel(status:string){const value=String(status||'').toUpperCase();if(value==='VALID'||value==='ACTIVE')return'Active';if(value==='USED')return'Used';if(value==='REFUNDED')return'Refunded';if(value==='VOID'||value==='CANCELLED')return'Void';if(value==='TRANSFERRED')return'Transferred';return value?value.charAt(0)+value.slice(1).toLowerCase():'Unknown';}

export default function TicketsScreen(){
  const {loading:authLoading,isAuthenticated,sessionToken,user}=useAuth();const [tickets,setTickets]=useState<MobileTicket[]>([]);const [loading,setLoading]=useState(false);const [refreshing,setRefreshing]=useState(false);const [error,setError]=useState('');const [offline,setOffline]=useState(false);const [cachedAt,setCachedAt]=useState('');const [filter,setFilter]=useState<'UPCOMING'|'ALL'|'PAST'>('UPCOMING');
  const version=useRef(0);
  const identity=useRef(user?.id);
  identity.current=user?.id;
  const [visibleAccount,setVisibleAccount]=useState<string|null>(null);
  const accountTickets=visibleAccount===user?.id?tickets:[];
  const loadTickets=useCallback(async(refresh=false)=>{
    if(!sessionToken||!user?.id)return;
    const account=user.id,request=++version.current;
    const current=()=>request===version.current&&identity.current===account;
    try{
      refresh?setRefreshing(true):setLoading(true);setError('');
      const data=await apiRequest<{success:true;tickets:MobileTicket[]}>('/api/mobile/tickets',{},sessionToken);
      if(!current())return;
      const next=data.tickets||[];
      setVisibleAccount(account);setTickets(next);setOffline(false);setCachedAt('');
      await invalidateOfflineTicketDetails(account,next.filter(passIsUsable).map(ticket=>ticket.id)).catch(()=>undefined);
      if(current())await writeOfflineValue(offlineTicketKeys.list(account),next).catch(()=>undefined);
      if(current())void syncEventReminders(next.filter(passIsUsable),account).catch(()=>undefined);
    }catch(err){
      if(!current())return;
      if(err instanceof ApiRequestError){
        setTickets([]);setOffline(false);setCachedAt('');setError(err.message);
        await clearAccountOfflineTickets(account).catch(()=>undefined);return;
      }
      const cached=await readOfflineValue<MobileTicket[]>(offlineTicketKeys.list(account));
      if(!current())return;
      if(cached){setVisibleAccount(account);setTickets(cached.value||[]);setOffline(true);setCachedAt(cached.savedAt);setError('Offline: showing last-synced tickets. Entry is verified at the venue.');}
      else {setTickets([]);setError(err instanceof Error?err.message:'Unable to load your tickets.');}
    }finally{if(current()){setLoading(false);setRefreshing(false);}}
  },[sessionToken,user?.id]);
  useEffect(()=>{setTickets([]);setVisibleAccount(null);setOffline(false);setCachedAt('');if(sessionToken&&user?.id)void loadTickets();return()=>{version.current++;};},[sessionToken,user?.id,loadTickets]);
  useEffect(()=>subscribeTicketRefresh(()=>{if(sessionToken&&user?.id)void loadTickets(true);}),[sessionToken,user?.id,loadTickets]);
  useFocusEffect(useCallback(()=>{if(sessionToken&&user?.id)void loadTickets(true);},[sessionToken,user?.id,loadTickets]));
  const visible=useMemo(()=>{const now=Date.now();return accountTickets.filter(ticket=>{const end=new Date(ticket.event.endDate||ticket.event.date).getTime();if(filter==='ALL')return true;if(filter==='PAST')return end<now;return end>=now;});},[accountTickets,filter]);
  if(authLoading)return <View style={styles.screen}><SafeAreaView style={styles.center}><ActivityIndicator size="large" color="#7c3aed"/></SafeAreaView></View>;
  return <View style={styles.screen}><SafeAreaView edges={['top']} style={styles.safe}><ScrollView contentContainerStyle={styles.content} refreshControl={isAuthenticated?<RefreshControl refreshing={refreshing} onRefresh={()=>void loadTickets(true)} tintColor="#7c3aed" colors={['#7c3aed']}/>:undefined}>
    <Text style={styles.eyebrow}>YOUR OUTNOW</Text><Text style={styles.title}>My Tickets</Text><Text style={styles.copy}>Paid tickets refresh automatically. Open one for the QR code, transfer controls and refund options.</Text>
    {isAuthenticated&&visibleAccount===user?.id&&offline&&<View style={styles.offlineBanner}><View style={styles.offlineDot}/><View style={{flex:1}}><Text style={styles.offlineTitle}>Offline tickets available</Text><Text style={styles.offlineText}>You can open saved tickets. The venue must verify the latest ticket status.{cachedAt?` Last synced ${dateLabel(cachedAt)}.`:''}</Text></View></View>}
    {isAuthenticated&&<View style={styles.quickRow}><Pressable style={styles.ordersButton} onPress={()=>router.push('/customer/orders')}><Text style={styles.ordersText}>Order history</Text></Pressable><Pressable style={styles.ordersButton} onPress={()=>router.push('/customer/reminders')}><Text style={styles.ordersText}>Reminders</Text></Pressable></View>}
    {!isAuthenticated?<View style={styles.state}><Text style={styles.icon}>🎟</Text><Text style={styles.cardTitle}>Sign in to see your tickets</Text><Text style={styles.cardCopy}>Use the same OutNow account you used when purchasing.</Text><Pressable style={styles.primary} onPress={()=>router.push('/login')}><Text style={styles.primaryText}>Sign in</Text></Pressable><Pressable style={styles.secondary} onPress={()=>router.push('/signup')}><Text style={styles.secondaryText}>Create account</Text></Pressable></View>:loading&&accountTickets.length===0?<View style={styles.state}><ActivityIndicator size="large" color="#7c3aed"/></View>:error&&accountTickets.length===0?<View style={styles.state}><Text style={styles.cardTitle}>Couldn't load tickets</Text><Text style={styles.cardCopy}>{error}</Text><Pressable style={styles.primary} onPress={()=>void loadTickets()}><Text style={styles.primaryText}>Try again</Text></Pressable></View>:accountTickets.length===0?<View style={styles.state}><Text style={styles.icon}>🎟</Text><Text style={styles.cardTitle}>No tickets yet</Text><Text style={styles.cardCopy}>Confirmed purchases and free tickets will appear here automatically.</Text><Pressable style={styles.primary} onPress={()=>router.push('/(tabs)/explore')}><Text style={styles.primaryText}>Explore events</Text></Pressable></View>:<>
      {!!error&&!offline&&<View style={styles.inlineError}><Text style={styles.inlineErrorText}>{error}</Text></View>}
      <View style={styles.filters}>{(['UPCOMING','ALL','PAST'] as const).map(item=><Pressable key={item} onPress={()=>setFilter(item)} style={[styles.filter,filter===item&&styles.filterActive]}><Text style={[styles.filterText,filter===item&&styles.filterTextActive]}>{item==='UPCOMING'?'Upcoming':item==='PAST'?'Past':'All'}</Text></Pressable>)}</View>
      {visible.length===0?<View style={styles.state}><Text style={styles.cardTitle}>No {filter.toLowerCase()} tickets</Text><Text style={styles.cardCopy}>Try another filter or browse upcoming events.</Text></View>:<View style={styles.list}>{visible.map(ticket=>{const active=passIsUsable(ticket);return <Pressable key={ticket.id} style={styles.card} onPress={()=>router.push({pathname:'/ticket/[id]',params:{id:ticket.id}})}><Image source={{uri:imageUrl(ticket.event.image)}} style={styles.image} contentFit="cover"/><View style={styles.body}><View style={styles.row}><Text style={styles.type}>{ticket.ticketType.name}</Text><View style={[styles.badge,active&&styles.validBadge]}><Text style={[styles.badgeText,active&&styles.validText]}>{statusLabel(ticket.status)}</Text></View></View><Text style={styles.eventTitle}>{ticket.event.title}</Text><Text style={styles.meta}>{dateLabel(ticket.event.date)}</Text><Text style={styles.meta}>{ticket.event.venue} · {ticket.event.location}</Text><View style={styles.bottom}><View><Text style={styles.ticketNo}>{ticket.ticketNumber}</Text><Text style={styles.orderNo}>Order {ticket.order.orderNumber}</Text></View><Text style={styles.open}>Open ticket ›</Text></View></View></Pressable>})}</View>}
    </>}
    <View style={{height:120}}/>
  </ScrollView></SafeAreaView></View>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},safe:{flex:1},center:{flex:1,alignItems:'center',justifyContent:'center'},content:{paddingHorizontal:18,paddingTop:16},eyebrow:{color:'#7c3aed',fontSize:11,fontWeight:'900',letterSpacing:1.8},title:{color:'#111827',fontSize:34,fontWeight:'900',marginTop:10},copy:{color:'#6b7280',fontSize:14,lineHeight:21,marginTop:8},offlineBanner:{marginTop:16,borderRadius:16,borderWidth:1,borderColor:'#c4b5fd',backgroundColor:'#f5f3ff',padding:13,flexDirection:'row',alignItems:'center',gap:10},offlineDot:{width:10,height:10,borderRadius:5,backgroundColor:'#7c3aed'},offlineTitle:{color:'#5b21b6',fontSize:12,fontWeight:'900'},offlineText:{color:'#6d28d9',fontSize:10,lineHeight:15,marginTop:2},state:{marginTop:28,minHeight:230,borderRadius:22,borderWidth:1,borderColor:'#e5e7eb',backgroundColor:'#fafafa',alignItems:'center',justifyContent:'center',padding:26},icon:{fontSize:32,marginBottom:15},cardTitle:{color:'#111827',fontSize:19,fontWeight:'900',textAlign:'center'},cardCopy:{color:'#6b7280',textAlign:'center',lineHeight:20,marginTop:9},primary:{minWidth:180,height:50,borderRadius:15,backgroundColor:'#7c3aed',alignItems:'center',justifyContent:'center',marginTop:18,paddingHorizontal:18},primaryText:{color:'#fff',fontWeight:'900'},secondary:{minWidth:180,height:48,borderRadius:15,borderWidth:1,borderColor:'#d1d5db',alignItems:'center',justifyContent:'center',marginTop:9},secondaryText:{color:'#111827',fontWeight:'800'},quickRow:{flexDirection:'row',justifyContent:'flex-end',gap:8,marginTop:20},ordersButton:{borderRadius:13,borderWidth:1,borderColor:'#ddd6fe',backgroundColor:'#f5f3ff',paddingHorizontal:14,paddingVertical:10},ordersText:{color:'#7c3aed',fontSize:12,fontWeight:'900'},inlineError:{marginTop:12,borderRadius:12,backgroundColor:'#fef2f2',borderWidth:1,borderColor:'#fecaca',padding:10},inlineErrorText:{color:'#b91c1c',fontSize:11,textAlign:'center'},filters:{flexDirection:'row',gap:8,marginTop:14},filter:{flex:1,borderRadius:999,borderWidth:1,borderColor:'#d1d5db',paddingVertical:9,alignItems:'center'},filterActive:{borderColor:'#7c3aed',backgroundColor:'#f3efff'},filterText:{color:'#6b7280',fontSize:11,fontWeight:'800'},filterTextActive:{color:'#7c3aed'},list:{marginTop:18,gap:14},card:{borderRadius:22,borderWidth:1,borderColor:'#e5e7eb',overflow:'hidden',backgroundColor:'#fff'},image:{width:'100%',height:140,backgroundColor:'#f3f4f6'},body:{padding:17},row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:10},type:{color:'#7c3aed',fontSize:10,fontWeight:'900',textTransform:'uppercase',letterSpacing:1},badge:{borderRadius:999,backgroundColor:'#f3f4f6',paddingHorizontal:9,paddingVertical:6},validBadge:{backgroundColor:'#ecfdf5'},badgeText:{color:'#4b5563',fontSize:8,fontWeight:'900'},validText:{color:'#166534'},eventTitle:{color:'#111827',fontSize:21,fontWeight:'900',marginTop:10},meta:{color:'#6b7280',fontSize:12,lineHeight:18,marginTop:4},bottom:{marginTop:14,paddingTop:12,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'#e5e7eb',flexDirection:'row',justifyContent:'space-between',alignItems:'center'},ticketNo:{color:'#111827',fontSize:11,fontWeight:'900'},orderNo:{color:'#6b7280',fontSize:9,marginTop:3},open:{color:'#7c3aed',fontSize:12,fontWeight:'900'}});

import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';
import {nativeMoney} from '@/lib/international-market';

type EventItem = { id:string; title:string; date:string; venue:string; location:string; status:string; category:string; capacity:number; ticketsSold:number; revenue:number; pricingCurrency:string };
type DashboardResponse = { success:true; events:EventItem[]; promoter?: { country: string; currency: string } };
type Filter = 'ACTIVE' | 'CANCELLED' | 'ALL';

export default function PromoterEventsScreen(){
  const {user,sessionToken}=useAuth();const [events,setEvents]=useState<EventItem[]>([]);const [loading,setLoading]=useState(true);const [refreshing,setRefreshing]=useState(false);const [error,setError]=useState('');const [filter,setFilter]=useState<Filter>('ACTIVE');
  const [showTemplates, setShowTemplates] = useState(false);
  const load=useCallback(async(refresh=false)=>{if(!sessionToken||user?.role!=='PROMOTER')return;try{refresh?setRefreshing(true):setLoading(true);setError('');const data=await apiRequest<DashboardResponse>('/api/mobile/promoter/dashboard',{},sessionToken);setEvents(data.events||[]);
    setShowTemplates(data.promoter?.country === 'GB' && data.promoter.currency === 'GBP');
  }catch(err){setError(err instanceof Error?err.message:'Unable to load events.');}finally{setLoading(false);setRefreshing(false);}},[sessionToken,user?.role]);
  useEffect(()=>{void load();},[load]);
  const visible=useMemo(()=>events.filter(event=>filter==='ALL'||(filter==='CANCELLED'?event.status==='CANCELLED':event.status!=='CANCELLED')),[events,filter]);
  return <View style={styles.screen}><SafeAreaView edges={['top']} style={styles.safeArea}><ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>void load(true)} tintColor="#7c3aed" colors={['#7c3aed']}/>}>
    <View style={styles.topBar}><Pressable style={styles.back} onPress={()=>router.back()}><Text style={styles.backText}>‹</Text></Pressable><Text style={styles.topTitle}>Events</Text><Pressable style={styles.add} onPress={()=>router.push('/promoter/create-event')}><Text style={styles.addText}>＋</Text></Pressable></View>
    <Text style={styles.eyebrow}>PROMOTER PORTAL</Text><Text style={styles.title}>Your Events</Text><Text style={styles.copy}>Track status, sales and revenue. Tap an event to manage or edit it.</Text>
    {showTemplates && <Pressable accessibilityRole="button" style={templateStyles.link}
      onPress={() => router.push('/promoter/seating-templates')}>
      <View style={templateStyles.copy}>
        <Text style={templateStyles.heading}>Seating templates</Text>
        <Text style={templateStyles.sub}>Preview a venue layout or use it for a new event</Text>
      </View>
      <Text style={templateStyles.arrow}>›</Text>
    </Pressable>}
    <View style={styles.filters}>{(['ACTIVE','CANCELLED','ALL'] as Filter[]).map(value=><Pressable key={value} onPress={()=>setFilter(value)} style={[styles.filter,filter===value&&styles.filterActive]}><Text style={[styles.filterText,filter===value&&styles.filterTextActive]}>{value==='ACTIVE'?'Active':value==='CANCELLED'?'Cancelled':'All'}</Text></Pressable>)}</View>
    {loading?<View style={styles.state}><ActivityIndicator size="large" color="#7c3aed"/></View>:error?<View style={styles.state}><Text style={styles.error}>{error}</Text></View>:events.length===0?<View style={styles.state}><Text style={styles.emptyTitle}>No events yet</Text><Text style={styles.emptyCopy}>Create your first event from the OutNow mobile app.</Text><Pressable style={styles.primary} onPress={()=>router.push('/promoter/create-event')}><Text style={styles.primaryText}>Create event</Text></Pressable></View>:visible.length===0?<View style={styles.state}><Text style={styles.emptyTitle}>No {filter==='ACTIVE'?'active':filter.toLowerCase()} events</Text><Text style={styles.emptyCopy}>{filter==='CANCELLED'?'Cancelled events are kept here for your records.':'Try another event filter or create a new event.'}</Text></View>:<View style={styles.list}>{visible.map(event=><Pressable key={event.id} style={[styles.card,event.status==='CANCELLED'&&styles.cancelledCard]} onPress={()=>router.push({pathname:'/promoter/event/[id]',params:{id:event.id}})}><View style={styles.titleRow}><View style={{flex:1}}><Text style={[styles.status,event.status==='CANCELLED'&&styles.cancelledStatus]}>{event.status.replace(/_/g,' ')}</Text><Text style={styles.eventTitle}>{event.title}</Text><Text style={styles.meta}>{new Date(event.date).toLocaleDateString('en-GB')} · {event.venue}</Text></View><Text style={styles.chevron}>›</Text></View><View style={styles.row}><Text style={styles.metric}>{event.ticketsSold}/{event.capacity} sold</Text><Text style={styles.revenue}>{nativeMoney(event.revenue,event.pricingCurrency)}</Text></View></Pressable>)}</View>}<View style={{height:40}}/>
  </ScrollView></SafeAreaView></View>;
}
const templateStyles = StyleSheet.create({
  link: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#131d35', borderRadius: 16, padding: 16, marginVertical: 12, gap: 10 },
  copy: { flex: 1, gap: 4 },
  heading: { fontSize: 16, fontWeight: '700', color: '#fff' },
  sub: { fontSize: 13, lineHeight: 18, color: '#c3cee4' },
  arrow: { color: '#c2baff', fontSize: 24 },
});

const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},safeArea:{flex:1},content:{paddingHorizontal:18},topBar:{height:58,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},back:{width:40,height:40,borderRadius:20,borderWidth:1,borderColor:'#e5e7eb',backgroundColor:'#f9fafb',alignItems:'center',justifyContent:'center'},backText:{color:'#111827',fontSize:34,lineHeight:36,marginTop:-3},topTitle:{color:'#111827',fontSize:15,fontWeight:'800'},add:{width:40,height:40,borderRadius:20,backgroundColor:'#7c3aed',alignItems:'center',justifyContent:'center'},addText:{color:'#fff',fontSize:24,fontWeight:'700',marginTop:-2},eyebrow:{color:'#7c3aed',fontSize:11,fontWeight:'900',letterSpacing:1.8,marginTop:16},title:{color:'#111827',fontSize:34,fontWeight:'900',marginTop:8},copy:{color:'#6b7280',fontSize:14,lineHeight:21,marginTop:8},filters:{flexDirection:'row',gap:8,marginTop:18},filter:{flex:1,height:38,borderRadius:19,borderWidth:1,borderColor:'#e5e7eb',alignItems:'center',justifyContent:'center'},filterActive:{borderColor:'#7c3aed',backgroundColor:'#f3efff'},filterText:{fontSize:10,fontWeight:'900',color:'#6b7280'},filterTextActive:{color:'#7c3aed'},state:{minHeight:240,marginTop:26,borderRadius:20,borderWidth:1,borderColor:'#e5e7eb',backgroundColor:'#fafafa',alignItems:'center',justifyContent:'center',padding:24},error:{color:'#dc2626',textAlign:'center'},emptyTitle:{color:'#111827',fontSize:19,fontWeight:'900'},emptyCopy:{color:'#6b7280',textAlign:'center',marginTop:7,lineHeight:20},primary:{height:48,borderRadius:14,backgroundColor:'#7c3aed',alignItems:'center',justifyContent:'center',paddingHorizontal:22,marginTop:18},primaryText:{color:'#fff',fontWeight:'900'},list:{gap:11,marginTop:20},card:{borderRadius:18,borderWidth:1,borderColor:'#e5e7eb',backgroundColor:'#fff',padding:16},cancelledCard:{borderColor:'#fecaca',backgroundColor:'#fffafa'},titleRow:{flexDirection:'row',alignItems:'center'},status:{color:'#7c3aed',fontSize:9,fontWeight:'900',letterSpacing:1,textTransform:'uppercase'},cancelledStatus:{color:'#b91c1c'},eventTitle:{color:'#111827',fontSize:18,fontWeight:'900',marginTop:6},meta:{color:'#6b7280',fontSize:12,marginTop:6},chevron:{fontSize:30,color:'#9ca3af',marginLeft:8},row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'#e5e7eb',marginTop:14,paddingTop:12},metric:{color:'#6b7280',fontSize:12,fontWeight:'700'},revenue:{color:'#111827',fontSize:13,fontWeight:'900'}});

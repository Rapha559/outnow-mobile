import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';
import {nativeMoney,dateInVenueZone} from '@/lib/international-market';

type DashboardEvent={id:string;title:string;date:string;venue:string;status:string;capacity:number;ticketsSold:number;revenue:number;pricingCurrency:string};
type NextPayout={amount:number;expectedAt:string;status:'PROCESSING'|'READY'|'BLOCKED'|'SCHEDULED';eventCount:number;eventTitles:string[]}|null;
type DashboardResponse={success:true;accountFinance?:{
  currency:string;grossSales:number;bookingFees:number|null;commission:number|null;
  refunds:number;netEarnings:number|null;paidOrders:number;refundDataIncomplete:boolean;
};promoter:{country:string;currency:string;timeZone:string;businessName:string;isVerified:boolean;stripeConnected:boolean;stripeOnboardingDone:boolean;stripeChargesEnabled:boolean;stripePayoutsEnabled:boolean;businessProfileComplete:boolean;taxpayerInfoComplete:boolean;readyToSellAndReceivePayouts:boolean};nativeCurrencyBalances:Array<{currency:string;earned:string;payoutReady:string;payoutStatus:string}>;
 revenueByCurrency:Record<string,{grossSales:number;bookingFees:number;commission:number;refunds:number;paidOrders:number}>;
 nativeLiveSalesEnabled:boolean;
 stats:{totalEvents:number;ticketsSold:number;paidOrders:number;grossSales:number;bookingFees:number;commission:number;refunds:number;promoterRefundDebit:number;netPayout:number;refundRate:number;checkedIn:number};payout:{pending:number;available:number;processing:number;paid:number};nextPayout:NextPayout;events:DashboardEvent[]};

const money=(v:number)=>`£${v.toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const date=(v:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric'}).format(new Date(v));
const dateTime=(v:string)=>new Intl.DateTimeFormat('en-GB',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',timeZoneName:'short'}).format(new Date(v));

export default function PromoterDashboardScreen(){
  const dark = useColorScheme() === 'dark';
  const {user,sessionToken,loading:authLoading}=useAuth();
  const [data,setData]=useState<DashboardResponse|null>(null);
  const [loading,setLoading]=useState(true);const [refreshing,setRefreshing]=useState(false);const [error,setError]=useState('');
  const load=useCallback(async(refresh=false)=>{if(!sessionToken||user?.role!=='PROMOTER')return;try{refresh?setRefreshing(true):setLoading(true);setError('');setData(await apiRequest<DashboardResponse>('/api/mobile/promoter/dashboard',{},sessionToken));}catch(e){setError(e instanceof Error?e.message:'Unable to load dashboard.');}finally{setLoading(false);setRefreshing(false);}},[sessionToken,user?.role]);
  useEffect(()=>{if(!authLoading&&user?.role==='PROMOTER')void load();else if(!authLoading)setLoading(false);},[authLoading,user?.role,load]);
  const market=data?.promoter.currency??'GBP';
  const isInternational=market!=='GBP';
  const finance=data?.accountFinance;
  const formatAccount=(value:number|null|undefined)=>value==null?'Not available':nativeMoney(value,market);
  const nativeBalance=data?.nativeCurrencyBalances.find(balance=>balance.currency===market);
  const nativeRevenue=data?.revenueByCurrency[market];
  const upcoming=useMemo(()=>{const now=Date.now();return (data?.events||[]).filter(e=>new Date(e.date).getTime()>=now).sort((a,b)=>+new Date(a.date)-+new Date(b.date));},[data?.events]);

  if(authLoading||loading)return <View style={s.screen}><SafeAreaView style={s.center}><ActivityIndicator size="large" color="#7c3aed"/></SafeAreaView></View>;
  if(!user||user.role!=='PROMOTER')return <View style={s.screen}><SafeAreaView style={s.center}><Text style={s.h2}>Promoter access required</Text></SafeAreaView></View>;

  return <View style={s.screen}><SafeAreaView edges={['top']} style={{flex:1}}><ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>void load(true)} tintColor="#7c3aed"/>}>
    <View style={s.top}><Pressable accessibilityRole="button" accessibilityLabel="Go back" style={[s.circle, dark && { backgroundColor:'#21192e', borderColor:'#685680' }]} onPress={()=>router.back()}><Text style={[s.back, { color: dark ? '#f8f5ff' : '#111827' }]}>‹</Text></Pressable><Text style={s.topTitle}>Promoter</Text><View style={{width:40}}/></View>
    <Text style={s.eyebrow}>PROMOTER PORTAL</Text><Text style={s.title}>Dashboard</Text><Text style={s.sub}>{data?.promoter.businessName||user.name}</Text>
    {!!error&&<View style={s.error}><Text style={s.errorText}>{error}</Text></View>}
    {data&&<>
      <View style={[s.status,data.promoter.readyToSellAndReceivePayouts&&s.statusReady, dark && (data.promoter.readyToSellAndReceivePayouts
        ? { backgroundColor:'#142b23',borderColor:'#32664b' }
        : { backgroundColor:'#30251a',borderColor:'#86662d' })]}><View style={{flex:1}}><Text style={[s.eyebrowSmall,dark && {color:'#d7adff'}]}>ACCOUNT STATUS</Text><Text style={[s.h3,dark && {color:'#fffaf0'}]}>{isInternational?'International verification · live sales locked':data.promoter.readyToSellAndReceivePayouts?'Ready to sell & receive payouts':'Setup incomplete'}</Text><Text style={[s.meta,dark && {color:'#e4d8c7'}]}>{isInternational?'Stripe test readiness does not authorise live native-currency sales or transfers.':data.promoter.readyToSellAndReceivePayouts?'Your promoter account is fully set up.':'Complete the items below before your account is fully ready.'}</Text></View><View style={[s.dot,data.promoter.readyToSellAndReceivePayouts&&s.dotGood]}/></View>

      <Text style={s.section}>Account setup</Text>
      <View style={s.setupCard}>
        <SetupItem title="Business profile" detail="Your organiser/business details" complete={data.promoter.businessProfileComplete} onPress={()=>router.push('/settings/business' as never)}/>
        <SetupItem title={isInternational?"Stripe seller tax checks":"Taxpayer info"} detail={isInternational?"Country-specific verification through Stripe":"Legal seller and tax information"} complete={data.promoter.taxpayerInfoComplete} onPress={()=>router.push('/promoter/taxpayer' as never)}/>
        <SetupItem title="Stripe connected" detail="Connect a Stripe Express account" complete={data.promoter.stripeConnected} onPress={()=>router.push('/promoter/payouts' as never)}/>
        <SetupItem title="Stripe onboarding" detail="Complete Stripe identity and business checks" complete={data.promoter.stripeOnboardingDone} onPress={()=>router.push('/promoter/payouts' as never)}/>
        <SetupItem title="Charges enabled" detail="Stripe can accept customer payments" complete={data.promoter.stripeChargesEnabled} onPress={()=>router.push('/promoter/payouts' as never)}/>
        <SetupItem title="Payouts enabled" detail="Stripe can receive your promoter payouts" complete={data.promoter.stripePayoutsEnabled} onPress={()=>router.push('/promoter/payouts' as never)} last/>
      </View>

      <View style={s.grid}><Stat label="Events" value={String(data.stats.totalEvents)}/><Stat label="Tickets sold" value={String(data.stats.ticketsSold)}/><Stat label="Gross sales" value={formatAccount(finance?.grossSales)}/><Stat label="Net revenue" value={formatAccount(finance?.netEarnings)}/><Stat label="Orders" value={String(finance?.paidOrders??0)}/><Stat label="Checked in" value={String(data.stats.checkedIn)}/></View>

      <Text style={s.section}>Finance snapshot · {market}</Text>
      <View style={s.card}>
        <Line label="Gross sales" value={formatAccount(finance?.grossSales)}/>
        <Line label="Booking fees" value={formatAccount(finance?.bookingFees)}/>
        <Line label="OutNow commission" value={formatAccount(finance?.commission)}/>
        <Line label="Customer refunds" value={formatAccount(finance?.refunds)}/>
        <View style={s.divider}/>
        <Line label="Net promoter earnings" value={formatAccount(finance?.netEarnings)} strong/>
        {finance?.refundDataIncomplete&&<Text style={s.blocked}>Some refunds are missing their original currency amount.</Text>}
        <Text style={s.note}>All amounts shown here are recorded in {market}; no exchange conversion is applied.</Text>
      </View>
      {isInternational&&<View style={s.card}>
        <Text style={s.sectionNoMargin}>Payout eligibility · {market}</Text>
        <Line label="Unpaid promoter earnings" value={market==='NGN'?'Not available':nativeMoney(Number(nativeBalance?.earned||0),market)}/>
        <Line label="Stripe transfer-ready" value={market==='NGN'?'Not available':nativeMoney(Number(nativeBalance?.payoutReady||0),market)}/>
        <Text style={s.blocked}>Native {market} transfers are not yet enabled. No bank payout is promised.</Text>
      </View>}
{!isInternational&&<>      <Text style={s.section}>Next payout</Text><View style={s.payoutCard}>{data.nextPayout?<><View style={s.row}><View><Text style={s.eyebrowSmall}>FORECAST</Text><Text style={s.payoutAmount}>{money(data.nextPayout.amount)}</Text></View><View style={[s.badge,data.nextPayout.status==='BLOCKED'&&s.badgeBad]}><Text style={[s.badgeText,data.nextPayout.status==='BLOCKED'&&s.badgeTextBad]}>{data.nextPayout.status}</Text></View></View><Text style={s.payoutDate}>{dateTime(data.nextPayout.expectedAt)}</Text><Text style={s.meta}>{data.nextPayout.eventCount} event{data.nextPayout.eventCount===1?'':'s'} included{data.nextPayout.eventTitles.length?` · ${data.nextPayout.eventTitles.slice(0,2).join(', ')}`:''}</Text>{data.nextPayout.status==='BLOCKED'&&<Text style={s.blocked}>Complete Stripe payout setup before this money can be sent.</Text>}<Pressable style={s.purpleButton} onPress={()=>router.push('/promoter/payouts')}><Text style={s.buttonText}>View payout details</Text></Pressable></>:<><Text style={s.h3}>No payout scheduled</Text><Text style={s.meta}>A forecast appears after an event has eligible promoter funds.</Text></>}</View>

</>}
      {isInternational&&<View style={s.payoutCard}>
        <Text style={s.sectionNoMargin}>Next {market} payout</Text>
        <Text style={s.h3}>Not scheduled</Text>
        <Text style={s.meta}>Settlement and live transfer eligibility are not yet enabled for this currency.</Text>
      </View>}
      <Text style={s.section}>Promoter tools</Text><View style={s.tools}><Tool title="Promoter profile & reviews" sub="Audience, reputation and verified customer feedback" route="/promoter/profile"/><Tool title="Analytics" sub="Revenue, conversion, refunds and comparison" route="/promoter/analytics"/><Tool title="AI sales insights" sub="Ask questions and identify events that need attention" route="/promoter/insights"/><Tool title="Reports & CSV exports" sub="Download secure sales reports for your records" route="/promoter/reports"/><Tool title="Events" sub="Create and manage events" route="/promoter/events"/><Tool title="Staff" sub="Assign scanner access to your event team" route="/promoter/staff"/><Tool title="Orders" sub="Customer purchases and refunds" route="/promoter/orders"/><Tool title="Attendees" sub="Check-ins and ticket holders" route="/promoter/attendees"/><Tool title="Payouts & Stripe" sub="Balances and payout timing" route="/promoter/payouts"/></View>

      {!isInternational&&<><Text style={s.section}>Payout balance · GBP</Text><View style={s.card}><Line label="Pending" value={money(data.payout.pending)}/><Line label="Available" value={money(data.payout.available)}/><Line label="Processing" value={money(data.payout.processing)}/><Line label="Paid out" value={money(data.payout.paid)}/></View></>}

      <View style={s.sectionHead}><Text style={s.sectionNoMargin}>Upcoming events</Text><Text style={s.count}>{upcoming.length}</Text></View>{upcoming.length===0?<View style={s.empty}><Text style={s.h3}>No upcoming events</Text></View>:<View style={{gap:10}}>{upcoming.slice(0,6).map(e=><Pressable key={e.id} style={s.event} onPress={()=>router.push({pathname:'/promoter/event/[id]',params:{id:e.id}})}><Text style={s.eventStatus}>{e.status.replace(/_/g,' ')}</Text><Text style={s.eventTitle}>{e.title}</Text><Text style={s.meta}>{dateInVenueZone(e.date,data.promoter.timeZone)} · {e.venue}</Text><View style={s.eventBottom}><Text style={s.meta}>{e.ticketsSold}/{e.capacity} sold</Text><Text style={s.eventMoney}>{nativeMoney(e.revenue,e.pricingCurrency)}</Text></View></Pressable>)}</View>}
    </>}
    <View style={{height:50}}/>
  </ScrollView></SafeAreaView></View>;
}

function Stat({label,value}:{label:string;value:string}){return <View style={s.stat}><Text style={s.statLabel}>{label}</Text><Text style={s.statValue}>{value}</Text></View>}
function Line({label,value,strong=false}:{label:string;value:string;strong?:boolean}){return <View style={s.line}><Text style={[s.lineLabel,strong&&s.strong]}>{label}</Text><Text style={[s.lineValue,strong&&s.strong]}>{value}</Text></View>}
function Tool({title,sub,route}:{title:string;sub:string;route:string}){return <Pressable style={s.tool} onPress={()=>router.push(route as never)}><View style={{flex:1}}><Text style={s.toolTitle}>{title}</Text><Text style={s.meta}>{sub}</Text></View><Text style={s.chev}>›</Text></Pressable>}
function SetupItem({title,detail,complete,onPress,last=false}:{title:string;detail:string;complete:boolean;onPress:()=>void;last?:boolean}){return <Pressable style={[s.setupRow,last&&s.setupRowLast]} onPress={onPress}><View style={[s.setupIcon,complete?s.setupIconGood:s.setupIconWarn]}><Text style={[s.setupIconText,complete?s.setupIconTextGood:s.setupIconTextWarn]}>{complete?'✓':'!'}</Text></View><View style={{flex:1}}><Text style={s.setupTitle}>{title}</Text><Text style={s.setupDetail}>{detail}</Text></View><View style={{alignItems:'flex-end'}}><Text style={[s.setupState,complete?s.setupStateGood:s.setupStateWarn]}>{complete?'Complete':'Action needed'}</Text><Text style={s.setupChevron}>›</Text></View></Pressable>}

const s=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},center:{flex:1,alignItems:'center',justifyContent:'center',padding:24},content:{paddingHorizontal:18},top:{height:58,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},circle:{width:40,height:40,borderRadius:20,borderWidth:1,borderColor:'#e5e7eb',alignItems:'center',justifyContent:'center'},back:{fontSize:34,lineHeight:36,marginTop:-3},topTitle:{fontWeight:'900',color:'#111827'},eyebrow:{color:'#7c3aed',fontSize:11,fontWeight:'900',letterSpacing:1.8,marginTop:10},eyebrowSmall:{color:'#7c3aed',fontSize:9,fontWeight:'900',letterSpacing:1.2},title:{fontSize:34,fontWeight:'900',color:'#111827',marginTop:8},sub:{color:'#6b7280',fontSize:14,marginTop:6},h2:{fontSize:22,fontWeight:'900',color:'#111827'},h3:{fontSize:16,fontWeight:'900',color:'#111827',marginTop:5},meta:{color:'#6b7280',fontSize:11,lineHeight:17,marginTop:4},status:{marginTop:22,borderRadius:18,borderWidth:1,borderColor:'#fde68a',backgroundColor:'#fffbeb',padding:16,flexDirection:'row',alignItems:'center',gap:12},statusReady:{borderColor:'#bbf7d0',backgroundColor:'#f0fdf4'},dot:{width:12,height:12,borderRadius:6,backgroundColor:'#f59e0b'},dotGood:{backgroundColor:'#22c55e'},setupCard:{borderRadius:18,borderWidth:1,borderColor:'#e5e7eb',overflow:'hidden',backgroundColor:'#fff'},setupRow:{minHeight:76,paddingHorizontal:14,paddingVertical:12,flexDirection:'row',alignItems:'center',gap:11,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#e5e7eb'},setupRowLast:{borderBottomWidth:0},setupIcon:{width:32,height:32,borderRadius:16,alignItems:'center',justifyContent:'center'},setupIconGood:{backgroundColor:'#ecfdf5'},setupIconWarn:{backgroundColor:'#fff7ed'},setupIconText:{fontWeight:'900',fontSize:14},setupIconTextGood:{color:'#059669'},setupIconTextWarn:{color:'#d97706'},setupTitle:{fontSize:13,fontWeight:'900',color:'#111827'},setupDetail:{fontSize:10,lineHeight:15,color:'#6b7280',marginTop:3},setupState:{fontSize:10,fontWeight:'900'},setupStateGood:{color:'#059669'},setupStateWarn:{color:'#d97706'},setupChevron:{fontSize:20,color:'#9ca3af',lineHeight:20,marginTop:2},grid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',rowGap:10,marginTop:20},stat:{width:'48%',minHeight:96,borderRadius:17,borderWidth:1,borderColor:'#e5e7eb',padding:14,justifyContent:'space-between'},statLabel:{color:'#6b7280',fontSize:11,fontWeight:'700'},statValue:{color:'#111827',fontSize:20,fontWeight:'900'},section:{fontSize:21,fontWeight:'900',color:'#111827',marginTop:28,marginBottom:10},sectionNoMargin:{fontSize:21,fontWeight:'900',color:'#111827'},card:{borderRadius:18,borderWidth:1,borderColor:'#e5e7eb',padding:16,backgroundColor:'#fafafa'},line:{flexDirection:'row',justifyContent:'space-between',gap:12,paddingVertical:7},lineLabel:{color:'#6b7280',fontSize:12,fontWeight:'700'},lineValue:{color:'#111827',fontSize:12,fontWeight:'900'},strong:{fontSize:14,color:'#111827',fontWeight:'900'},divider:{height:1,backgroundColor:'#e5e7eb',marginVertical:6},note:{color:'#6b7280',fontSize:10,lineHeight:15,marginTop:8},payoutCard:{borderRadius:20,borderWidth:1,borderColor:'#ddd6fe',backgroundColor:'#faf5ff',padding:18},row:{flexDirection:'row',justifyContent:'space-between',alignItems:'flex-start',gap:12},payoutAmount:{fontSize:31,fontWeight:'900',color:'#6d28d9',marginTop:6},payoutDate:{fontSize:13,fontWeight:'900',color:'#111827',marginTop:12},badge:{borderRadius:999,backgroundColor:'#ede9fe',paddingHorizontal:10,paddingVertical:6},badgeText:{color:'#6d28d9',fontSize:9,fontWeight:'900'},badgeBad:{backgroundColor:'#fef2f2'},badgeTextBad:{color:'#b91c1c'},blocked:{color:'#b91c1c',fontSize:10,lineHeight:15,marginTop:8},purpleButton:{alignSelf:'flex-start',backgroundColor:'#7c3aed',borderRadius:12,paddingHorizontal:14,paddingVertical:10,marginTop:14},buttonText:{color:'#fff',fontSize:11,fontWeight:'900'},tools:{borderRadius:18,borderWidth:1,borderColor:'#e5e7eb',overflow:'hidden'},tool:{minHeight:68,paddingHorizontal:16,flexDirection:'row',alignItems:'center',borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#e5e7eb'},toolTitle:{fontWeight:'900',color:'#111827'},chev:{fontSize:28,color:'#9ca3af'},sectionHead:{marginTop:28,marginBottom:10,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},count:{color:'#7c3aed',fontWeight:'900'},empty:{minHeight:120,borderRadius:18,borderWidth:1,borderColor:'#e5e7eb',alignItems:'center',justifyContent:'center'},event:{borderRadius:18,borderWidth:1,borderColor:'#e5e7eb',padding:16},eventStatus:{color:'#7c3aed',fontSize:9,fontWeight:'900',letterSpacing:1},eventTitle:{fontSize:17,fontWeight:'900',color:'#111827',marginTop:5},eventBottom:{marginTop:12,paddingTop:10,borderTopWidth:StyleSheet.hairlineWidth,borderBottomColor:'#e5e7eb',flexDirection:'row',justifyContent:'space-between'},eventMoney:{fontWeight:'900',color:'#111827'},error:{marginTop:16,borderRadius:16,backgroundColor:'#fef2f2',padding:14},errorText:{color:'#b91c1c',fontSize:12}});

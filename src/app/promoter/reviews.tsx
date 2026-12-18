import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';

type Review = { id:string; rating:number; comment:string|null; status:string; createdAt:string; customerName:string; event:{id:string;title:string} };
type Reviews = { page:number; hasMore:boolean; total:number; averageRating:number|null; eventsReviewed:number; wouldAttendAgain:number|null; punctuality:number|null; venueQuality:number|null; valueForMoney:number|null; atmosphere:number|null; reviews:Review[] };

const rating = (value:number|null|undefined) => value == null ? '—' : `${value.toFixed(1)}/5`;

export default function PromoterReviews() {
  const {sessionToken,user}=useAuth();
  const [data,setData]=useState<Reviews|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const load=useCallback(async(page=1)=>{
    if(!sessionToken||user?.role!=='PROMOTER')return;
    setLoading(true);setError('');
    try {
      const next=await apiRequest<Reviews>(`/api/mobile/promoter/reviews?page=${page}`,{},sessionToken);
      setData(previous=>page===1||!previous?next:{...next,reviews:[...previous.reviews,...next.reviews.filter(item=>!previous.reviews.some(review=>review.id===item.id))]});
    } catch(err) {setError(err instanceof Error?err.message:'Unable to load reviews.');}
    finally {setLoading(false);}
  },[sessionToken,user?.role]);
  useFocusEffect(useCallback(()=>{setData(null);void load();},[load]));
  return <SafeAreaView style={styles.screen}>
    <View style={styles.top}><Pressable accessibilityLabel="Go back" onPress={()=>router.canGoBack()?router.back():router.replace('/promoter/dashboard')}><Text style={styles.back}>‹ Back</Text></Pressable><Text style={styles.heading}>Event reviews</Text><View style={{width:52}}/></View>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={()=>void load()}/>}>
      <Text style={styles.title}>Customer feedback</Text><Text style={styles.copy}>See reviews and reputation for your own events. Ratings include approved reviews only.</Text>
      {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {!data&&loading?<ActivityIndicator/>:data&&<>
        <View style={styles.grid}>{([
          ['Total reviews',String(data.total)],['Average rating',rating(data.averageRating)],['Would attend again',data.wouldAttendAgain==null?'—':`${data.wouldAttendAgain}%`],['Events reviewed',String(data.eventsReviewed)],['Punctuality',rating(data.punctuality)],['Venue quality',rating(data.venueQuality)],['Value for money',rating(data.valueForMoney)],['Atmosphere',rating(data.atmosphere)]
        ]).map(([label,value])=><View key={label} style={styles.metric}><Text style={styles.copy}>{label}</Text><Text style={styles.heading}>{value}</Text></View>)}</View>
        {data.reviews.length===0?<Text style={styles.copy}>No customer reviews yet.</Text>:data.reviews.map(review=><View key={review.id} style={styles.card}><Text style={styles.copy}>{review.event.title}</Text><Text style={styles.heading}>{review.customerName}</Text><Text style={styles.copy}>{review.rating}/5 · {review.status.replace(/_/g,' ')} · {new Date(review.createdAt).toLocaleDateString('en-GB')}</Text><Text style={styles.body}>{review.comment||'Rating only — no written comment.'}</Text></View>)}
        {data.hasMore&&<Pressable disabled={loading} style={styles.button} onPress={()=>void load(data.page+1)}><Text style={styles.buttonText}>Load more</Text></Pressable>}
      </>}
      {!data&&!loading&&!!error&&<Pressable style={styles.button} onPress={()=>void load()}><Text style={styles.buttonText}>Try again</Text></Pressable>}
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},top:{height:58,paddingHorizontal:18,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},back:{color:'#111827',fontSize:16,fontWeight:'700'},content:{padding:18,gap:14,paddingBottom:48},title:{fontSize:30,fontWeight:'900',color:'#111827'},heading:{fontSize:16,fontWeight:'800',color:'#111827'},body:{fontSize:15,lineHeight:22,color:'#111827'},copy:{fontSize:13,lineHeight:19,color:'#6b7280'},grid:{flexDirection:'row',flexWrap:'wrap',gap:10},metric:{width:'48%',borderWidth:1,borderColor:'#e5e7eb',padding:14,borderRadius:12,gap:6},card:{borderWidth:1,borderColor:'#e5e7eb',borderRadius:14,padding:16,gap:6},error:{color:'#b91c1c'},button:{backgroundColor:'#111827',padding:14,borderRadius:10,alignItems:'center'},buttonText:{color:'#fff',fontWeight:'700'}});

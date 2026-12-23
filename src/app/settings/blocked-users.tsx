import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';
import { publishBlockMutation } from '@/lib/social-sync';

type BlockedUser={userId:string;name:string;createdAt:string};
type Response={success:true;blockedUsers:BlockedUser[];hasMore:boolean};
export default function BlockedUsersScreen(){
  const {sessionToken}=useAuth();
  const [users,setUsers]=useState<BlockedUser[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState<string|null>(null);
  const [error,setError]=useState('');
  const [page,setPage]=useState(1);
  const [hasMore,setHasMore]=useState(false);
  const generation=useRef(0);
  const load=useCallback(async(nextPage=1)=>{
    const current=++generation.current;
    setLoading(true);setError('');
    if(!sessionToken){setUsers([]);setHasMore(false);setLoading(false);return;}
    try{
      const result=await apiRequest<Response>('/api/content-safety/blocks?page='+nextPage,{},sessionToken);
      if(current!==generation.current)return;
      setUsers(existing=>nextPage===1?result.blockedUsers:[...existing,...result.blockedUsers.filter(row=>!existing.some(u=>u.userId===row.userId))]);
      setPage(nextPage);setHasMore(result.hasMore);
    }catch(e){if(current===generation.current)setError(e instanceof Error?e.message:'Unable to load blocked users.');}
    finally{if(current===generation.current)setLoading(false);}
  },[sessionToken]);
  useFocusEffect(useCallback(()=>{setUsers([]);void load();return()=>{generation.current++;};},[load]));
  function unblock(account:BlockedUser){
    if(!sessionToken||busy)return;
    Alert.alert('Unblock this user?','Their public content may appear again. This will not automatically follow them.',[
      {text:'Cancel',style:'cancel'},
      {text:'Unblock',onPress:()=>void(async()=>{
        setBusy(account.userId);setError('');
        try{
          await apiRequest('/api/content-safety/blocks/'+encodeURIComponent(account.userId),{method:'DELETE'},sessionToken);
          setUsers(rows=>rows.filter(row=>row.userId!==account.userId));
          publishBlockMutation({userId:account.userId,blocked:false});
          await load();
        }catch(e){setError(e instanceof Error?e.message:'Unable to unblock user.');}
        finally{setBusy(null);}
      })()}
    ]);
  }
  return <SafeAreaView style={styles.screen}>
    <View style={styles.top}><Pressable accessibilityRole="button" onPress={()=>router.back()}><Text style={styles.link}>‹ Settings</Text></Pressable><Text style={styles.title}>Blocked users</Text></View>
    <ScrollView contentContainerStyle={styles.body}>
      <Text style={styles.copy}>Blocking hides public content and prevents follows between you and the blocked user. Existing orders and tickets remain accessible.</Text>
      {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {!sessionToken?<Text style={styles.copy}>Sign in to manage blocking.</Text>:loading&&users.length===0?<ActivityIndicator color="#7c3aed"/>:users.length===0&&!error?<Text style={styles.copy}>You have not blocked any users.</Text>:users.map(account=><View key={account.userId} style={styles.row}><Text style={styles.name}>{account.name||'OutNow user'}</Text><Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={()=>unblock(account)} style={styles.button}><Text style={styles.link}>{busy===account.userId?'Updating…':'Unblock'}</Text></Pressable></View>)}
      {hasMore&&<Pressable accessibilityRole="button" disabled={loading||Boolean(busy)} style={styles.button} onPress={()=>void load(page+1)}><Text style={styles.link}>{loading?'Loading…':'Load more'}</Text></Pressable>}
      {!!error&&<Pressable accessibilityRole="button" onPress={()=>void load()}><Text style={styles.link}>Retry</Text></Pressable>}
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},top:{flexDirection:'row',alignItems:'center',gap:18,padding:20,borderBottomWidth:1,borderBottomColor:'#eee'},title:{color:'#111827',fontWeight:'900',fontSize:18},body:{padding:20,gap:14},copy:{color:'#4b5563',fontSize:14,lineHeight:21},row:{borderWidth:1,borderColor:'#e5e7eb',borderRadius:14,padding:14,flexDirection:'row',alignItems:'center',gap:12},name:{flex:1,color:'#111827',fontWeight:'800'},button:{padding:12,borderRadius:10,borderWidth:1,borderColor:'#ddd6fe',alignItems:'center'},link:{color:'#6d28d9',fontWeight:'800'},error:{color:'#b91c1c',fontWeight:'700'}});

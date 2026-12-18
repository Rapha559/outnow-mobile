import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';
import EventTicketScanner from '@/components/event-ticket-scanner';

export default function StaffScanner() {
  const {user,sessionToken,loading}=useAuth();
  const {eventId}=useLocalSearchParams<{eventId?:string}>();
  const [verified,setVerified]=useState<string|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let current=true;
    setVerified(null);setFailed(false);
    if(!sessionToken||user?.role!=='CUSTOMER'||!eventId)return;
    apiRequest<{assignments:Array<{event:{id:string};permissions:{checkIn:boolean}}>}>('/api/mobile/staff/access',{},sessionToken).then(data=>{
      if(!current)return;
      if(data.assignments.some(assignment=>assignment.event.id===eventId&&assignment.permissions.checkIn))setVerified(eventId);
      else setFailed(true);
    }).catch(()=>{if(current)setFailed(true);});
    return()=>{current=false;};
  },[eventId,sessionToken,user?.id,user?.role]);
  if(loading)return <View style={{flex:1,justifyContent:'center'}}><ActivityIndicator/></View>;
  if(!user||!sessionToken)return <Redirect href="/login"/>;
  if(user.role!=='CUSTOMER'||!eventId||failed)return <Redirect href="/staff"/>;
  if(verified!==eventId)return <View style={{flex:1,justifyContent:'center'}}><ActivityIndicator/></View>;
  return <EventTicketScanner/>;
}

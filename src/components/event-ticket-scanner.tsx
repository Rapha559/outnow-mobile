import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, useColorScheme, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth-context';
import { ApiRequestError, apiRequest } from '@/lib/api';
import { createTicketScanGate } from '@/lib/ticket-scan-gate';

type SeatInfo={section:string;row:string|null;number:string|null;kind:string};
type ScanResult={success:boolean;outcome?:'VALID'|'ALREADY_USED'|'INVALID';message?:string;error?:string;ticket?:{ticketNumber:string;ticketType:string;eventTitle:string;attendeeName:string;ticketStatus:string;seat?:SeatInfo|null};checkIn?:{checkedInAt?:string|null}};

export default function PromoterScannerScreen(){
  const params=useLocalSearchParams<{eventId?:string;staff?:string}>();
  const eventId=Array.isArray(params.eventId)?params.eventId[0]:params.eventId;
  const staffMode=(Array.isArray(params.staff)?params.staff[0]:params.staff)==='1';
  const {sessionToken,user}=useAuth();
  const dark=useColorScheme()==='dark';
  const colors=useMemo(()=>({bg:dark?'#080b12':'#fff',card:dark?'#11151f':'#fafafa',border:dark?'#252b38':'#e5e7eb',text:dark?'#f9fafb':'#111827',sub:dark?'#9ca3af':'#6b7280',soft:dark?'#171c27':'#f9fafb'}),[dark]);
  const [permission,requestPermission]=useCameraPermissions();const [locked,setLocked]=useState(false);const [working,setWorking]=useState(false);const [result,setResult]=useState<ScanResult|null>(null);const [scanCount,setScanCount]=useState(0);
  // Native camera callbacks can arrive before React commits setLocked(true).
  // The synchronous gate is authoritative; state only controls the UI.
  const scanGate=useRef(createTicketScanGate());
  const [scanGeneration,setScanGeneration]=useState(0);

  async function handleScan({data}:{data:string}){
    if(!eventId||!sessionToken||!scanGate.current.tryBegin(scanGeneration))return;
    setLocked(true);setWorking(true);setResult(null);
    try{
      const response=await apiRequest<ScanResult>('/api/check-in',{method:'POST',body:JSON.stringify({qrCode:data,eventId})},sessionToken);
      setResult(response);
      if(response.success){Vibration.vibrate(90);setScanCount(count=>count+1);}else Vibration.vibrate([0,80,70,120]);
    }catch(err){Vibration.vibrate([0,80,70,120]);const payload=err instanceof ApiRequestError&&err.data&&typeof err.data==='object'?err.data as ScanResult:null;setResult(payload?{...payload,success:false}:{success:false,outcome:'INVALID',error:err instanceof Error?err.message:'Unable to check in ticket.'});}finally{scanGate.current.finish(scanGeneration);setWorking(false);}
  }

  function scanNext(){
    const next=scanGate.current.rearm(scanGeneration);
    if(next===null)return;
    setScanGeneration(next);setResult(null);setLocked(false);
  }
  function goBackSafely(){if(router.canGoBack()){router.back();return;}router.replace(user?.role==='PROMOTER'?'/promoter/events':'/staff');}
  function seatLabel(seat?:SeatInfo|null){if(!seat)return'';const bits=[seat.section,seat.row?`Row ${seat.row}`:null,seat.number?`Seat ${seat.number}`:null].filter(Boolean);return bits.join(' · ');}

  if(!user||!sessionToken)return <View style={[styles.screen,{backgroundColor:colors.bg}]}><SafeAreaView style={styles.center}><Text style={[styles.title,{color:colors.text}]}>Sign in required</Text></SafeAreaView></View>;
  if(!eventId)return <View style={[styles.screen,{backgroundColor:colors.bg}]}><SafeAreaView style={styles.center}><Text style={[styles.title,{color:colors.text}]}>Choose an event first</Text><Text style={[styles.copy,{color:colors.sub}]}>{user.role==='PROMOTER'?'Open an event and tap Scan tickets.':'Open Staff Scanner and choose one of your assigned events.'}</Text><Pressable style={styles.button} onPress={()=>router.replace(user.role==='PROMOTER'?'/promoter/events':'/staff')}><Text style={styles.buttonText}>{user.role==='PROMOTER'?'Open events':'Open staff scanner'}</Text></Pressable></SafeAreaView></View>;
  if(!permission)return <View style={[styles.screen,{backgroundColor:colors.bg}]}><SafeAreaView style={styles.center}><ActivityIndicator size="large" color="#7c3aed"/></SafeAreaView></View>;
  if(!permission.granted)return <View style={[styles.screen,{backgroundColor:colors.bg}]}><SafeAreaView style={styles.center}><Text style={[styles.title,{color:colors.text}]}>Camera access needed</Text><Text style={[styles.copy,{color:colors.sub}]}>OutNow uses the camera to scan ticket QR codes at event check-in.</Text><Pressable style={styles.button} onPress={()=>void requestPermission()}><Text style={styles.buttonText}>Continue</Text></Pressable></SafeAreaView></View>;

  const scanColor=result?(result.outcome==='VALID'?'#22c55e':result.outcome==='ALREADY_USED'?'#f59e0b':'#ef4444'):'#ffffff';
  const resultHeading=result?.outcome==='VALID'?'VALID TICKET':result?.outcome==='ALREADY_USED'?'ALREADY USED':'INVALID TICKET';

  return <View style={[styles.screen,{backgroundColor:colors.bg}]}><SafeAreaView edges={['top']} style={styles.safe}><View style={styles.top}><Pressable style={[styles.circle,{borderColor:colors.border,backgroundColor:colors.soft}]} onPress={goBackSafely}><Text style={[styles.back,{color:colors.text}]}>‹</Text></Pressable><View style={{alignItems:'center'}}><Text style={[styles.topTitle,{color:colors.text}]}>{staffMode||user.role!=='PROMOTER'?'Staff Scanner':'Ticket Scanner'}</Text>{user.role!=='PROMOTER'&&<Text style={styles.staffLabel}>SCANNER ACCESS</Text>}</View><View style={[styles.countPill,{borderColor:colors.border,backgroundColor:colors.soft}]}><Text style={[styles.countText,{color:colors.text}]}>{scanCount}</Text></View></View><View style={styles.cameraWrap}><CameraView style={styles.camera} facing="back" barcodeScannerSettings={{barcodeTypes:['qr']}} onBarcodeScanned={locked?undefined:handleScan}/><View pointerEvents="none" style={styles.overlay}><View style={[styles.scanBox,{borderColor:scanColor}]}>{result&&!working&&<View style={[styles.scanState,result.outcome==='VALID'?styles.scanStateGood:styles.scanStateBad]}><Text style={styles.scanStateIcon}>{result.outcome==='VALID'?'✓':result.outcome==='ALREADY_USED'?'↺':'×'}</Text></View>}</View><Text style={styles.hint}>{working?'Checking ticket…':result?(result.outcome==='VALID'?'Entry approved':result.outcome==='ALREADY_USED'?'Already checked in':'Ticket not accepted'):'Place the ticket QR code inside the frame'}</Text></View></View><View style={styles.panel}>
    {working?<View style={[styles.result,{borderColor:colors.border,backgroundColor:colors.card}]}><ActivityIndicator color="#7c3aed"/><Text style={[styles.copy,{color:colors.sub}]}>Checking ticket…</Text></View>:result?<View style={[styles.result,result.outcome==='VALID'?styles.good:styles.bad]}><Text style={[styles.resultTitle,result.outcome==='VALID'?styles.goodText:styles.badText]}>{resultHeading}</Text><Text style={styles.resultMessage}>{result.message||result.error}</Text>{result.ticket&&<><Text style={styles.person}>{result.ticket.attendeeName}</Text><Text style={styles.resultMessage}>{result.ticket.eventTitle}</Text><Text style={styles.resultMessage}>{result.ticket.ticketType} · {result.ticket.ticketNumber}</Text>{result.ticket.seat&&<View style={styles.seatBadge}><Text style={styles.seatBadgeLabel}>RESERVED SEAT</Text><Text style={styles.seatBadgeValue}>{seatLabel(result.ticket.seat)}</Text></View>}{result.outcome==='ALREADY_USED'&&<Text style={styles.resultMessage}>Original check-in: {result.checkIn?.checkedInAt?new Date(result.checkIn.checkedInAt).toLocaleString():'Recorded previously'}</Text>}</>}</View>:<View style={[styles.result,{borderColor:colors.border,backgroundColor:colors.card}]}><Text style={[styles.ready,{color:colors.text}]}>Ready to scan</Text><Text style={[styles.copy,{color:colors.sub}]}>Each active ticket can only be checked in once. Successful scans vibrate once; rejected scans vibrate twice.</Text></View>}
    {locked&&!working&&<Pressable style={[styles.button,result?.success&&styles.buttonGood]} onPress={scanNext}><Text style={styles.buttonText}>Scan next ticket</Text></Pressable>}
  </View></SafeAreaView></View>;
}
const styles=StyleSheet.create({screen:{flex:1},safe:{flex:1},top:{height:58,paddingHorizontal:18,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},circle:{width:40,height:40,borderRadius:20,borderWidth:1,alignItems:'center',justifyContent:'center'},back:{fontSize:34,lineHeight:36,marginTop:-3},topTitle:{fontWeight:'900'},staffLabel:{color:'#7c3aed',fontSize:7,fontWeight:'900',letterSpacing:1,marginTop:2},countPill:{minWidth:40,height:32,borderRadius:16,borderWidth:1,alignItems:'center',justifyContent:'center',paddingHorizontal:10},countText:{fontSize:12,fontWeight:'900'},cameraWrap:{flex:1,marginHorizontal:18,borderRadius:24,overflow:'hidden',backgroundColor:'#111827'},camera:{flex:1},overlay:{position:'absolute',top:0,right:0,bottom:0,left:0,alignItems:'center',justifyContent:'center'},scanBox:{width:'72%',aspectRatio:1,borderRadius:24,borderWidth:4,backgroundColor:'transparent',alignItems:'center',justifyContent:'center'},scanState:{width:86,height:86,borderRadius:43,alignItems:'center',justifyContent:'center'},scanStateGood:{backgroundColor:'rgba(34,197,94,.92)'},scanStateBad:{backgroundColor:'rgba(239,68,68,.92)'},scanStateIcon:{color:'#fff',fontSize:58,lineHeight:62,fontWeight:'900'},hint:{position:'absolute',bottom:26,color:'#fff',fontSize:12,fontWeight:'800',backgroundColor:'rgba(0,0,0,.55)',paddingHorizontal:13,paddingVertical:8,borderRadius:999},panel:{padding:18},result:{minHeight:94,borderRadius:18,borderWidth:1,alignItems:'center',justifyContent:'center',padding:16},good:{backgroundColor:'#ecfdf5',borderColor:'#a7f3d0'},bad:{backgroundColor:'#fef2f2',borderColor:'#fecaca'},resultTitle:{fontSize:18,fontWeight:'900'},goodText:{color:'#166534'},badText:{color:'#b91c1c'},resultMessage:{color:'#4b5563',fontSize:12,textAlign:'center',marginTop:5},person:{color:'#111827',fontSize:16,fontWeight:'900',marginTop:10},ready:{fontSize:18,fontWeight:'900'},copy:{fontSize:12,lineHeight:18,textAlign:'center',marginTop:6},seatBadge:{marginTop:12,backgroundColor:'#ede9fe',borderRadius:12,paddingHorizontal:14,paddingVertical:10,alignItems:'center'},seatBadgeLabel:{fontSize:8,fontWeight:'900',letterSpacing:1.2,color:'#6d28d9'},seatBadgeValue:{fontSize:14,fontWeight:'900',color:'#4c1d95',marginTop:3},button:{height:50,borderRadius:15,backgroundColor:'#7c3aed',alignItems:'center',justifyContent:'center',marginTop:12,paddingHorizontal:20},buttonGood:{backgroundColor:'#16a34a'},buttonText:{color:'#fff',fontWeight:'900'},center:{flex:1,alignItems:'center',justifyContent:'center',padding:28},title:{fontSize:24,fontWeight:'900',textAlign:'center'}});

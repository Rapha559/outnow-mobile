import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, useColorScheme, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth-context';
import { ApiRequestError, apiRequest } from '@/lib/api';
import { createTicketScanGate } from '@/lib/ticket-scan-gate';
import { openDeviceSettings } from '@/lib/device-settings';

type SeatInfo={section:string;row:string|null;number:string|null;kind:string};
type ScanResult={success:boolean;outcome?:'VALID'|'ALREADY_USED'|'INVALID';message?:string;error?:string;ticket?:{ticketNumber:string;ticketType:string;eventTitle:string;attendeeName:string;ticketStatus:string;seat?:SeatInfo|null};checkIn?:{checkedInAt?:string|null}};

export default function PromoterScannerScreen(){
  const params=useLocalSearchParams<{eventId?:string;staff?:string}>();
  const eventId=Array.isArray(params.eventId)?params.eventId[0]:params.eventId;
  const staffMode=(Array.isArray(params.staff)?params.staff[0]:params.staff)==='1';
  const {sessionToken,user}=useAuth();
  const dark=useColorScheme()==='dark';
  const colors=useMemo(()=>({bg:dark?'#080b12':'#fff',card:dark?'#11151f':'#fafafa',border:dark?'#252b38':'#e5e7eb',text:dark?'#f9fafb':'#111827',sub:dark?'#9ca3af':'#6b7280',soft:dark?'#171c27':'#f9fafb'}),[dark]);
  const [permission,requestPermission,getPermission]=useCameraPermissions();const [locked,setLocked]=useState(false);const [working,setWorking]=useState(false);const [result,setResult]=useState<ScanResult|null>(null);const [scanCount,setScanCount]=useState(0);
  // Native camera callbacks can arrive before React commits setLocked(true).
  // The synchronous gate is authoritative; state only controls the UI.
  const scanGate=useRef(createTicketScanGate());
  const [scanGeneration,setScanGeneration]=useState(0);
  const [cameraActive,setCameraActive]=useState(false);
  const [permissionBusy,setPermissionBusy]=useState(false);
  const [cameraError,setCameraError]=useState('');
  const activeCamera=useRef(false);
  const permitFocus=useRef(false);
  const cameraCheck=useRef(0);
  const permissionRequest=useRef(false);
  // Only mount/scan while the route is focused and the app is active.
  // Re-query the OS when returning from Settings before reactivating.
  useFocusEffect(useCallback(()=>{
    permitFocus.current=true;
    const refresh=async()=>{
      const generation=++cameraCheck.current;
      activeCamera.current=false;setCameraActive(false);
      if(AppState.currentState!=='active')return;
      try{
        const current=await getPermission();
        if(permitFocus.current&&generation===cameraCheck.current&&AppState.currentState==='active'){
          activeCamera.current=current.granted;setCameraActive(current.granted);
        }
      }catch{if(permitFocus.current&&generation===cameraCheck.current)setCameraError('Unable to check camera permission.');}
    };
    void refresh();
    const listener=AppState.addEventListener('change',()=>void refresh());
    return()=>{permitFocus.current=false;cameraCheck.current++;listener.remove();activeCamera.current=false;setCameraActive(false);};
  },[getPermission]));
  async function allowCamera(){
    if(permissionRequest.current||!permission?.canAskAgain)return;
    permissionRequest.current=true;setPermissionBusy(true);setCameraError('');
    try{
      const next=await requestPermission();
      // Fence older permission reads. A foreground refresh handles prompts returning later.
      if(permitFocus.current&&AppState.currentState==='active'){
        cameraCheck.current++;activeCamera.current=next.granted;setCameraActive(next.granted);
      }
      if(!next.granted)setCameraError('Camera permission was not granted.');
    }catch{setCameraError('Camera permission is unavailable.');}
    finally{permissionRequest.current=false;setPermissionBusy(false);}
  }


  async function handleScan({data}:{data:string}){
    if(!activeCamera.current||AppState.currentState!=='active'||!permission?.granted||!eventId||!sessionToken||!scanGate.current.tryBegin(scanGeneration))return;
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
  if(!permission.granted)return <View style={[styles.screen,{backgroundColor:colors.bg}]}><SafeAreaView style={styles.center}><Text style={[styles.title,{color:colors.text}]}>Camera access needed</Text><Text style={[styles.copy,{color:colors.sub}]}>OutNow uses the camera to scan ticket QR codes at event check-in.</Text>{!!cameraError&&<Text style={[styles.copy,{color:colors.sub}]}>{cameraError}</Text>}<Pressable style={styles.button} disabled={permissionBusy} onPress={()=>permission.canAskAgain?void allowCamera():void openDeviceSettings()}><Text style={styles.buttonText}>{permissionBusy?'Checking…':permission.canAskAgain?'Allow camera':'Open device settings'}</Text></Pressable><Pressable onPress={goBackSafely} style={{padding:14}}><Text style={{color:colors.text,fontWeight:'800'}}>Go back</Text></Pressable></SafeAreaView></View>;

  const scanColor=result?(result.outcome==='VALID'?'#22c55e':result.outcome==='ALREADY_USED'?'#f59e0b':'#ef4444'):'#ffffff';
  const resultHeading=result?.outcome==='VALID'?'VALID TICKET':result?.outcome==='ALREADY_USED'?'ALREADY USED':'INVALID TICKET';

  return <View style={[styles.screen,{backgroundColor:colors.bg}]}><SafeAreaView edges={['top']} style={styles.safe}><View style={styles.top}><Pressable style={[styles.circle,{borderColor:colors.border,backgroundColor:colors.soft}]} onPress={goBackSafely}><Text style={[styles.back,{color:colors.text}]}>‹</Text></Pressable><View style={{alignItems:'center'}}><Text style={[styles.topTitle,{color:colors.text}]}>{staffMode||user.role!=='PROMOTER'?'Staff Scanner':'Ticket Scanner'}</Text>{user.role!=='PROMOTER'&&<Text style={styles.staffLabel}>SCANNER ACCESS</Text>}</View><View style={[styles.countPill,{borderColor:colors.border,backgroundColor:colors.soft}]}><Text style={[styles.countText,{color:colors.text}]}>{scanCount}</Text></View></View><View style={styles.cameraWrap}>{cameraActive&&permission.granted?<CameraView style={styles.camera} facing="back" barcodeScannerSettings={{barcodeTypes:['qr']}} onMountError={()=>{activeCamera.current=false;setCameraActive(false);setCameraError('Camera preview is unavailable. Return to the event and try again.');}} onBarcodeScanned={locked?undefined:handleScan}/>:<View style={[styles.camera,styles.center]}><Text style={{color:'#fff',textAlign:'center'}}>{cameraError||'Camera paused'}</Text></View>}<View pointerEvents="none" style={styles.overlay}><View style={[styles.scanBox,{borderColor:scanColor}]}>{result&&!working&&<View style={[styles.scanState,result.outcome==='VALID'?styles.scanStateGood:styles.scanStateBad]}><Text style={styles.scanStateIcon}>{result.outcome==='VALID'?'✓':result.outcome==='ALREADY_USED'?'↺':'×'}</Text></View>}</View><Text style={styles.hint}>{working?'Checking ticket…':result?(result.outcome==='VALID'?'Entry approved':result.outcome==='ALREADY_USED'?'Already checked in':'Ticket not accepted'):'Place the ticket QR code inside the frame'}</Text></View></View><View style={styles.panel}>
    {working?<View style={[styles.result,{borderColor:colors.border,backgroundColor:colors.card}]}><ActivityIndicator color="#7c3aed"/><Text style={[styles.copy,{color:colors.sub}]}>Checking ticket…</Text></View>:result?<View style={[styles.result,result.outcome==='VALID'?styles.good:styles.bad]}><Text style={[styles.resultTitle,result.outcome==='VALID'?styles.goodText:styles.badText]}>{resultHeading}</Text><Text style={styles.resultMessage}>{result.message||result.error}</Text>{result.ticket&&<><Text style={styles.person}>{result.ticket.attendeeName}</Text><Text style={styles.resultMessage}>{result.ticket.eventTitle}</Text><Text style={styles.resultMessage}>{result.ticket.ticketType} · {result.ticket.ticketNumber}</Text>{result.ticket.seat&&<View style={styles.seatBadge}><Text style={styles.seatBadgeLabel}>RESERVED SEAT</Text><Text style={styles.seatBadgeValue}>{seatLabel(result.ticket.seat)}</Text></View>}{result.outcome==='ALREADY_USED'&&<Text style={styles.resultMessage}>Original check-in: {result.checkIn?.checkedInAt?new Date(result.checkIn.checkedInAt).toLocaleString():'Recorded previously'}</Text>}</>}</View>:<View style={[styles.result,{borderColor:colors.border,backgroundColor:colors.card}]}><Text style={[styles.ready,{color:colors.text}]}>Ready to scan</Text><Text style={[styles.copy,{color:colors.sub}]}>Each active ticket can only be checked in once. Successful scans vibrate once; rejected scans vibrate twice.</Text></View>}
    {locked&&!working&&<Pressable style={[styles.button,result?.success&&styles.buttonGood]} onPress={scanNext}><Text style={styles.buttonText}>Scan next ticket</Text></Pressable>}
  </View></SafeAreaView></View>;
}
const styles=StyleSheet.create({screen:{flex:1},safe:{flex:1},top:{height:58,paddingHorizontal:18,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},circle:{width:40,height:40,borderRadius:20,borderWidth:1,alignItems:'center',justifyContent:'center'},back:{fontSize:34,lineHeight:36,marginTop:-3},topTitle:{fontWeight:'900'},staffLabel:{color:'#7c3aed',fontSize:7,fontWeight:'900',letterSpacing:1,marginTop:2},countPill:{minWidth:40,height:32,borderRadius:16,borderWidth:1,alignItems:'center',justifyContent:'center',paddingHorizontal:10},countText:{fontSize:12,fontWeight:'900'},cameraWrap:{flex:1,marginHorizontal:18,borderRadius:24,overflow:'hidden',backgroundColor:'#111827'},camera:{flex:1},overlay:{position:'absolute',top:0,right:0,bottom:0,left:0,alignItems:'center',justifyContent:'center'},scanBox:{width:'72%',aspectRatio:1,borderRadius:24,borderWidth:4,backgroundColor:'transparent',alignItems:'center',justifyContent:'center'},scanState:{width:86,height:86,borderRadius:43,alignItems:'center',justifyContent:'center'},scanStateGood:{backgroundColor:'rgba(34,197,94,.92)'},scanStateBad:{backgroundColor:'rgba(239,68,68,.92)'},scanStateIcon:{color:'#fff',fontSize:58,lineHeight:62,fontWeight:'900'},hint:{position:'absolute',bottom:26,color:'#fff',fontSize:12,fontWeight:'800',backgroundColor:'rgba(0,0,0,.55)',paddingHorizontal:13,paddingVertical:8,borderRadius:999},panel:{padding:18},result:{minHeight:94,borderRadius:18,borderWidth:1,alignItems:'center',justifyContent:'center',padding:16},good:{backgroundColor:'#ecfdf5',borderColor:'#a7f3d0'},bad:{backgroundColor:'#fef2f2',borderColor:'#fecaca'},resultTitle:{fontSize:18,fontWeight:'900'},goodText:{color:'#166534'},badText:{color:'#b91c1c'},resultMessage:{color:'#4b5563',fontSize:12,textAlign:'center',marginTop:5},person:{color:'#111827',fontSize:16,fontWeight:'900',marginTop:10},ready:{fontSize:18,fontWeight:'900'},copy:{fontSize:12,lineHeight:18,textAlign:'center',marginTop:6},seatBadge:{marginTop:12,backgroundColor:'#ede9fe',borderRadius:12,paddingHorizontal:14,paddingVertical:10,alignItems:'center'},seatBadgeLabel:{fontSize:8,fontWeight:'900',letterSpacing:1.2,color:'#6d28d9'},seatBadgeValue:{fontSize:14,fontWeight:'900',color:'#4c1d95',marginTop:3},button:{height:50,borderRadius:15,backgroundColor:'#7c3aed',alignItems:'center',justifyContent:'center',marginTop:12,paddingHorizontal:20},buttonGood:{backgroundColor:'#16a34a'},buttonText:{color:'#fff',fontWeight:'900'},center:{flex:1,alignItems:'center',justifyContent:'center',padding:28},title:{fontSize:24,fontWeight:'900',textAlign:'center'}});

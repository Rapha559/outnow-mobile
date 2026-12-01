import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppleAuthentication, isAppleSignInAvailable, startAppleAuth } from '@/lib/apple-auth';
import { apiRequest, API_BASE } from '@/lib/api';
import { detectedDeviceCountry, currencyFromCountry } from '@/lib/display-currency';
import { startMobileGoogleAuth } from '@/lib/google-auth';
import { useAuth } from '@/context/auth-context';

type AccountType='CUSTOMER'|'PROMOTER';
type Country='GB'|'US'|'CA'|'DE'|'IE'|'FR'|'NG';
const COUNTRIES:{code:Country;name:string}[]=[
 {code:'GB',name:'🇬🇧 United Kingdom'},{code:'US',name:'🇺🇸 United States'},
 {code:'CA',name:'🇨🇦 Canada'},{code:'DE',name:'🇩🇪 Germany'},
 {code:'IE',name:'🇮🇪 Ireland'},{code:'FR',name:'🇫🇷 France'},
 {code:'NG',name:'🇳🇬 Nigeria'},
];
function supportedCountry(value:unknown):value is Country {
 return typeof value==='string'&&COUNTRIES.some(c=>c.code===value);
}
type SignupResponse={success:true;requiresVerification:true;email:string;maskedEmail:string;role:AccountType};

function isSafeCustomerRedirect(value?:string){
  if(!value||!value.startsWith('/'))return false;
  return value.startsWith('/event/')||value.startsWith('/tickets/transfer/accept');
}

export default function SignupScreen(){
  const params=useLocalSearchParams<{redirect?:string}>();
  const {saveSession}=useAuth();
  const [businessCountry,setBusinessCountry]=useState<Country>(supportedCountry(detectedDeviceCountry())?detectedDeviceCountry() as Country:'GB');
  const countryManuallyChosen=useRef(false);
  const [accountType,setAccountType]=useState<AccountType>('CUSTOMER');const [name,setName]=useState('');const [email,setEmail]=useState('');const [phone,setPhone]=useState('');const [password,setPassword]=useState('');const [confirmPassword,setConfirmPassword]=useState('');const [loading,setLoading]=useState(false);const [googleLoading,setGoogleLoading]=useState(false);const [appleLoading,setAppleLoading]=useState(false);const [appleAvailable,setAppleAvailable]=useState(false);const [error,setError]=useState('');
  useEffect(()=>{if(Platform.OS==='ios')void isAppleSignInAvailable().then(setAppleAvailable);},[]);
  useEffect(()=>{
    let active=true;
    fetch(API_BASE+'/api/currency/display',{headers:{Accept:'application/json'}})
      .then(async r=>r.ok?r.json():null)
      .then(data=>{
        if(active&&!countryManuallyChosen.current&&supportedCountry(data?.country))setBusinessCountry(data.country);
      }).catch(()=>{});
    return()=>{active=false;};
  },[]);
  async function submit(){if(!name.trim()||!email.trim()||!password){setError('Name, email and password are required.');return;}if(password.length<8){setError('Password must be at least 8 characters.');return;}if(password!==confirmPassword){setError('Passwords do not match.');return;}try{setLoading(true);setError('');const data=await apiRequest<SignupResponse>('/api/mobile/auth/signup',{method:'POST',body:JSON.stringify({name,email,phone,password,confirmPassword,accountType,...(accountType==='PROMOTER'?{businessCountry}:{})})});router.replace({pathname:'/verify',params:{mode:'signup',email:data.email,maskedEmail:data.maskedEmail,role:data.role,...(params.redirect?{redirect:params.redirect}:{})}});}catch(err){setError(err instanceof Error?err.message:'Unable to create your account.');}finally{setLoading(false);}}
  async function googleSignup(){
    try{
      setGoogleLoading(true);setError('');
      const result=await startMobileGoogleAuth({mode:'signup',role:accountType,redirect:params.redirect,...(accountType==='PROMOTER'?{businessCountry}:{})});
      await saveSession(result.sessionToken,result.user);
      const redirect=result.redirect||params.redirect;
      if(result.user.role==='CUSTOMER'&&isSafeCustomerRedirect(redirect)){
        router.replace(redirect as never);return;
      }
      if(result.user.role==='PROMOTER'){
        router.replace('/promoter/dashboard');return;
      }
      router.replace('/(tabs)/profile');
    }catch(err){setError(err instanceof Error?err.message:'Google sign-up failed.');}
    finally{setGoogleLoading(false);}
  }
  async function appleSignup(){try{setAppleLoading(true);setError('');const result=await startAppleAuth({mode:'signup',role:accountType,...(accountType==='PROMOTER'?{businessCountry}:{})});router.replace({pathname:'/verify',params:{mode:'login',challengeToken:result.challengeToken,maskedEmail:result.email,...(params.redirect?{redirect:params.redirect}:{})}});}catch(err){const message=err instanceof Error?err.message:'Apple sign-up failed.';if(!message.includes('ERR_REQUEST_CANCELED'))setError(message);}finally{setAppleLoading(false);}}
  const busy=loading||googleLoading||appleLoading;
  return <View style={styles.screen}><SafeAreaView style={styles.safeArea}><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS==='ios'?'padding':undefined}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.topRow}><Pressable style={styles.back} onPress={()=>router.back()}><Text style={styles.backText}>‹</Text></Pressable><Text style={styles.brand}>OUTNOW</Text><View style={styles.spacer}/></View>
    <Text style={styles.eyebrow}>JOIN OUTNOW</Text><Text style={styles.title}>Create your account</Text><Text style={styles.copy}>Choose how you want to use OutNow, then create your account.</Text>
    <Text style={styles.accountLabel}>I want to join as</Text><View style={styles.accountTypeRow}><AccountCard type="CUSTOMER" selected={accountType==='CUSTOMER'} onPress={()=>setAccountType('CUSTOMER')}/><AccountCard type="PROMOTER" selected={accountType==='PROMOTER'} onPress={()=>setAccountType('PROMOTER')}/></View>
    <View style={styles.selectedBanner}><Text style={styles.selectedLabel}>ACCOUNT TYPE</Text><Text style={styles.selectedValue}>{accountType==='CUSTOMER'?'Customer account':'Promoter account'}</Text></View>{accountType==='PROMOTER'&&<View style={{marginTop:15}}>
  <Text style={styles.label}>Business registration country</Text>
  <Text style={{color:'#6b7280',fontSize:12,marginBottom:8}}>Suggested automatically. Choose the country where your business is actually based.</Text>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
    {COUNTRIES.map(item=><Pressable key={item.code} onPress={()=>{
      countryManuallyChosen.current=true;setBusinessCountry(item.code);
    }} style={{paddingHorizontal:10,paddingVertical:9,borderRadius:12,borderWidth:1,
      borderColor:businessCountry===item.code?'#7c3aed':'#d1d5db',
      backgroundColor:businessCountry===item.code?'#f5f3ff':'#fff'}}>
      <Text style={{color:'#111827',fontWeight:'700',fontSize:12}}>{item.name}</Text>
    </Pressable>)}
  </View>
  <Text style={{color:'#6d28d9',fontSize:12,fontWeight:'800',marginTop:9}}>Default ticket currency: {currencyFromCountry(businessCountry)}</Text>
</View>}
    <Pressable disabled={busy} style={[styles.google,busy&&styles.disabled]} onPress={()=>void googleSignup()}>{googleLoading?<ActivityIndicator color="#111827"/>:<><Text style={styles.googleMark}>G</Text><Text style={styles.googleText}>Create {accountType==='CUSTOMER'?'customer':'promoter'} account with Google</Text></>}</Pressable>
    {appleAvailable&&<View style={[styles.appleWrap,busy&&styles.disabled]}>{appleLoading?<View style={styles.appleLoading}><ActivityIndicator color="#fff"/></View>:<AppleAuthentication.AppleAuthenticationButton buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP} buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK} cornerRadius={14} style={styles.appleButton} onPress={()=>void appleSignup()}/>}</View>}
    <View style={styles.divider}><View style={styles.dividerLine}/><Text style={styles.dividerText}>or use email</Text><View style={styles.dividerLine}/></View>
    <View style={styles.form}><Text style={styles.label}>{accountType==='PROMOTER'?'Your name / business name':'Full name'}</Text><TextInput value={name} onChangeText={setName} autoComplete="name" placeholder={accountType==='PROMOTER'?'Your name or business name':'Your name'} placeholderTextColor="#9ca3af" style={styles.input}/><Text style={styles.label}>Email</Text><TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="you@example.com" placeholderTextColor="#9ca3af" style={styles.input}/><Text style={styles.label}>Phone (optional)</Text><TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" placeholder="Phone number" placeholderTextColor="#9ca3af" style={styles.input}/><Text style={styles.label}>Password</Text><TextInput value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" placeholder="At least 8 characters" placeholderTextColor="#9ca3af" style={styles.input}/><Text style={styles.label}>Confirm password</Text><TextInput value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry autoComplete="new-password" placeholder="Repeat password" placeholderTextColor="#9ca3af" style={styles.input}/>{!!error&&<Text style={styles.error}>{error}</Text>}<Pressable disabled={busy} style={[styles.primary,busy&&styles.disabled]} onPress={()=>void submit()}>{loading?<ActivityIndicator color="#fff"/>:<Text style={styles.primaryText}>Create {accountType==='CUSTOMER'?'customer':'promoter'} account</Text>}</Pressable></View>
    <View style={styles.footerRow}><Text style={styles.footerText}>Already have an account?</Text><Pressable onPress={()=>router.replace({pathname:'/login',params:params.redirect?{redirect:params.redirect}:{}})}><Text style={styles.link}>Sign in</Text></Pressable></View>
  </ScrollView></KeyboardAvoidingView></SafeAreaView></View>;
}
function AccountCard({type,selected,onPress}:{type:AccountType;selected:boolean;onPress:()=>void}){const customer=type==='CUSTOMER';return <Pressable onPress={onPress} style={[styles.accountCard,selected&&styles.accountCardSelected]}><View style={styles.accountIconCircle}><Text style={styles.accountIcon}>{customer?'🎟':'🎤'}</Text></View><Text style={styles.accountTitle}>{customer?'Customer':'Promoter'}</Text><Text style={styles.accountCopy}>{customer?'Buy tickets and keep your passes in the app.':'Create events, sell tickets and manage your events.'}</Text><View style={[styles.radio,selected&&styles.radioSelected]}>{selected&&<View style={styles.radioDot}/>}</View></Pressable>}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},safeArea:{flex:1},flex:{flex:1},content:{flexGrow:1,paddingHorizontal:20,paddingBottom:40},topRow:{height:58,flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:30},back:{width:40,height:40,borderRadius:20,borderWidth:1,borderColor:'#e5e7eb',backgroundColor:'#f9fafb',alignItems:'center',justifyContent:'center'},backText:{color:'#111827',fontSize:34,lineHeight:36,marginTop:-3},brand:{color:'#111827',fontWeight:'900',letterSpacing:1.4,fontSize:17},spacer:{width:40},eyebrow:{color:'#7c3aed',fontSize:11,fontWeight:'900',letterSpacing:1.8},title:{color:'#111827',fontSize:34,lineHeight:40,fontWeight:'900',marginTop:10},copy:{color:'#6b7280',fontSize:15,lineHeight:22,marginTop:9},accountLabel:{color:'#111827',fontSize:16,fontWeight:'900',marginTop:28,marginBottom:12},accountTypeRow:{flexDirection:'row',gap:12},accountCard:{flex:1,minHeight:180,borderRadius:20,borderWidth:1,borderColor:'#e5e7eb',backgroundColor:'#fff',padding:15,position:'relative'},accountCardSelected:{borderColor:'#7c3aed',backgroundColor:'#f5f3ff'},accountIconCircle:{width:42,height:42,borderRadius:21,backgroundColor:'#f3efff',alignItems:'center',justifyContent:'center',marginBottom:12},accountIcon:{fontSize:20},accountTitle:{color:'#111827',fontSize:16,fontWeight:'900'},accountCopy:{color:'#6b7280',fontSize:11,lineHeight:16,marginTop:6,paddingRight:8},radio:{position:'absolute',right:12,top:12,width:20,height:20,borderRadius:10,borderWidth:2,borderColor:'#d1d5db',alignItems:'center',justifyContent:'center'},radioSelected:{borderColor:'#7c3aed'},radioDot:{width:9,height:9,borderRadius:5,backgroundColor:'#7c3aed'},selectedBanner:{marginTop:12,borderRadius:14,backgroundColor:'#faf5ff',borderWidth:1,borderColor:'#e9d5ff',paddingHorizontal:14,paddingVertical:12},selectedLabel:{color:'#7c3aed',fontSize:9,fontWeight:'900',letterSpacing:1.3},selectedValue:{color:'#111827',fontSize:13,fontWeight:'800',marginTop:4},google:{minHeight:54,borderRadius:16,borderWidth:1,borderColor:'#d1d5db',backgroundColor:'#fff',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:10,marginTop:18,paddingHorizontal:12},googleMark:{color:'#4285F4',fontSize:20,fontWeight:'900'},googleText:{color:'#111827',fontSize:13,fontWeight:'900',textAlign:'center'},appleWrap:{height:54,marginTop:10},appleButton:{width:'100%',height:54},appleLoading:{width:'100%',height:54,borderRadius:14,backgroundColor:'#000',alignItems:'center',justifyContent:'center'},divider:{flexDirection:'row',alignItems:'center',gap:12,marginTop:20},dividerLine:{flex:1,height:StyleSheet.hairlineWidth,backgroundColor:'#e5e7eb'},dividerText:{color:'#9ca3af',fontSize:11,fontWeight:'700'},form:{marginTop:2},label:{color:'#374151',fontSize:12,fontWeight:'800',marginBottom:8,marginTop:13},input:{height:54,borderRadius:15,borderWidth:1,borderColor:'#d1d5db',backgroundColor:'#f9fafb',color:'#111827',paddingHorizontal:15,fontSize:15},error:{color:'#dc2626',fontSize:13,lineHeight:19,marginTop:14},primary:{minHeight:54,borderRadius:16,backgroundColor:'#7c3aed',alignItems:'center',justifyContent:'center',marginTop:24,paddingHorizontal:18},disabled:{opacity:.65},primaryText:{color:'#fff',fontSize:15,fontWeight:'900',textAlign:'center'},footerRow:{marginTop:24,flexDirection:'row',justifyContent:'center',gap:7},footerText:{color:'#6b7280'},link:{color:'#7c3aed',fontWeight:'800'}});

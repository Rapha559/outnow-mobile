import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiRequest } from '@/lib/api';

export default function ForgotPassword() {
  const params=useLocalSearchParams<{email?:string}>();
  const [email,setEmail]=useState(typeof params.email==='string'?params.email:'');
  const [code,setCode]=useState('');
  const [password,setPassword]=useState('');
  const [confirm,setConfirm]=useState('');
  const [stage,setStage]=useState<'email'|'code'|'password'|'done'>('email');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  async function submit() {
    if(busy)return;
    setError('');setNotice('');
    if(!email.trim()||!email.includes('@')){setError('Enter a valid email address.');return;}
    if(stage!=='email'&&!/^\d{6}$/.test(code)){setError('Enter the six-digit code.');return;}
    if(stage==='password'&&(password.length<8||password!==confirm)){setError('Choose at least eight characters and confirm the same password.');return;}
    try {
      setBusy(true);
      if(stage==='email') {
        await apiRequest('/api/auth/forgot-password',{method:'POST',body:JSON.stringify({email:email.trim()})});
        setStage('code');setNotice('If an account exists for that email, a reset code has been sent.');
      } else if(stage==='code') {
        await apiRequest('/api/auth/forgot-password/verify',{method:'POST',body:JSON.stringify({email:email.trim(),code})});
        setStage('password');
      } else if(stage==='password') {
        await apiRequest('/api/auth/forgot-password/reset',{method:'POST',body:JSON.stringify({email:email.trim(),code,password})});
        setPassword('');setConfirm('');setCode('');setStage('done');
      }
    } catch(err) {
      setError(err instanceof Error?err.message:'Unable to complete password recovery. Please try again.');
    } finally {setBusy(false);}
  }

  return <SafeAreaView style={styles.screen}><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Pressable onPress={()=>router.replace('/login')}><Text style={styles.link}>‹ Back to sign in</Text></Pressable>
      <Text style={styles.title}>{stage==='done'?'Password updated':'Reset your password'}</Text>
      <Text style={styles.copy}>{stage==='done'?'Sign in with your new password.':stage==='email'?'Enter the email address for your OutNow account.':stage==='code'?'Enter the reset code from your email.':'Choose a new password for your account.'}</Text>
      {stage==='done'?<Pressable style={styles.primary} onPress={()=>router.replace('/login')}><Text style={styles.primaryText}>Sign in</Text></Pressable>:<>
        {stage==='email'?<><Text style={styles.label}>Email</Text><TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" editable={!busy}/></>:<Text style={styles.copy}>{email}</Text>}
        {stage==='code'&&<><Text style={styles.label}>Verification code</Text><TextInput style={styles.input} value={code} onChangeText={value=>setCode(value.replace(/\D/g,'').slice(0,6))} maxLength={6} keyboardType="number-pad" autoComplete="one-time-code" editable={!busy}/></>}
        {stage==='password'&&<><Text style={styles.label}>New password</Text><TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" editable={!busy}/><Text style={styles.label}>Confirm password</Text><TextInput style={styles.input} value={confirm} onChangeText={setConfirm} secureTextEntry autoComplete="new-password" editable={!busy}/></>}
        {!!notice&&<Text accessibilityRole="alert" style={styles.copy}>{notice}</Text>}
        {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <Pressable disabled={busy} style={styles.primary} onPress={()=>void submit()}>{busy?<ActivityIndicator color="#fff"/>:<Text style={styles.primaryText}>{stage==='email'?'Send reset code':stage==='code'?'Verify code':'Reset password'}</Text>}</Pressable>
        {stage!=='email'&&<Pressable disabled={busy} onPress={()=>{setStage('email');setCode('');setPassword('');setConfirm('');setError('');setNotice('');}}><Text style={styles.link}>Request a new code or change email</Text></Pressable>}
      </>}
    </ScrollView></KeyboardAvoidingView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},content:{padding:24,gap:15},title:{fontSize:31,fontWeight:'900',color:'#111827',marginTop:24},copy:{fontSize:15,lineHeight:22,color:'#6b7280'},label:{fontWeight:'700',color:'#111827'},input:{borderWidth:1,borderColor:'#d1d5db',padding:14,borderRadius:12,color:'#111827',backgroundColor:'#f9fafb'},primary:{backgroundColor:'#111827',padding:16,borderRadius:12,alignItems:'center'},primaryText:{fontWeight:'800',color:'#fff'},link:{color:'#111827',fontWeight:'800'},error:{color:'#b91c1c'}});

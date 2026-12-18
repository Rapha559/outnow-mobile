import { Redirect, Stack } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/context/auth-context';

export default function PromoterLayout() {
  const {loading,user,sessionToken}=useAuth();
  if(loading)return <View style={{flex:1,justifyContent:'center'}}><ActivityIndicator/></View>;
  if(!sessionToken||!user)return <Redirect href="/login"/>;
  if(user.role!=='PROMOTER')return <Redirect href="/(tabs)/profile"/>;
  return <Stack screenOptions={{headerShown:false}}/>;
}

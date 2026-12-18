import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { API_BASE } from '@/lib/api';

const pages = [
  { title:'Buying tickets', detail:'Orders, checkout and receiving tickets', path:'/help/tickets/buy-tickets' },
  { title:'Refunds and payments', detail:'Refund eligibility and payment questions', path:'/help/payments/refunds' },
  { title:'Account and sign-in', detail:'Password, verification and account help', path:'/help/account/login' },
  { title:'Event transparency', detail:'How OutNow reports event financial information', path:'/event-transparency' },
  { title:'Refund policy', detail:'Read the current refund terms', path:'/refund-policy' },
  { title:'Frequently asked questions', detail:'Find answers to common questions', path:'/help/faq' },
  { title:'Search help centre', detail:'Browse the latest OutNow help articles', path:'/help/search' },
  { title:'Contact OutNow', detail:'Get help from the support team', path:'/contact' },
  { title:'Privacy policy', detail:'How your information is handled', path:'/privacy' },
  { title:'Terms and conditions', detail:'Read the current terms', path:'/terms' },
];

export default function HelpScreen() {
  return <SafeAreaView style={styles.screen}>
    <View style={styles.top}><Pressable accessibilityLabel="Go back" onPress={()=>router.canGoBack()?router.back():router.replace('/(tabs)/profile')}><Text style={styles.link}>‹ Back</Text></Pressable><Text style={styles.heading}>Help & support</Text><View style={{width:52}}/></View>
    <ScrollView contentContainerStyle={styles.content}><Text style={styles.title}>How can we help?</Text><Text style={styles.copy}>Choose a topic to open the latest official OutNow guidance.</Text>
    {pages.map(page=><Pressable key={page.path} accessibilityRole="button" style={styles.row} onPress={()=>void WebBrowser.openBrowserAsync(API_BASE+page.path)}><View style={{flex:1}}><Text style={styles.heading}>{page.title}</Text><Text style={styles.copy}>{page.detail}</Text></View><Text style={styles.link}>›</Text></Pressable>)}
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#fff'},top:{height:58,paddingHorizontal:18,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},content:{padding:18,gap:12},title:{fontSize:31,fontWeight:'900',color:'#111827'},heading:{fontSize:16,fontWeight:'800',color:'#111827'},copy:{fontSize:13,lineHeight:20,color:'#6b7280'},row:{flexDirection:'row',alignItems:'center',gap:12,borderWidth:1,borderColor:'#e5e7eb',borderRadius:14,padding:16},link:{color:'#111827',fontWeight:'700',fontSize:17}});

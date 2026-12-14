import {useCallback,useEffect,useState} from 'react';
import {ActivityIndicator,Pressable,Text,View,useColorScheme} from 'react-native';
import {useAuth} from '@/context/auth-context';
import {apiRequest} from '@/lib/api';

type Bank={storage:string;onboardingEnabled:boolean;recipient:null|{status:string;bankCode:string;lastFour:string;verifiedAt:string;registeredAt:string|null;reviewApprovedAt:string|null}};
type Wallet={status:string;truncated:boolean;totals:null|{creditsMinor:string;debitsMinor:string;netMinor:string;ordersRequiringReview:number};events:{eventId:string;title:string;creditsMinor:string;debitsMinor:string;ordersRequiringReview:number}[]};
type Centre={storage:string;truncated:boolean;eligibleMinor:string;requestsEnabled:false;transfersEnabled:false;events:{eventId:string;title:string;recordedMinor:string;eligibleMinor:string;reasons:string[]}[];requests:{id:string;title:string;amountMinor:string;status:string;createdAt:string}[]};
type Finance={bank:Bank;wallet:Wallet;payouts:Centre};
const readable=(value:string)=>value.replace(/_/g,' ');
function ngn(minor:string){
  if(!/^-?\d+$/.test(minor))return 'Unavailable';
  const negative=minor.startsWith('-'),digits=minor.replace(/^-/,'').padStart(3,'0');
  return (negative?'−':'')+'₦'+digits.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+digits.slice(-2);
}
export function NigeriaFinancePanel({bankOnly=false}:{bankOnly?:boolean}){
  const dark=useColorScheme()==='dark';
  const {sessionToken}=useAuth();
  const [data,setData]=useState<Finance|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const load=useCallback(async()=>{
    if(!sessionToken){setData(null);setLoading(false);return;}
    setLoading(true);setError('');
    try{setData(await apiRequest<Finance>('/api/mobile/promoter/nigeria-finance',{},sessionToken));}
    catch{setData(null);setError('Nigeria finance is temporarily unavailable. No withdrawal is authorised.');}
    finally{setLoading(false);}
  },[sessionToken]);
  useEffect(()=>{void load();},[load]);
  const fg=dark?'#f5f1ff':'#111827',muted=dark?'#c6bfd4':'#475569';
  const card={borderWidth:1,borderColor:dark?'#473856':'#e5e7eb',borderRadius:16,padding:15,gap:8,marginTop:12,backgroundColor:dark?'#1c1628':'#fff'};
  const title={color:fg,fontSize:18,fontWeight:'800' as const};
  const text={color:muted,fontSize:14,lineHeight:20};
  const bank=data?.bank,wallet=data?.wallet,centre=data?.payouts;
  return <View style={{gap:8}}>
    <View style={card}><Text style={title}>Paystack · Nigerian bank account</Text>
      <Text style={text}>Free events remain supported. Paid sales and bank withdrawals depend on OutNow’s production eligibility checks.</Text>
      {loading?<ActivityIndicator color="#7c3aed"/>:<>
        {error?<Text accessibilityRole="alert" style={text}>{error}</Text>:bank&&<>
          <Text style={text}>Bank evidence: {readable(bank.storage)}</Text>
          {bank.recipient?<><Text style={title}>Account ending {bank.recipient.lastFour}</Text><Text style={text}>Status: {readable(bank.recipient.status)}</Text></>:<Text style={text}>No verified Nigerian bank account available.</Text>}
          <Text style={text}>{bank.onboardingEnabled?'Bank verification is managed securely in OutNow web settings.':'Bank verification is currently locked. Do not submit account details.'}</Text>
        </>}
      </>}
      <Pressable accessibilityRole="button" onPress={()=>void load()} disabled={loading} style={{paddingVertical:10}}><Text style={{color:dark?'#c4b5fd':'#6d28d9',fontWeight:'700'}}>Refresh status</Text></Pressable>
    </View>
    {!bankOnly&&wallet&&<View style={card}><Text style={title}>NGN wallet · recorded ledger</Text><Text style={text}>{readable(wallet.status)}{wallet.truncated?' · partial history':''}</Text>
      {wallet.totals&&<><Text style={title}>{ngn(wallet.totals.netMinor)}</Text><Text style={text}>Recorded credits {ngn(wallet.totals.creditsMinor)} · debits {ngn(wallet.totals.debitsMinor)}</Text><Text style={text}>{wallet.totals.ordersRequiringReview} orders need review.</Text></>}
      <Text style={text}>Recorded balance is not verified funding or available cash.</Text>
      {wallet.events.map(event=><View key={event.eventId} style={{paddingVertical:6}}><Text style={{color:fg,fontWeight:'700'}}>{event.title}</Text><Text style={text}>Credits {ngn(event.creditsMinor)} · debits {ngn(event.debitsMinor)} · {event.ordersRequiringReview} under review</Text></View>)}
    </View>}
    {!bankOnly&&centre&&<View style={card}><Text style={title}>NGN payout centre</Text><Text style={text}>Status: {readable(centre.storage)}{centre.truncated?' · partial history':''}</Text><Text style={title}>{centre.storage==='AVAILABLE'?ngn(centre.eligibleMinor):'Unavailable'}</Text><Text style={text}>Eligible withdrawals · requests and transfers disabled.</Text>
      {centre.events.map(event=><View key={event.eventId} style={{paddingVertical:6}}><Text style={{color:fg,fontWeight:'700'}}>{event.title}</Text><Text style={text}>Recorded {ngn(event.recordedMinor)} · eligible {ngn(event.eligibleMinor)}</Text>{event.reasons.map((reason,index)=><Text key={index} style={text}>{readable(reason)}</Text>)}</View>)}
      <Text style={title}>Request history</Text>{centre.storage==='AVAILABLE'&&centre.requests.length===0&&<Text style={text}>No recorded requests.</Text>}{centre.requests.map(request=><Text key={request.id} style={text}>{request.title} · {ngn(request.amountMinor)} · {readable(request.status)}</Text>)}
    </View>}
  </View>;
}

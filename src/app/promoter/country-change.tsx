import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View, useColorScheme } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "@/context/auth-context";
import { apiRequest } from "@/lib/api";
import { MARKET_CONFIG, type SupportedCountry } from "@/lib/international-market";

type CountryRequest={
  id:string;fromCountry:string;toCountry:string;status:string;
  reason:string;adminNotes:string|null;createdAt:string;reviewedAt:string|null;
};
type Status={
  success:true;businessCountry:string;accountCurrency:string;
  payoutCountry:string;locked:boolean;reasons:string[];
  hasPendingRequest:boolean;requests:CountryRequest[];
};
const COUNTRIES:SupportedCountry[]=["GB","NG","US","CA","IE","DE","FR"];

export default function PromoterCountryChangeScreen() {
  const dark=useColorScheme()==="dark";
  const {sessionToken}=useAuth();
  const [data,setData]=useState<Status|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [toCountry,setToCountry]=useState<SupportedCountry>("GB");
  const [reason,setReason]=useState("");
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");
  const background=dark?"#100d19":"#ffffff";
  const text=dark?"#f7f4ff":"#161225";
  const secondary=dark?"#c6bed5":"#615a6d";
  const card=dark?"#211a2f":"#f6f2fc";
  const border=dark?"#58456e":"#e6def3";
  const load=useCallback(async()=>{
    if(!sessionToken)return;
    try{
      const next=await apiRequest<Status>("/api/promoter/country-change",{},sessionToken);
      setData(next);
      const choice=COUNTRIES.find(country=>country!==next.businessCountry)||"GB";
      setToCountry(choice);
      setError("");
    }catch(e){setError(e instanceof Error?e.message:"Unable to load status.");}
    finally{setLoading(false);}
  },[sessionToken]);
  useEffect(()=>{void load();},[load]);
  async function submit(){
    if(!sessionToken||busy||!data||data.hasPendingRequest||reason.trim().length<20)return;
    setBusy(true);setError("");setSuccess("");
    try{
      const result=await apiRequest<{success:true;applied:boolean;message:string}>("/api/promoter/country-change",{
        method:"POST",body:JSON.stringify({toCountry,reason}),
      },sessionToken);
      setSuccess(result.message);
      await load();
    }catch(e){setError(e instanceof Error?e.message:"Unable to submit request.");}
    finally{setBusy(false);}
  }
  return <View style={{flex:1,backgroundColor:background}}>
    <SafeAreaView edges={["top"]} style={{flex:1}}>
      <View style={{padding:18,flexDirection:"row",alignItems:"center",gap:14}}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={()=>router.back()}
          style={{borderWidth:1,borderColor:border,borderRadius:24,width:44,height:44,alignItems:"center",justifyContent:"center"}}>
          <Text style={{color:text,fontSize:30}}>‹</Text>
        </Pressable>
        <Text style={{fontSize:19,fontWeight:"800",color:text}}>Business country</Text>
      </View>
      <ScrollView contentContainerStyle={{padding:18,paddingBottom:50,gap:14}} keyboardShouldPersistTaps="handled">
        {loading?<ActivityIndicator color="#8b5cf6"/>:data&&<>
          <View style={{padding:18,backgroundColor:card,borderWidth:1,borderColor:border,borderRadius:16,gap:7}}>
            <Text style={{color:secondary,fontSize:12,fontWeight:"700"}}>REGISTERED BUSINESS COUNTRY</Text>
            <Text style={{color:text,fontSize:20,fontWeight:"900"}}>{MARKET_CONFIG[data.businessCountry as SupportedCountry]?.name||data.businessCountry}</Text>
            <Text style={{color:secondary}}>Account currency: {data.accountCurrency}</Text>
            <Text style={{color:secondary}}>Payout country: {data.payoutCountry}</Text>
            <Text style={{color:data.locked?"#fbbf24":"#22c55e",fontWeight:"700"}}>
              {data.locked?"Country locked · Admin review required":"Country not yet locked"}
            </Text>
            {data.reasons.map(item=><Text key={item} style={{color:secondary,fontSize:12}}>• {item}</Text>)}
          </View>
          <Text style={{color:secondary,lineHeight:20}}>
            Changing your country never converts old orders, refunds or payouts. A connected Stripe account and existing financial activity require separate migration and verification.
          </Text>
          {data.hasPendingRequest?<View style={{padding:18,backgroundColor:card,borderColor:border,borderWidth:1,borderRadius:16}}>
            <Text style={{color:text,fontWeight:"800"}}>Country change under review</Text>
            <Text style={{color:secondary,marginTop:8}}>Your request has been submitted. Your currency will not change until a safe approval is completed.</Text>
          </View>:<>
            <Text style={{color:text,fontWeight:"800",marginTop:8}}>Request a new business country</Text>
            <View style={{flexDirection:"row",flexWrap:"wrap",gap:9}}>
              {COUNTRIES.filter(item=>item!==data.businessCountry).map(item=><Pressable key={item}
                accessibilityRole="button" onPress={()=>setToCountry(item)}
                style={{paddingHorizontal:13,paddingVertical:11,borderRadius:12,
                  borderWidth:1,borderColor:toCountry===item?"#a78bfa":border,
                  backgroundColor:toCountry===item?"#6035aa":card}}>
                <Text style={{color:toCountry===item?"white":text,fontWeight:"700"}}>
                  {MARKET_CONFIG[item].name} · {MARKET_CONFIG[item].currency}
                </Text>
              </Pressable>)}
            </View>
            <Text style={{color:text,fontWeight:"700",marginTop:10}}>Reason for relocation</Text>
            <TextInput multiline textAlignVertical="top" value={reason} onChangeText={setReason}
              placeholder="Explain why your registered business country has changed (20 characters minimum)"
              placeholderTextColor={secondary} maxLength={1500}
              style={{minHeight:110,padding:13,backgroundColor:card,borderColor:border,borderWidth:1,borderRadius:12,color:text}}/>
            <Pressable disabled={busy||reason.trim().length<20} onPress={()=>void submit()}
              style={{backgroundColor:"#7c3aed",opacity:busy||reason.trim().length<20?.45:1,
                padding:15,borderRadius:12,alignItems:"center"}}>
              <Text style={{color:"white",fontWeight:"800"}}>{busy?"Submitting…":data.locked?"Request admin country change":"Change country and currency"}</Text>
            </Pressable>
          </>}
          {data.requests.length>0&&<>
            <Text style={{color:text,fontWeight:"800",fontSize:17,marginTop:10}}>Request history</Text>
            {data.requests.map(item=><View key={item.id} style={{borderWidth:1,borderColor:border,borderRadius:12,padding:12,backgroundColor:card}}>
              <Text style={{color:text,fontWeight:"800"}}>{item.fromCountry} → {item.toCountry} · {item.status}</Text>
              {!!item.adminNotes&&<Text style={{color:secondary,marginTop:8}}>{item.adminNotes}</Text>}
            </View>)}
          </>}
        </>}
        {!!success&&<Text style={{color:"#22c55e"}}>{success}</Text>}
        {!!error&&<Text style={{color:"#fb7185"}}>{error}</Text>}
      </ScrollView>
    </SafeAreaView>
  </View>;
}

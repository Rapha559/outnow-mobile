import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';

export type Currency='GBP'|'NGN'|'USD'|'EUR'|'CAD';
type RateCurrency=Exclude<Currency,'GBP'>;
type DisplayState={currency:Currency;country:string|null;rate:number|null;date:string|null;ready:boolean};
const KEY='outnow_display_currency_v1';
const COUNTRY_KEY='outnow_display_country_v1';
const WEB='https://www.outnowtickets.com/api/currency/display';
const CURRENCIES:readonly Currency[]=['GBP','NGN','USD','EUR','CAD'];
export const COUNTRIES:Record<string,Currency>={
  GB:'GBP',NG:'NGN',US:'USD',CA:'CAD',DE:'EUR',IE:'EUR',FR:'EUR',
};
const LOCALES:Record<Currency,string>={
  GBP:'en-GB',NGN:'en-NG',USD:'en-US',EUR:'de-DE',CAD:'en-CA',
};
const isCurrency=(v:unknown):v is Currency=>
  typeof v==='string'&&CURRENCIES.includes(v as Currency);
export const detectedDeviceCountry=():string|null=>{
  try {
    const locale=Intl.DateTimeFormat().resolvedOptions().locale.replace(/_/g,'-');
    const region=locale.split('-').find(part=>Object.prototype.hasOwnProperty.call(COUNTRIES,part.toUpperCase()));
    return region?.toUpperCase()||null;
  }catch{return null;}
};
/** A native-priced event always displays its real selling currency, not a
 * synthetic GBP conversion. The last argument is only for GBP inventory.
 */
export function formatEventPrice(amount:number, eventCurrency:string|undefined|null, displayGbp:(value:number)=>string):string {
  if(eventCurrency==='EUR'||eventCurrency==='USD'||eventCurrency==='CAD'||eventCurrency==='NGN'){
    return new Intl.NumberFormat(LOCALES[eventCurrency],{
      style:'currency',currency:eventCurrency,maximumFractionDigits:2,
    }).format(amount);
  }
  return displayGbp(amount);
}
export function formatActualCharge(amount:number, eventCurrency:string|undefined|null):string {
  const code=isCurrency(eventCurrency)?eventCurrency:'GBP';
  return new Intl.NumberFormat(LOCALES[code],{
    style:'currency',currency:code,maximumFractionDigits:2,
  }).format(amount);
}
export function currencyFromCountry(country:unknown):Currency {
  return typeof country==='string'&&COUNTRIES[country.toUpperCase()]||'GBP';
}
let state:DisplayState={currency:currencyFromCountry(detectedDeviceCountry()),country:detectedDeviceCountry(),rate:null,date:null,ready:false};
let rates:Partial<Record<RateCurrency,number>>={};
let geoCountry:string|null=null;
let promoterCountry:string|null=null;
let manuallySelected:Currency|null=null;
let manuallySelectedCountry:string|null=null;
let loading:Promise<void>|null=null;
const listeners=new Set<(next:DisplayState)=>void>();
function notify(){for(const callback of listeners)callback({...state});}
function autoCountry():string|null{
  return promoterCountry||geoCountry||detectedDeviceCountry();
}
function selectedCountry():string|null{return manuallySelectedCountry||autoCountry();}
function autoCurrency():Currency{
  return currencyFromCountry(selectedCountry());
}
/** Promoters default to the country saved in their business profile, not GPS. */
export function setPromoterDisplayCountry(country:string|null){
  promoterCountry=country;
  if(manuallySelected===null && manuallySelectedCountry===null){const selected=autoCurrency();state={...state,country:selectedCountry(),currency:selected,rate:selected==="GBP"?null:rates[selected]??null};notify();}
}
async function load(){
  if(loading)return loading;
  loading=(async()=>{
    try{
      const [saved, savedCountry]=await Promise.all([SecureStore.getItemAsync(KEY),SecureStore.getItemAsync(COUNTRY_KEY)]);
      manuallySelected=isCurrency(saved)?saved:null;
      manuallySelectedCountry=typeof savedCountry==='string' && COUNTRIES[savedCountry] ? savedCountry : null;
      state={...state,country:selectedCountry(),currency:manuallySelectedCountry?currencyFromCountry(manuallySelectedCountry):manuallySelected||autoCurrency()};
      notify();
    }catch{}
    try{
      const response=await fetch(WEB,{headers:{Accept:'application/json'}});
      if(!response.ok)throw Error('Unable to retrieve display rates');
      const result=await response.json();
      const country=typeof result.country==='string'?result.country.toUpperCase():null;
      geoCountry=country&&COUNTRIES[country]?country:null;
      const found:Partial<Record<RateCurrency,number>>={};
      for(const code of ['NGN','USD','EUR','CAD'] as const){
        const n=Number(result.displayRates?.[code]??(code==='NGN'?result.displayRate:null));
        if(Number.isFinite(n)&&n>0)found[code]=n;
      }
      rates=found;
      state={...state,country:selectedCountry(),currency:manuallySelectedCountry?currencyFromCountry(manuallySelectedCountry):manuallySelected||autoCurrency(),rate:null,
        date:typeof result.rateDate==='string'?result.rateDate:null,ready:true};
    }catch{
      state={...state,country:selectedCountry(),currency:manuallySelectedCountry?currencyFromCountry(manuallySelectedCountry):manuallySelected||autoCurrency(),ready:true};
    }
    const selected=state.currency;
    state={...state,rate:selected==='GBP'?null:rates[selected]??null};
    notify();
  })();
  return loading;
}
export function useDisplayCurrency(){
  const [current,setCurrent]=useState(state);
  useEffect(()=>{listeners.add(setCurrent);setCurrent({...state});void load();return()=>{listeners.delete(setCurrent);};},[]);
  function setCurrency(currency:Currency){
    if(!isCurrency(currency))return;
    manuallySelected=currency;
    manuallySelectedCountry=null;
    state={...state,currency,rate:currency==='GBP'?null:rates[currency]??null};
    notify();
    void Promise.all([SecureStore.setItemAsync(KEY,currency),SecureStore.deleteItemAsync(COUNTRY_KEY)]).catch(()=>{});
  }
  function setCountry(country:string){
    const normalized=country.trim().toUpperCase();
    if(!COUNTRIES[normalized])return;
    const currency=currencyFromCountry(normalized);
    manuallySelectedCountry=normalized;
    manuallySelected=null;
    state={...state,country:normalized,currency,rate:currency==='GBP'?null:rates[currency]??null};
    notify();
    void Promise.all([SecureStore.setItemAsync(COUNTRY_KEY,normalized),SecureStore.deleteItemAsync(KEY)]).catch(()=>{});
  }
  function money(gbp:number){
    if(current.currency!=='GBP'&&current.rate!==null)
      return new Intl.NumberFormat(LOCALES[current.currency],{
        style:'currency',currency:current.currency,maximumFractionDigits:2,
      }).format(gbp*current.rate);
    // Never falsely label GBP amounts USD/EUR/CAD when no FX quote exists.
    return new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(gbp);
  }
  return {...current,setCurrency,setCountry,money,
    approximate:current.currency!=='GBP'&&current.rate!==null};
}

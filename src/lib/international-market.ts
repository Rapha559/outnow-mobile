export type SupportedCountry = 'GB'|'NG'|'US'|'CA'|'IE'|'DE'|'FR';
export type SellingCurrency='GBP'|'NGN'|'USD'|'CAD'|'EUR';
export const MARKET_CONFIG:Record<SupportedCountry,{name:string;currency:SellingCurrency;timezones:readonly string[]}> = {
 GB:{name:'United Kingdom',currency:'GBP',timezones:['Europe/London']},
 NG:{name:'Nigeria',currency:'NGN',timezones:['Africa/Lagos']},
 US:{name:'United States',currency:'USD',timezones:['America/New_York','America/Chicago','America/Denver','America/Los_Angeles','America/Phoenix','America/Anchorage','Pacific/Honolulu']},
 CA:{name:'Canada',currency:'CAD',timezones:['America/Toronto','America/Halifax',"America/St_Johns",'America/Winnipeg','America/Edmonton','America/Vancouver']},
 IE:{name:'Ireland',currency:'EUR',timezones:['Europe/Dublin']},
 DE:{name:'Germany',currency:'EUR',timezones:['Europe/Berlin']},
 FR:{name:'France',currency:'EUR',timezones:['Europe/Paris']},
};
const COUNTRY_CODES=Object.keys(MARKET_CONFIG) as SupportedCountry[];
export function isCountry(value:unknown):value is SupportedCountry {
 return typeof value==='string'&&COUNTRY_CODES.includes(value as SupportedCountry);
}
export function currencyForCountry(country:SupportedCountry):SellingCurrency {
 return MARKET_CONFIG[country].currency;
}
const LOCALE:Record<SellingCurrency,string>={GBP:'en-GB',NGN:'en-NG',USD:'en-US',CAD:'en-CA',EUR:'en-IE'};
export function nativeMoney(amount:number,currency:string):string {
 if (!['GBP','NGN','USD','CAD','EUR'].includes(currency)) return '—';
 const code=currency as SellingCurrency;
 return new Intl.NumberFormat(LOCALE[code],{style:'currency',currency:code,
   minimumFractionDigits:2,maximumFractionDigits:2}).format(amount);
}
export function nativeMoneyFromMinor(amountMinor:string|number,currency:string):string {
 const digits=currency==='NGN'?2:2;
 const minor=Number(amountMinor);
 return Number.isFinite(minor)?nativeMoney(minor/(10**digits),currency):'—';
}
export function dateInVenueZone(value:string,zone:string):string {
 const date=new Date(value);
 if(Number.isNaN(date.getTime()))return value;
 try{return new Intl.DateTimeFormat('en-GB',{timeZone:zone,day:'numeric',month:'short',year:'numeric',
   hour:'2-digit',minute:'2-digit',timeZoneName:'short'}).format(date);}
 catch{return new Intl.DateTimeFormat('en-GB').format(date);}
}

export function venueLocalDateParts(value:string|null|undefined,zone:string):{date:string;time:string} {
  if(!value)return {date:'',time:''};
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return {date:'',time:''};
  const formatted=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
  const p=(type:string)=>formatted.find(item=>item.type===type)?.value||'';
  return {date:`${p('year')}-${p('month')}-${p('day')}`,
    time:`${p('hour')}:${p('minute')}`};
}

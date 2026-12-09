import * as SecureStore from "expo-secure-store";

export type SalesPayload={p35:number;p58:number;p75:number;p104:number};
export type SalesDraft={requestId:string;businessDate:string;payload:SalesPayload;createdAt:string};
const key=(employeeId:string,businessDate:string)=>`target_sales_sales_draft_v1_${employeeId}_${businessDate}`;

export function newSalesRequestId(){
  const hex=Array.from({length:32},()=>Math.floor(Math.random()*16).toString(16)).join("");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}
export async function getSalesDraft(employeeId:string,businessDate:string):Promise<SalesDraft|null>{
  const raw=await SecureStore.getItemAsync(key(employeeId,businessDate));
  if(!raw)return null;
  try{
    const draft=JSON.parse(raw) as SalesDraft;
    if(!draft?.requestId||draft.businessDate!==businessDate||!draft?.payload||!Number.isFinite(draft.payload.p35)||!Number.isFinite(draft.payload.p58)||!Number.isFinite(draft.payload.p75)||!Number.isFinite(draft.payload.p104))return null;
    return draft;
  }catch{return null;}
}
export async function saveSalesDraft(employeeId:string,businessDate:string,payload:SalesPayload,requestId=newSalesRequestId()){
  const draft:SalesDraft={requestId,businessDate,payload,createdAt:new Date().toISOString()};
  await SecureStore.setItemAsync(key(employeeId,businessDate),JSON.stringify(draft),{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
  return draft;
}
export async function clearSalesDraft(employeeId:string,businessDate:string){await SecureStore.deleteItemAsync(key(employeeId,businessDate));}

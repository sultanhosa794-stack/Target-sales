export type HotelOption={location_id:string;display_name:string};
export type HotelSale={hotel_location_id:string;activation_count:number;hotel_location?:{name?:string}|null};
export function hotelTotals(catalog:HotelOption[],sales:HotelSale[]){
 const totals=new Map<string,{id:string;name:string;value:number}>();
 for(const h of catalog)totals.set(h.location_id,{id:h.location_id,name:h.display_name,value:0});
 for(const sale of sales){
  const id=sale.hotel_location_id;
  const row=totals.get(id)??{id,name:sale.hotel_location?.name??"فندق غير معروف",value:0};
  row.value+=Number(sale.activation_count??0);
  totals.set(id,row);
 }
 return [...totals.values()].sort((a,b)=>b.value-a.value);
}

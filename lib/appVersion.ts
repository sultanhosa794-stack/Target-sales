import * as Application from "expo-application";
import {AppState,Platform} from "react-native";
import {api,getStoredProfile} from "./backend";

type RegistrationResult={registered:boolean;reason?:string};
let inFlight:Promise<boolean>|null=null;

async function reportInstalledVersion():Promise<boolean>{
  if(Platform.OS!=="ios"&&Platform.OS!=="android")return false;
  try{
    const profile=await getStoredProfile();
    if(profile?.role!=="employee")return false;
    // Only report native binary metadata; never substitute an expected release.
    const version=Application.nativeApplicationVersion?.trim();
    const build=Application.nativeBuildVersion?.trim();
    if(!version||!build||version.length>32||build.length>32)return false;
    const result=await api<RegistrationResult>("/rest/v1/rpc/register_my_app_version",{
      method:"POST",body:JSON.stringify({p_app_version:version,p_build_version:build,p_platform:Platform.OS})
    });
    if(result?.registered!==true){
      console.warn("App version registration was not accepted");
      return false;
    }
    return true;
  }catch{
    // Telemetry must not interrupt login, shifts or sales.
    console.warn("App version registration failed; will retry");
    return false;
  }
}

export function registerCurrentAppVersion():Promise<boolean>{
  if(inFlight)return inFlight;
  inFlight=reportInstalledVersion().finally(()=>{inFlight=null});
  return inFlight;
}

export function startAppVersionReporting(){
  const report=()=>{void registerCurrentAppVersion()};
  report();
  const subscription=AppState.addEventListener("change",state=>{if(state==="active")report()});
  const timer=setInterval(()=>{if(AppState.currentState==="active")report()},5*60_000);
  return()=>{subscription.remove();clearInterval(timer)};
}

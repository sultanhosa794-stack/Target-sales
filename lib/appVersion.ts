import Application from "expo-application";
import Constants from "expo-constants";
import {Platform} from "react-native";
import {api} from "./backend";

export async function registerCurrentAppVersion(){
  if(Platform.OS!=="ios"&&Platform.OS!=="android")return;
  const version=Constants.expoConfig?.version??Application.nativeApplicationVersion??"unknown";
  const build=Application.nativeBuildVersion??String(Constants.expoConfig?.android?.versionCode??"unknown");
  await api("/rest/v1/rpc/register_my_app_version",{method:"POST",body:JSON.stringify({p_app_version:version,p_build_version:build,p_platform:Platform.OS})});
}

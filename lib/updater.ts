import { Alert, Platform } from "react-native";
import Constants from "expo-constants";
import * as Application from "expo-application";
import {latestOfficialRelease,officialApkUrl,validOfficialRelease,OfficialRelease} from "./updatePolicy";
import * as FileSystem from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import { api } from "./backend";

type ConfigRow = { key: string; value: unknown };

export type UpdateInfo = {
  currentVersion: string;
  currentBuild: number;
  latestVersion: string;
  latestBuild: number;
  apkUrl: string | null;
  notes: string | null;
  available: boolean;
};

const RELEASE_API = "https://api.github.com/repos/sultanhosa794-stack/Target-sales/releases";

function num(v: unknown, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function installedVersion(){
 const nativeBuild=num(Application.nativeBuildVersion,0);
 const configuredBuild=num(Constants.expoConfig?.android?.versionCode,2);
 return{currentVersion:Application.nativeApplicationVersion??Constants.expoConfig?.version??"1.1.1",currentBuild:Number.isSafeInteger(nativeBuild)&&nativeBuild>0?nativeBuild:configuredBuild};
}

export async function fetchOfficialRelease():Promise<OfficialRelease> {
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await fetch(RELEASE_API+"?per_page=30",{headers:{Accept:"application/vnd.github+json","Cache-Control":"no-cache","User-Agent":"Target-Sales-App"},signal:controller.signal});
  if(!response.ok)throw new Error("تعذر الاتصال بخدمة التحديث");
  const release=latestOfficialRelease(await response.json());
  if(!release)throw new Error("لا يوجد إصدار رسمي قابل للتثبيت");
  return release;
 }finally{clearTimeout(timer)}
}

async function getReleaseInfo(currentVersion:string,currentBuild:number):Promise<UpdateInfo|null>{
 try{
  const r=await fetchOfficialRelease();
  return{currentVersion,currentBuild,latestVersion:r.version,latestBuild:r.build,apkUrl:r.apkUrl,notes:r.notes,available:Platform.OS==="android"&&r.build>currentBuild};
 }catch{return null}
}

export async function checkForAppUpdate(): Promise<UpdateInfo> {
  const {currentVersion,currentBuild}=installedVersion();

  const release = await getReleaseInfo(currentVersion, currentBuild);
  if (release) return release;

  const rows = await api<ConfigRow[]>("/rest/v1/app_config?select=key,value&key=in.(latest_app_version,latest_android_version_code,latest_android_apk_url,latest_update_notes)");
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const latestVersion = String(map.get("latest_app_version") ?? currentVersion);
  const latestBuild = num(map.get("latest_android_version_code"), currentBuild);
  const rawUrl = map.get("latest_android_apk_url");
  const apkUrl = validOfficialRelease({version:latestVersion,build:latestBuild,apkUrl:rawUrl,notes:null})?.apkUrl??null;
  if(!map.has("latest_android_version_code") || latestBuild<currentBuild) throw new Error("تعذر التحقق من أحدث إصدار. حاول مرة أخرى عند توفر الاتصال.");
  const rawNotes = map.get("latest_update_notes");
  const notes = typeof rawNotes === "string" ? rawNotes : null;
  return {
    currentVersion,
    currentBuild,
    latestVersion,
    latestBuild,
    apkUrl,
    notes,
    available: Platform.OS === "android" && latestBuild > currentBuild && !!apkUrl,
  };
}

export async function downloadAndInstallUpdate(apkUrl: string, onProgress?: (p: number) => void) {
  if (Platform.OS !== "android") throw new Error("التحديث الداخلي متاح لأندرويد فقط حاليًا");
  const tag=apkUrl.match(/^https:\/\/github\.com\/sultanhosa794-stack\/Target-sales\/releases\/download\/v(\d+\.\d+\.\d+)-b([1-9]\d*)\/Target-Sales\.apk$/);
  if(!tag||officialApkUrl(tag[1],Number(tag[2]))!==apkUrl)throw new Error("رابط التحديث غير معتمد");
  const target = `${FileSystem.cacheDirectory}target-sales-update.apk`;
  try { await FileSystem.deleteAsync(target, { idempotent: true }); } catch {}
  const download = FileSystem.createDownloadResumable(apkUrl, target, {}, (progress) => {
    const total = progress.totalBytesExpectedToWrite || 1;
    onProgress?.(Math.max(0, Math.min(1, progress.totalBytesWritten / total)));
  });
  const result = await download.downloadAsync();
  if (!result?.uri || result.status<200 || result.status>=300) {
    await FileSystem.deleteAsync(target,{idempotent:true}).catch(()=>undefined);
    throw new Error("تعذر تنزيل ملف التحديث");
  }
  const contentUri = await FileSystem.getContentUriAsync(result.uri);
  await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
    data: contentUri,
    flags: 1,
    type: "application/vnd.android.package-archive",
  });
}

export async function explainMissingUpdateUrl() {
  Alert.alert("التحديث غير منشور بعد", "لا يوجد إصدار APK منشور حاليًا. بعد نجاح البناء سيتم نشره تلقائيًا ويظهر هنا مباشرة.");
}

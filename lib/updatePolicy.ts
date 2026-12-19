// Only stable, installable APK releases from the official repository can require an update.
const REPOSITORY="https://github.com/sultanhosa794-stack/Target-sales";
export type OfficialRelease={version:string;build:number;apkUrl:string;notes:string|null};
export function officialApkUrl(version:string,build:number){
 return `${REPOSITORY}/releases/download/v${version}-b${build}/Target-Sales.apk`;
}
export function validOfficialRelease(value:unknown):OfficialRelease|null{
 if(!value||typeof value!=="object")return null;
 const r=value as Record<string,unknown>;
 if(typeof r.version!=="string"||!/^\d+\.\d+\.\d+$/.test(r.version)||typeof r.build!=="number"||!Number.isSafeInteger(r.build)||r.build<1)return null;
 if(r.apkUrl!==officialApkUrl(r.version,r.build))return null;
 return{version:r.version,build:r.build,apkUrl:r.apkUrl as string,notes:typeof r.notes==="string"?r.notes:null};
}
export function latestOfficialRelease(payload:unknown):OfficialRelease|null{
 const candidates=Array.isArray(payload)?payload:[payload];
 const releases:OfficialRelease[]=[];
 for(const candidate of candidates){
  if(!candidate||typeof candidate!=="object")continue;
  const r=candidate as Record<string,unknown>;
  if(r.draft===true||r.prerelease===true||typeof r.tag_name!=="string")continue;
  const tag=r.tag_name.match(/^v(\d+\.\d+\.\d+)-b([1-9]\d*)$/);
  if(!tag)continue;
  const build=Number(tag[2]),version=tag[1];
  const assets=Array.isArray(r.assets)?r.assets:[];
  const asset=assets.find(a=>a&&a.name==="Target-Sales.apk"&&a.browser_download_url===officialApkUrl(version,build)&&a.state!=="new"&&(typeof a.size!=="number"||a.size>0));
  if(!asset)continue;
  const release=validOfficialRelease({version,build,apkUrl:asset.browser_download_url,notes:typeof r.body==="string"?r.body:typeof r.name==="string"?r.name:null});
  if(release)releases.push(release);
 }
 return releases.sort((a,b)=>b.build-a.build)[0]??null;
}
export function requiredRelease(platform:string,installedBuild:number,remote:OfficialRelease|null,cached:OfficialRelease|null):OfficialRelease|null{
 if(platform!=="android"||!Number.isSafeInteger(installedBuild)||installedBuild<1)return null;
 // An unavailable network must not erase an already known and verified requirement.
 // A successful official response supersedes the cache, allowing withdrawn releases to be recovered.
 const chosen=remote??cached;
 return chosen&&chosen.build>installedBuild?chosen:null;
}

import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const source=fs.readFileSync(new URL("../lib/monthlySummary.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {monthlySummary,reportCoverage}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
const official={total_points:524,total_units:69,attended_days:6,absent_days:1,reported_percent:95.8,report_source:"company_report_v15_through_2026-12-18"};
const raw={work_date:"2026-12-18",shift_status:"ended",total_units:11,total_points:95,sales_status:"submitted"};
const open={work_date:"2026-12-19",shift_status:"open",total_units:0,total_points:0,sales_status:null};
const ended={...open,shift_status:"ended",sales_status:"submitted",total_units:15,total_points:150};
let a=monthlySummary([raw,open],official,3600/31,"2026-12-19");
assert.deepEqual([a.units,a.points,a.present,a.percent,a.pendingDays,a.simTarget],[69,524,6,95.8,1,72]);
a=monthlySummary([raw,ended],official,3600/31,"2026-12-19");
assert.deepEqual([a.units,a.points,a.present,a.percent,a.simTarget],[84,674,7,100,84]);
assert.equal(monthlySummary([raw,{...ended,total_units:5}],official,3600/31,"2026-12-19").percent,88.1);
assert.equal(monthlySummary([raw,{...open,sales_status:"draft",total_units:999,total_points:999}],official,3600/31,"2026-12-19").percent,95.8);
assert.equal(monthlySummary([raw,{...ended,sales_status:"rejected",total_units:999,total_points:999}],official,3600/31,"2026-12-19").units,69);
const corrected={...official,total_units:75,total_points:674,attended_days:7,reported_percent:89.3,report_source:"company_report_v16_through_2026-12-19"};
assert.equal(monthlySummary([raw,ended],corrected,3600/31,"2026-12-19").units,75);
assert.equal(monthlySummary([raw,ended],corrected,3600/31,"2026-12-19").percent,89.3);
assert.equal(monthlySummary([raw,ended],{...corrected,total_units:96,reported_percent:114.3},3600/31,"2026-12-19").percent,114.3);
assert.equal(monthlySummary([raw,ended],undefined,3600/31,"2026-12-19").units,26);
assert.equal(monthlySummary([raw,ended],undefined,3600/31,"2026-12-19").percent,null);
assert.equal(monthlySummary([raw,{...ended,sales_status:null,total_units:0,total_points:0}],official,3600/31,"2026-12-19").percent,95.8);
assert.equal(monthlySummary([raw,{...ended,sales_status:"rejected",total_units:999,total_points:999}],official,3600/31,"2026-12-19").percent,95.8);
assert.ok(!("pointPercent" in monthlySummary([raw,open],official,3600/31,"2026-12-19")));
assert.ok(!("officialPercent" in monthlySummary([raw,open],official,3600/31,"2026-12-19")));
assert.equal(monthlySummary([raw,ended],{...official,report_source:"company_report"},3600/31,"2026-12-19").unknownCoverage,true);
assert.equal(reportCoverage("company_report_through_2026-02-31"),null);
assert.equal(monthlySummary([raw,ended],official,3600/31,"2026-12-18").percent,95.8);
assert.equal(monthlySummary([raw,{...open,shift_status:"absent"}],official,3600/31,"2026-12-19").percent,95.8);
assert.equal(monthlySummary([raw,{...ended,total_units:0,total_points:0}],{...official,total_units:54,reported_percent:100},3600/31,"2026-12-19").simTarget,66);
console.log("Monthly company opening-balance, exact percentage, one official percentage, and roll-forward regression tests passed");

// The admin, employee and export screen must not expose a secondary points percentage.
for(const p of ["../app/admin.tsx","../app/home.tsx","../lib/ReportExport.tsx"]){
 const ui=fs.readFileSync(new URL(p,import.meta.url),"utf8");
 assert.ok(!ui.includes("pointPercent")&&!ui.includes("نسبة النقاط")&&!ui.includes("officialPercent"),p);
}

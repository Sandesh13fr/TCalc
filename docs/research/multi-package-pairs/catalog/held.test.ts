import {it,expect,beforeEach,afterEach,vi} from "vitest";
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import * as ui from "./vscode";
import {registerUpdateModelCatalogCommand} from "./apps/vscode-extension/src/commands/updateModelCatalogCommand";
import {loadModelCatalog} from "@wma/model-catalog";
let root:string;
beforeEach(()=>{
 root=mkdtempSync(join(tmpdir(),"check-catalog-"));
 ui.workspace.workspaceFolders=[{uri:{fsPath:root}}];
});
afterEach(()=>{vi.restoreAllMocks();rmSync(root,{recursive:true,force:true})});
function put(folder:string,text:string){
 mkdirSync(join(root,folder),{recursive:true});
 writeFileSync(join(root,folder,"models.json"),text);
}
async function check(){
 const run=registerUpdateModelCatalogCommand({extensionUri:{fsPath:process.cwd()}} as any) as any;
 await run();
 return ui.details.split("Optional feeds")[0].replaceAll("\\","/");
}
vi.mock("node:fs",async(importOriginal)=>{
 const fs=await importOriginal<typeof import("node:fs")>();
 const blocked=(p:unknown)=>String(p).endsWith("denied.json");
 return {...fs,
   existsSync:(p:any)=>blocked(p)?false:fs.existsSync(p),
   readFileSync:(p:any,...args:any[])=>{
     if(blocked(p)) throw Object.assign(new Error("access denied"),{code:"EACCES"});
     return (fs.readFileSync as any)(p,...args);
   }};
});
it("propagates EACCES even when existence probe returns false",()=>{
 expect(()=>loadModelCatalog(join(root,"denied.json"))).toThrow(/access denied/);
});
it("stays quiet for missing optional paths",async()=>{
 const warn=vi.spyOn(console,"warn");
 expect(await check()).not.toMatch(/override|error|failed/i);
 expect(warn).not.toHaveBeenCalled();
});
for(const folder of ["catalogs",".tcalc"]){
 it("reports malformed JSON at "+folder+" and checks the other catalog",async()=>{
 const other=folder==="catalogs"?".tcalc":"catalogs";
 put(folder,"{oops");
 put(other,readFileSync("catalogs/models.json","utf8"));
 const detail=await check();
 expect(detail).toContain(folder+"/models.json");
 expect(detail).toMatch(/error|invalid|failed|unexpected|syntax|parse|expected/i);
 expect(detail).toContain(other+"/models.json");
 });
 it("validates "+folder,async()=>{
 put(folder,JSON.stringify([{id:"broken"}]));
 expect(await check()).toMatch(/missing|must be|invalid|workspace warning/i);
 });
}

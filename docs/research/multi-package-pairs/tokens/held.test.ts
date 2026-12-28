import {it,expect,beforeAll,afterAll} from "vitest";
import {mkdtempSync,writeFileSync,mkdirSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {scanWorkspace} from "@wma/scanner";
import {handleEstimateFilesTokens} from "./packages/mcp-server/src/tools/estimateFilesTokensTool";
const root=mkdtempSync(join(tmpdir(),"compare-"));
const names=["src/a.md","src/a.json","src/a.yaml","src/a.ts","src/empty.ts"];
let scan:any, result:any;
beforeAll(async()=>{
 process.env.WMA_ALLOWED_ROOT=root;
 mkdirSync(join(root,"src"));
 for(const name of names)writeFileSync(join(root,name),name.includes("empty")?"":"a b c d e f g h i j ".repeat(6));
 scan=await scanWorkspace({rootPath:root});
 const raw=await handleEstimateFilesTokens({workspaceRoot:root,filePaths:names});
 result=JSON.parse(raw.content[0].text);
});
afterAll(()=>{delete process.env.WMA_ALLOWED_ROOT;rmSync(root,{recursive:true,force:true})});
names.forEach((name,i)=>it("scanner parity "+name,()=>{
 const source=scan.files.find((f:any)=>f.relativePath===name);
 expect(source).toBeDefined();
 expect(result.files[i].estimatedTokens).toBe(source.estimatedTokens);
}));
it("matches aggregate scanner tokens",()=>expect(result.totalTokens).toBe(scan.includedTokens));
it("declares workspace tokenizer",()=>expect(JSON.parse(readFileSync("packages/mcp-server/package.json","utf8")).dependencies["@wma/tokenizers"]).toBe("workspace:*"));

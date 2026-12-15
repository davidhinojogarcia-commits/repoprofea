import fs from 'node:fs/promises';
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';

// Match the existing signed-attendance PDF test's Node/ESM compatibility layer.
// The tests use synthetic inventory and never write to Supabase.
const output=new URL('./.inventory-smart-validation.mjs',import.meta.url);
try {
  for (const test of ['testInventorySmartImport.ts','testInventoryFullPdf.ts']) {
    await build({
      entryPoints:[new URL(test,import.meta.url).pathname],outfile:output.pathname,
      bundle:true,format:'esm',platform:'node',packages:'external',
      define:{'import.meta.env':'{}'},
      plugins:[{name:'inventory-test-boundaries',setup(b){
        b.onResolve({filter:/^jspdf-autotable$/},args=>args.namespace==='autotable-interop'?{path:args.path,external:true}:{path:'jspdf-autotable',namespace:'autotable-interop'});
        b.onLoad({filter:/.*/,namespace:'autotable-interop'},()=>({contents:"import table from 'jspdf-autotable'; export default table.default || table;"}));
        b.onResolve({filter:/\?url$/},()=>({path:'worker',namespace:'mock'}));
        b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:"export default '';"}));
      }}]
    });
    const child=spawnSync(process.execPath,[output.pathname],{stdio:'inherit',timeout:120000});
    if(child.error)throw child.error;
    if(child.status!==0)throw new Error(test+' failed: '+child.status);
  }
} finally { await fs.rm(output,{force:true}); }

import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const bundle = await build({
  bundle: true,
  write: false,
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {ProgramBar,ProgramManager,ProgramContext,useProgramYears} from './components/ProgramYears';
const works=['11002 GR – Casco Antiguo','11096EE'];
function App(){
 const program=useProgramYears('owner',works);
 React.useEffect(()=>program.hydrate(JSON.parse(localStorage.getItem('mock')||'null')),[]);
 return <ProgramContext.Provider value={program}>
   <ProgramBar shared={false} locked={false}/><ProgramManager/>
   <output>{program.filtered.join(',')}</output>
 </ProgramContext.Provider>
}
createRoot(document.getElementById('root')).render(<App/>)
`,
  },
  plugins: [
    {
      name: 'fixture',
      setup(b) {
        b.onResolve({ filter: /lib\/supabase$/ }, () => ({
          path: 'db',
          namespace: 'fixture',
        }));
        b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: `
 export const getSessionUser=async()=>({id:'owner'});
 export const supabase={rpc:async(name,body)=>{
 if(window.offline||name!=='patch_user_settings')throw Error();
 localStorage.setItem('mock',JSON.stringify(body.p_patch.programYears));}}
 `,
        }));
      },
    },
  ],
});
const css = readFileSync(
  'dist/assets/' +
    readdirSync('dist/assets').find((f) => /^index-.*css$/.test(f)),
  'utf8',
);
const engine = process.env.BROWSER_ENGINE === 'webkit' ? webkit : chromium;
const browser = await engine.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  for (const width of [360, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 820 } });
    if (process.env.SIGNATURE_TAILWIND_SCRIPT)
      await page.addInitScript({ path: process.env.SIGNATURE_TAILWIND_SCRIPT });
    page.setDefaultTimeout(6000);
    await page.route('https://fixture.test/', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body:
          '<style>body{margin:0} *,*::before,*::after{box-sizing:border-box}' +
          css +
          '</style><div id="root"></div><script>' +
          bundle.outputFiles[0].text +
          '</script>',
      }),
    );
    await page.goto('https://fixture.test/');
    const btn = (name) => page.getByRole('button', { name }).click();
    const year = page.getByRole('combobox', { name: 'Anualidad PROFEA' });
    await page.getByPlaceholder('AAAA').fill('2026');
    await btn('Crear anualidad');
    await page.getByText('Seleccionar todas las visibles').click();
    await btn('Asignar (2)');
    await btn('Hacer predeterminada');
    await page.reload();
    assert.equal(await year.inputValue(), '2026');
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    await year.selectOption('?');
    assert.equal(await page.locator('output').innerText(), '');
    await btn('Ver todo');
    await page.getByText('Solo sin asignar').click();
    await page.getByRole('checkbox', { name: /11096EE/ }).click();
    await btn('Finalizar obras');
    await page
      .getByRole('combobox', { name: 'Estado de obra' })
      .selectOption('finished');
    assert.equal(await page.locator('output').innerText(), '11096EE');
    page.on('dialog', (d) => d.accept());
    await btn('Cerrar');
    await page.getByText('Reabrir').waitFor();
    await page.evaluate(() => (window.offline = true));
    await btn('Reabrir');
    await page.getByRole('alert').waitFor();
    assert.deepEqual(
      await page.evaluate(() => JSON.parse(localStorage.mock).closed),
      ['2026'],
    );
    await page.close();
    console.log('PASS', engine.name(), width);
  }
} finally {
  await browser.close();
}

// Run against npm run preview -- --port 4193, with playwright-core available.
const { chromium } = require('playwright-core')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const dir = process.argv[2]
const base = 'http://127.0.0.1:4193/'
async function trial(name, number) {
  const out = path.join(dir, number + '-' + name)
  const browser = await chromium.launch({channel:'chromium', headless:true, args:['--enable-gpu']})
  try {
    const page = await browser.newPage({viewport:{width:1440,height:900}, deviceScaleFactor:1,serviceWorkers:'block'})
    page.on('pageerror',console.error)
    const session = await page.context().newCDPSession(page)
    await session.send('Network.enable')
    await session.send('Network.setCacheDisabled',{cacheDisabled:true})
    const requests = []
    session.on('Network.responseReceived',({response:r})=>{
      if(r.url.includes('/tiles/')) requests.push({url:r.url,status:r.status,disk:!!r.fromDiskCache})
    })
    await page.goto(base+'?bench&cold='+name)
    const renderer = await page.locator('canvas').first().evaluate(c=>{
      const gl=c.getContext('webgl2')
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      return ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
    })
    console.log(number,name,renderer)
    await page.click('#start')
    await page.waitForSelector('#save:enabled',{timeout:110000})
    await page.locator('#app canvas').first().screenshot({path:out+'.png'})
    const [download] = await Promise.all([page.waitForEvent('download'),page.click('#save')])
    await download.saveAs(out+'.json')
    const run = JSON.parse(fs.readFileSync(out+'.json'))
    const resources=await page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('/tiles/')).map(r=>[r.name,r.transferSize,r.duration,r.responseEnd]))
    fs.writeFileSync(out+'-network.json',JSON.stringify({renderer,version:browser.version(),requests,resources},null,2))
    console.log(run.outcome,run.loadMs,run.error,run.samples.at(-1),requests.length)
    assert.deepEqual([run.name,run.width,run.height],[name,1280,720])
    assert(requests.length && requests.every(r=>!r.disk && r.status===200))
    if(run.outcome==='complete') assert(run.samples.at(-1).settled===5)
  } finally { await browser.close() }
}
async function main(){
  fs.mkdirSync(dir,{recursive:true})
  for (const [i,name] of ['original','B','B','original','original','B'].entries()) await trial(name,i+1)
}
main().catch(e=>{console.error(e);process.exitCode=1})

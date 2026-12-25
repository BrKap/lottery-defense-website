import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {withCalculatorModules} from '../scripts/calculator/load-calculator-modules.mjs';

const read = async file=>JSON.parse(await readFile(new URL(file,import.meta.url),'utf8'));
test('NA 23.5 Rust timing reproduces WaveLab estimates across the roster', async()=>withCalculatorModules(async({config,loadModule})=>{
  const profiles=await read('../src/data/euna/calculator/weaponTiming.json');
  const reference=await read('./weapon-timing-reference.json');
  const {meanWeaponInterval}=await loadModule('/src/core/calculator/damageKernel.js');
  const {averageWeaponInterval}=await loadModule('/src/core/calculator/nativeWeaponCalculation.js');
  const units=new Map(config.unitLibrary.map(t=>[t.id,t]));
  assert.equal(Object.keys(profiles).length,157);
  assert.deepEqual([...units.keys()].filter(k=>!profiles[k]).sort(),
    ['artifact','drone','fusion-reactor','hercules','raven','swarm-hostmp','widow-mine']);
  for(const [pair,expected] of Object.entries(reference)){
    const [speed,clock]=pair.split(',').map(Number);
    assert.equal(expected.length,157);
    Object.entries(profiles).forEach(([id,p],i)=>{
      const t=units.get(id);
      const model=t.nativeWeapon??t.helperModel;
      if(t.nativeWeapon)assert.equal(p[0],model.weapon,id);
      const packets=p[1]>=2 ? t.attacks : 1;
      const interval=meanWeaponInterval(p,speed,clock,t.attacks);
      assert(Math.abs(packets/interval-expected[i])<1e-7,id+' '+pair);
      if(!model.inherentBehaviorIds?.length){
        assert.equal(averageWeaponInterval(id,model,{attackSpeedFactor:speed,attackMultiplier:1,timeScale:clock}),interval,id);
      }
    });
  }
  const run=(id,s,c)=>averageWeaponInterval(id,units.get(id).nativeWeapon,{attackSpeedFactor:s,attackMultiplier:1,timeScale:c});
  assert(run('amon',8,.5)>run('amon',1,4));
  assert.equal(run('spear-of-adun',4,1),5/16);
  assert.equal(run('swann',16,2),9/16);
  assert.equal(run('laser-drill',16,2),1);
  assert.equal(run('void-ray',16,2),.25);
  // The measured pre-buffed Raynor period must not stack with Stimpack twice.
  assert(Math.abs(run('commando-raynor',1.5,1)-.898)<.002);
  assert(Math.abs(run('khaydarin-monolith',1,1.2)-2.55)<.02);
}));

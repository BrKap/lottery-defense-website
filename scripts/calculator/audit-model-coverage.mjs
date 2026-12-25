import {withCalculatorModules} from './load-calculator-modules.mjs';

// SC2_FIXED_4096: categorical model inventory only; counts are integers.
// This reads the application's actual selection policy, not combat formulas.
// A supported shape/default is not proof of complete native runtime behavior.
await withCalculatorModules(async ({config,loadModule})=>{
  const policy=await loadModule('/src/core/calculator/abilitySettings.js');
  const catalog=policy.UNIT_ABILITY_CATALOG;
  const {supportsAutomaticSplash}=await loadModule('/src/core/calculator/areaDamageCalculation.js');
  const {default:splash}=await loadModule('/src/data/euna/calculator/secondarySplashModels.js');
  const {default:support}=await loadModule('/src/data/euna/calculator/supportAbilityModels.json');
  const units=config.unitLibrary;
  const pending=policy.groupUnitAbilities(catalog,units.map(u=>({unitId:u.id,count:1})),{showAll:true});
  const shape=(id,model)=>({id,automatic:supportsAutomaticSplash(model)});
  const partial=policy.MODELED_ABILITIES.flatMap(model=>{
    const reason=model.incompleteReason ?? support[model.id]?.incompleteReason;
    return reason ? [{id:model.id,unitId:model.unitId,reason,...(model.incompleteBelowCount ? {belowCount:model.incompleteBelowCount} : {})}] : [];
  });
  console.log(JSON.stringify({
    scope:'Current application inventory. Native-weapon path counts include source-only and estimated ability/channel models; this is not native completeness certification.',
    unitCount:units.length,
    nativeWeaponPathCount:units.filter(u=>u.nativeWeapon).length,
    fittedPrimaries:units.filter(u=>u.calculationStatus==='pending-engine').map(u=>({id:u.id,name:u.name})),
    upgradeAccessCounts:Object.fromEntries(['level','armor','lb'].map(key=>[key,units.filter(u=>u.upgradeAccess?.[key]).length])),
    pendingAbilities:pending.flatMap(group=>group.abilities.map(ability=>({unitId:group.unitId,id:ability.id,name:ability.name,...policy.abilityExecution(ability.id)}))),
    partialAbilities:partial,
    pendingPassives:catalog.filter(ability=>ability.status==='passive').map(({id,unitId,name,coverageReason})=>({id,unitId,name,coverageReason})),
    primarySplash:units.filter(u=>u.nativeWeapon?.splashRings).map(u=>({
      ...shape(u.id,u.nativeWeapon), areaDamageKind:u.nativeWeapon.areaDamageKind ?? null,
    })),
    secondarySplash:splash.map(m=>shape(m.id,m)),
  },null,2));
});

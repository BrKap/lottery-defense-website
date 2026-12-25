import prideYamato from '../../data/euna/calculator/prideYamatoModel.json';
import warp from '../../data/euna/calculator/hologramWarpModel.json';
import shadowFuryModels from '../../data/euna/calculator/shadowFuryModels.json';
import talandarControls from '../../data/euna/calculator/talandarControlModels.json';
import behemothControls from '../../data/euna/calculator/behemothControlModels.json';
import thrasherRelevance from '../../data/euna/calculator/voidThrasherRelevance.json';
import mapAvailabilityOverrides from '../../data/euna/calculator/mapAbilityOverrides.json';
import overmindAura from '../../data/euna/calculator/overmindAuraModel.json';
import coverageReasons from '../../data/euna/calculator/abilityCoverageReasons.json';
import nativeRelevance from '../../data/euna/calculator/abilityRelevance.json';
import augmentControls from '../../data/euna/calculator/augmentControlModels.json';
import blackHoleControls from '../../data/euna/calculator/blackHoleControlModels.json';
import hiddenAbilityModels from '../../data/euna/calculator/hiddenAbilityModels235.json';
// Keep source-only classifications distinguishable from native graph reviews.
export const ABILITY_RELEVANCE = {...talandarControls, ...behemothControls, ...thrasherRelevance, ...augmentControls, ...blackHoleControls, ...nativeRelevance,
  ...Object.fromEntries(hiddenAbilityModels.additional.filter(row=>row.status==='control').map(row=>[
    `${row.unitId}:${row.command}`,{classification:'source-control-only',reason:row.description},
  ]))};
import execution from '../../data/euna/calculator/abilityExecution.json';
import legacyAbilityCatalog from '../../data/euna/calculator/abilityCatalog.json';

const hiddenAdditionalAbilities=hiddenAbilityModels.additional.map(({command,description,name,unitId,unitName,status})=>({
  id:`${unitId}:${command}`,catalogAbilityId:command,description,name,unitId,unitName,status,
  ...(status==='pending' ? {availability:{kind:'automatic',menuEligible:true,reason:'Available on the NA 23.5 command card.'}} : {}),
  ...(status==='passive' ? {availability:{menuEligible:false},coverageReason:description} : {}),
}));
// NA 23.5 overrides two commands inherited by the 23.4 roster. Keep
// the archived extraction intact and distinguish autocast from availability.
const spectrePulse='spectre:UltrasonicPulse';
const pulseUnavailable='Spectre has zero maximum energy. Oil Spill costs 125 energy and only slows enemies.';
const changedCommands={
  [spectrePulse]:{energyCost:'125',cooldown:'0',status:'unavailable',description:pulseUnavailable,
    availability:{kind:'insufficient-energy-capacity',menuEligible:false,reason:pulseUnavailable}},
  'hydralisk:HydraliskFrenzy':{status:'modeled',description:'Autocasts while attacking.',
    availability:{kind:'automatic',menuEligible:true,reason:'NA 23.5 clears the Frenzy research requirement.'}},
};
function currentCommand(row) {
  const change=changedCommands[row.id];
  if (!change) return row;
  return {...row,...change,availability:{...row.availability,...change.availability,
    requirements:[],defaultAutocast:true,mapAbilityOverride:true}};
}
// Only the UI and coverage audit consume the catalog. Keep the full
// descriptions out of workers that only import the execution policy.
const currentCatalog=()=>[...legacyAbilityCatalog.map(currentCommand),...hiddenAdditionalAbilities];
export const UNIT_ABILITY_CATALOG = /* @__PURE__ */ currentCatalog();
const hiddenExecution = Object.fromEntries(hiddenAbilityModels.additional.flatMap(row=>row.status==='passive' ? []
  : [[`${row.unitId}:${row.command}`,{supportsAutocast:true,defaultOn:row.defaultOn,enabled:true,evidence:'NA 23.5 map command'}]]));
// SC2_FIXED_4096: boolean policy only; no numeric operations or new formulas.
export const MODELED_ABILITIES = [
 {id:prideYamato.id,unitId:prideYamato.unitId,name:'Pride of Augustgrad',spellId:prideYamato.id,spellName:prideYamato.name,
  executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 native autocast and damage controls'},
  description:'Autocasts a 240-base Spell hit that bypasses armor. Spell buffs and available energy affect the average. It hits ground and air targets.',
  incompleteReason:'Stationary base-regeneration tests found no ordinary weapon loss. Opening casts, exact acquisition and other attack clocks remain approximate.'},
 {id:'rogue-purifier:RoguePurifierAssaultDroneHangar',unitId:'rogue-purifier',name:'Rogue Purifier',
  spellId:'rogue-purifier:RoguePurifierAssaultDroneHangar',spellName:'Observer Alpha',
  executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 automatic magazine deployment'},
  executionLabel:'Automatic drone deployment',
  description:'Adds the Ranged damage from two automatically deployed Alpha drones. Their independent attacks use Protoss Mech research and the inherited five-second weapon period.',
  incompleteReason:'Live stationary controls verified both drones and their five-second weapon period. Moving target access and recall downtime remain approximate.'},
 {id:'rogue-purifier:RoguePurifierShieldDroneHangar',unitId:'rogue-purifier',name:'Rogue Purifier',
  spellId:'rogue-purifier:RoguePurifierShieldDroneHangar',spellName:'Observer Omega',
  executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 automatic magazine and CorruptionKR command'},
  sharedEnemyDebuffId:'hybridlope:Corruption',
  description:'Two Omega drones cast Corruption for 40 energy each. Each drone regenerates 5 energy per local second plus 0.25 per Master Cooldown upgrade. SP and rune acceleration affect the drones. God of Time doubles their clock while active. Their 30% damage amplification shares coverage with Hybridlope.',
  incompleteReason:'Stationary tests verified drone casts with Master Cooldown and Hall of Fame. Target access, refresh timing and overlap with Hybridlope remain estimates.'},
 {id:warp.id,unitId:warp.unitId,name:'Hologram Nemesis',spellId:warp.id,spellName:'Hologram Warp',
  executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 map command'},
  description:'Autocasts a field around a nearby ground enemy. Covered enemies lose 25 life and shield armor, increasing the damage they take from the build.',
  incompleteReason:'Native controls verified armor reduction on nearby ground targets, including targets burning from Purifier Colossus attacks. Cast acquisition and coverage use average enemy spread.'},
 {id:'malash:PitMalashSuperMove',unitId:'malash',name:'Malash',spellId:'malash:PitMalashSuperMove',spellName:'Explosive Glaive',
  executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 map command and suppressed-weapon damage control'},
  description:'Costs 200 energy and deals one burst of physical Splash damage to up to seven enemies. Uses Protoss Bio research and a sustained energy-based cast rate. Edit average extra targets in Build Units.',
  incompleteReason:'The estimate assumes Hold Position. Native directed attacks suppressed casting. Paired Hold Position controls support the energy-based cast rate without an ordinary attack penalty. Multi-target acquisition and exact attack timing remain approximate.'},
 {id:'apocalisk:ImmortalShakurasShadowCannon',unitId:'apocalisk',name:'Apocalisk',spellId:'apocalisk:ImmortalShakurasShadowCannon',spellName:'Shadow Cannon',
  executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 map command and suppressed-weapon damage control'},
  description:'Autocasts up to eight Ranged hits on one enemy. The DPS estimate caps useful damage at one full-health target. Uses Terran Mech research and the existing energy and cooldown average under Hold Position.',
  incompleteReason:'Hold Position controls verified eight hits on surviving targets and ordinary cleave during repeated casts. An early kill left the nearby alternate unharmed. Exact acquisition and remaining target health stay approximate.'},
 ...hiddenAbilityModels.selfBuffs.map(({unitId,unitName,command,name,description})=>{
   const id=`${unitId}:${command}`;
   return {id,unitId,name:unitName,spellId:id,spellName:name,description,
     executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 map command'}};
 }),
 {id:'hydralisk:HydraliskFrenzy',unitId:'hydralisk',name:'Hydralisk',spellId:'hydralisk:HydraliskFrenzy',spellName:'Frenzy',executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 native Hydralisk command and combat trace'},
  description:'While attacking, Hydralisk autocasts a 1.5× attack-speed multiplier for one local second on a 30-local-second cooldown. The sustained estimate averages that uptime.'},
 {id:'tyrannozor:HydraliskFrenzy',unitId:'tyrannozor',name:'Tyrannozor',spellId:'tyrannozor:HydraliskFrenzy',spellName:'Frenzy',executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 map command'},
  description:'While attacking, Tyrannozor autocasts a 1.5× attack-speed multiplier for one local second on a 30-local-second cooldown. The sustained estimate averages that uptime.'},
 {id:'tyrannozor:WildMutationKR',unitId:'tyrannozor',name:'Tyrannozor',spellId:'tyrannozor:WildMutationKR',spellName:'Wild Mutation',executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 map command'},
  description:'Costs 250 energy and grants up to five eligible nearby allies a 1.2× attack-speed multiplier for 15 local seconds. Select the recipients in your build. Automatic uptime shares the available hits among them; the caster cannot buff itself.',
  incompleteReason:'Native Hold Position casts buffed eligible owned units, including an air-only attacker. The estimate assumes access to a valid cast target and shares the five slots among assigned eligible peers.'},
 {id:'the-last-dominator:HybridDominatorVoidGravitonPrison',unitId:'the-last-dominator',name:'The Last Dominator',spellId:'the-last-dominator:HybridDominatorVoidGravitonPrison',spellName:'Graviton Prison',description:'Autocast lifts one enemy and increases its incoming damage by 30%. The estimate uses the target’s clock and remaining life for up to eleven Spell hits and airborne exposure. Ordinary weapons use their native target filters.',incompleteReason:'Prison amplifies eligible hits, including C4 on the lifted target. Toss Grenade misses the lifted target. Both spells can still hit nearby ground enemies. Target changes and overlap with other lifts are averaged.'},
 {id:'titan-mech-fighter:TitanMechBombardment',unitId:'titan-mech-fighter',name:'Arch Fighter',spellId:'titan-mech-fighter:TitanMechBombardment',spellName:'Bombardment',description:'Hold Position autocast averages seven delayed Spell blasts with editable splash targets. The cast rate is limited by energy and time spent casting, which also reduces ordinary attacks.'},
 {id:'artosilope:MothershipCoreEnergize',unitId:'artosilope',name:'Artosilope',spellId:'artosilope:MothershipCoreEnergize',spellName:'Energize',incompleteReason:'Provider exchange assumes sustained demand once seeded. Automatic sharing skips units without enabled energy spenders. Ordinary attack availability is estimated from paired native windows at different cast rates. Startup, recipient competition and unused pulses remain approximate. Use cast and useful-refill overrides for observed rates.',description:'Shares one provider cast budget among selected eligible units. Ten fixed maximum-energy refill pulses supply a world-time average, not a regeneration multiplier. Automatic rates use provider native regeneration, jewels, duplicate losses and clock. Selecting other Artosilopes can recycle part of the budget. Cast and useful-refill overrides account for different observed rates and unused energy. Select recipients below.'},
  {id:'vorazun-champion:VorazunShadowFury',unitId:'vorazun-champion',name:'Vorazun',spellId:'vorazun-champion:VorazunShadowFury',spellName:'Shadow Fury',description:shadowFuryModels[0].description},
  {"id": "alarak-champion:AlarakDeadlyCharge", "unitId": "alarak-champion", "name": "Alarak", "spellId": "alarak-champion:AlarakDeadlyCharge", "spellName": "Deadly Charge", "description": "A successful opening charge deals one independently graded 120-base Ranged hit using Protoss Bio research, physical AD, final damage and critical averages, without armor subtraction or splash. Enter expected successful automatic charges per round in Build Units; default zero assumes stationary Hold Position, which blocks this autocast. The two-second cooldown only caps the selected rate; it does not imply repeated charges against the same nearby target. Ordinary attack loss is separately editable, default zero. Movement, exact reacquisition, cast timing and overkill are not simulated."},
  {"id": "artanis:ArtanisLightningDash", "unitId": "artanis", "name": "Artanis", "spellId": "artanis:ArtanisLightningDash", "spellName": "Lightning Dash", "description": "One independently graded 140-base physical Splash hit uses Protoss Bio research, AD, total damage, physical critical averages and 85% armor. Hits the main ground target plus up to four extras using editable average spread. Assumes Hold Position autocast; explicit attack orders suppressed casting in native controls. Energy-bound interval has an editable global floor, default 0.5 game seconds from steady saturated idle observations. While attacking under HoF, saturated casting was slower. Ordinary attack loss is editable, default zero: normal paired windows lost two of 62 hits, while saturated controls lost none. This average excludes exact acquisition, movement, interruptions and initial energy."},
  {id:'talandar:FenixWhirlwind',unitId:'talandar',name:'Talandar',spellId:'talandar:FenixWhirlwind',spellName:'Whirlwind',description:'Default-on autocast requires at least two nearby ground enemies. Six physical Splash pulses over three local seconds replace ordinary attacks. Uses Protoss Bio research, AD, total damage, critical averages and full armor per pulse. A five-target search uses editable average spread. Energy limits sustained uptime; repeated high-regeneration casts refresh one pulse train. The estimate bounds uptime by the chance of two ground enemies in the lane. It assumes contact when both are available and omits movement and starting energy.'},
  {id:'hybrid:ConsumeDNA',unitId:'hybrid',name:'Hybrid Reaver',spellId:'hybrid:ConsumeDNA',spellName:'Consume DNA',description:'Default-on, energy-free autocast deals four physical Splash hits to one ground target on a ten-second local cooldown. Uses Zerg research, AD, total damage and physical critical averages; skill damage does not increase these hits. Armor and incoming responses apply to each pulse. Splash is the damage kind, not area coverage. Ordinary attack loss is editable in Build Units, default 5% from paired native attack controls. Useful damage per cast is capped at one full target. Exact interruptions and acquisition remain approximate.'},
  {id:'xelnaga-kerrigan:KerriganEpilogue03QuantumRay',unitId:'xelnaga-kerrigan',name:"Xel'Naga Kerrigan",spellId:'xelnaga-kerrigan:KerriganEpilogue03QuantumRay',spellName:'Quantum Ray',description:'Default-on autocast schedules two 10000 NoProc hits on one visible ground or airborne target. The estimate caps useful damage at one full enemy workload per cast. Incoming responses, including Graviton Prison, apply to each hit without armor subtraction. Physical AD, skill damage and physical criticals do not increase the hit. Parent clock scales energy and cooldown while channel time stays global. Build Units has an editable cast floor and manual override for ordinary attack loss. Exact acquisition and early channel timing are averaged.'},
  {id:'terra-tron:AmonTentacleA',unitId:'terra-tron',name:'Terra Tron',spellId:'terra-tron:AmonTentacleA',spellName:'Amon Tentacle',description:'Autocast channel deals eleven 10000 NoProc hits to one surviving target. Physical AD, skill damage and physical criticals do not increase these hits; incoming debuffs and difficulty responses still apply, without armor subtraction. Sustained casting uses energy, channel time and editable acquisition overhead. Ordinary attacks lose the average channel time; edit or override this in Build Units. No initial energy, overkill, exact targeting or interrupted-channel simulation.'},
  {id:'queen-classic:SlivanPuke',unitId:'queen-classic',name:'Queen',spellId:'queen-classic:SlivanPuke',spellName:'Slivan Puke',description:'Energy-free autocast on a ten-second local cooldown. Creates one widening puddle. It can deploy at a point under a lifted enemy, but its twenty Spell pulses deal one base damage each to ground enemies. Queen damage stats and later child buffs do not scale those pulses. Extra targets use average spread and widening radii. Main-target hits depend on estimated remaining enemy life. Edit main hits, annular targets and Queen channel share in Build Units. Enabling Puke reduces ordinary Queen attack availability by the selected channel share (30% default from catalog channel/cooldown). Physical criticals, slow control, exact movement, pulse timing and simultaneous Broodling energy overflow are excluded.'},
  {id:'queen-classic:SpawnBroodlings',unitId:'queen-classic',name:'Queen',spellId:'queen-classic:SpawnBroodlings',spellName:'Spawn Broodlings',description:'Direct 40 Melee hit and one Broodling. The child uses its own Zerg research, attack interval and lifetime; Queen stats do not transfer. Photon Accelerator assignments to Queen also cover the child, with its own recipient clock. Flower pollen and Viper cloud do not qualify. Edit average Broodling attack uptime in Build Units. Melee hits do not crit. Sustained energy average excludes initial energy, pursuit, exact acquisition and cast interruptions. Concurrent Puke interruptions and possible high-regeneration energy overflow remain averaged rather than scheduled.'},
  {id:'high-templar-taldarim:VoidHighTemplarPsiOrb',unitId:'high-templar-taldarim',name:'Ascendant',spellId:'high-templar-taldarim:VoidHighTemplarPsiOrb',spellName:'Psi Orb',description:'Moving orb makes six Spell searches that can hit ground or airborne enemies. Main-target hits average targets within autocast range. Extra hits average moving circles and enemy spread. Repeated hits count separately, with skill damage, Protoss Bio research and full target armor. Edit both averages in Build Units. Physical criticals do not apply. Native Hold Position controls support casting while attacking at base regeneration; exact acquisition, movement and high-energy attack displacement are excluded.'},
  ...[['commando-raynor','Commando Raynor','RaynorC4','C4 Charge'],['tychus','Tychus','BonesTossGrenade','Toss Grenade']].map(([unitId,name,ability,spellName])=>({id:`${unitId}:${ability}`,unitId,name,spellId:`${unitId}:${ability}`,spellName,description:'Physical Splash damage uses attack damage, physical critical averages and 150% of target armor. C4 scales with Terran Bio research and hits the primary plus up to four extra enemies; grenade has a fixed base amount and hits up to four enemies total. Default splash uses average spread and enemy body size; edit it in Build Units. Energy-bound sustained average assumes control-only abilities are disabled and excludes initial energy, exact acquisition, travel and cast interruptions.'})),
  {id:'alarak-champion:AlarakKnockback',unitId:'alarak-champion',name:'Alarak',spellId:'alarak-champion:AlarakKnockback',spellName:'Destruction Wave',description:'One physical Splash hit per ground enemy across the damage wave. Uses Protoss Bio research, attack damage, physical critical averages and full target armor. Extra targets default to average wave coverage and can be edited in Build Units. Sustained energy average excludes initial energy, body-edge interception, exact acquisition and cast interruptions. Enemy movement and its effect on ordinary attacks are excluded.'},
  {id:'tal-mothership:SOAMothershipLineAttack',unitId:'tal-mothership',name:'Tal Mothership',spellId:'tal-mothership:SOAMothershipLineAttack',spellName:'Line Attack',description:'Default-on autocast deals at most one Spell hit per eligible ground or airborne enemy. Uses Protoss Mech research, skill damage and full target armor. Clock changes both cast frequency and line coverage. Adjust expected contacts in Build Units.',incompleteReason:'Line coverage is averaged across six tested time scales. Paired stationary tests found matching ordinary hit counts with or without Line Attack at base and higher regeneration. Moving targets and exact acquisition remain approximate.'},
  {id:'spear-of-adun:SOAPurifierBeam',unitId:'spear-of-adun',name:'Spear of Adun',spellId:'spear-of-adun:SOAPurifierBeam',spellName:'Purifier Beam',description:'Default-on autocast needs a full-life enemy. Its spawned field deals up to 120 Spell pulses per target. Protoss Mech research applies independently of the carrier’s damage bonuses. Change the main-target pulse count and expected extra targets in Build Units.',incompleteReason:'Fresh enemies limit casts, with repeats allowed before the first field hits. Main-target pulses use average enemy lifetime unless overridden. Exact field movement and simultaneous acquisitions by multiple casters remain approximate.'},
  {id:'selendis:PhoenixDoubleGravitonBeam',unitId:'selendis',name:'Selendis',spellId:'selendis:PhoenixDoubleGravitonBeam',spellName:'Graviton Beam',description:'Charged autocast lifts eligible ground enemies for ten game seconds. The sustained estimate uses one charge every five local seconds. Selendis keeps firing, and ground-only weapons use the average availability of other targets.',incompleteReason:'The charged lift affects ordinary targeting. Exact target switching, opening charge bursts, and spell or splash interactions remain approximate.'},
  {id:'hybrid-nemesis:GravitonBeamVoidCampaign',unitId:'hybrid-nemesis',name:'Hybrid Nemesis',spellId:'hybrid-nemesis:GravitonBeamVoidCampaign',spellName:'Graviton Beam',description:'Autocast lifts one ground enemy at or above 75% life. The caster’s cooldown and healthy target supply govern airborne exposure. Nemesis can still attack raised enemies. Its ordinary DPS includes the measured firing interruption.',incompleteReason:'Ground-only weapons use an average estimate of alternate targets. Exact target switching and spell or splash interactions remain approximate.'},
  {id:'spec-ops-nova:NovaPsiStrike',unitId:'spec-ops-nova',name:'Special Ops Nova',spellId:'spec-ops-nova:NovaPsiStrike',spellName:'Nova Weapon Psi Blade',description:'Default-on autocast can spend energy before enemies are close enough to take damage. The stationary estimate averages one NoProc hit per affected ground enemy and uses native repeat-hit measurements at high regeneration. Edit main-target hits and extra targets in Build Units. Ordinary attack uptime uses paired native hit counts at base and faster regeneration.',incompleteReason:'Stationary damage and ordinary attack loss use native controls. Movement, target turnover and loss above the tested regeneration remain approximate.'},
  {id:'sarah-kerrigan:PsionicLift',unitId:'sarah-kerrigan',name:'Sarah Kerrigan',spellId:'sarah-kerrigan:PsionicLift',spellName:'Psionic Lift',description:'Autocast deals three Spell pulses per affected enemy. Uses skill damage and applicable total damage bonuses. Extra targets use the measured 1.75 radius and enemy body size, with an override in Build Units. The sustained energy estimate assumes enemies survive all three pulses. Raised ground enemies stay targetable by ground weapons. Sarah’s own ordinary attack uptime uses paired native hit counts. Fast reapplication can change pulse counts.'},
  {id:'karax-champion:PhaseCannon',unitId:'karax-champion',name:'Karax',spellId:'karax-champion:PhaseCannon',spellName:'Phase Cannon',
    description:'Summons a Photon Cannon every 30 local seconds. The cannon attacks for up to 60 seconds after startup and uses its own Protoss Mech research and entry rank. Flower pollen assigned to this Karax entry also reaches its cannons. Fury buffs check for new cannons every half second. God of Time speeds up both attacks and expiration for cannons present when cast. Adjust cannon attack uptime in Build Units.',
    incompleteReason:'Cannon rank odds use GP and current Professional Basic Rank. Paired stationary SC2 controls showed no consistent Servitor attack loss. Cannon difficulty, Torment, SP, team and rune effects use average first refreshes in your lane. Exact refresh alignment and target access remain approximate.'},
  {id:'torrasque:PoisonNova',unitId:'torrasque',name:'Torrasque',spellId:'torrasque:PoisonNova',spellName:'Poison Nova',description:'One Spell hit on up to six ground or airborne enemies in radius 3, using Zerg research, skill damage and 75% of target armor. Autocast needs a nearby eligible ground enemy within range 2. Extra targets use an average spread and can be edited in Build Units. Sustained energy average excludes initial energy and exact acquisition; physical criticals do not apply.'},
  {id:'hybrid-nemesis:NovaGadgetPulseGrenades',unitId:'hybrid-nemesis',name:'Hybrid Nemesis',spellId:'hybrid-nemesis:NovaGadgetPulseGrenades',spellName:'Pulse Grenade',description:'One Spell hit per ground or airborne enemy, with full damage inside radius 1.5 and 60% damage out to 2.5. Graviton Prison amplifies eligible hits in both rings. Both Zerg and Protoss Bio research affect its base amount. Skill damage and per-target armor apply; physical criticals do not. Extra targets default to average spread and can be edited in Build Units. Sustained energy average assumes Hold Position autocast. Casts reduce Oracle attack time. Initial energy, exact acquisition and travel are excluded.'},
  {id:'broodlord:CorruptionBomb',unitId:'broodlord',name:'Broodlord',spellId:'broodlord:CorruptionBomb',spellName:'Corruption Bomb',description:'One Spell hit per ground enemy in radius 2.2, using Zerg research and per-target armor. The persistent delay does not multiply hits. Extra targets default to an average spread and can be adjusted in Build Units. Sustained energy average excludes initial energy, exact acquisition and travel.'},
  {id:'hybrid-dominator:ZHybridPlasmaBlast',unitId:'hybrid-dominator',name:'Hybrid Dominator',spellId:'hybrid-dominator:ZHybridPlasmaBlast',spellName:'Plasma Blast',description:'A physical Splash direct hit plus one 25% Spell area hit. Physical AD and critical averages apply only to the direct hit; skill damage applies to the area hit. The area hit can hit the primary again when alone, so crowding redistributes that one hit without increasing total no-overkill damage. Sustained energy average excludes initial energy and exact cast timing.'},
  {id:'void-seeker:VoidSeekerPhaseMineBlast',unitId:'void-seeker',name:'Void Seeker',spellId:'void-seeker:VoidSeekerPhaseMineBlast',spellName:'Phase Mine Blast',description:'Five Spell damage pulses on the primary enemy and up to two extra ground targets within radius 1. Uses native Protoss Mech upgrades and per-pulse armor. Extra targets default to a spread average; adjust them in Build Units. Sustained energy average excludes initial energy, travel and exact acquisition.'},
  ...[['k5-kerrigan','K5 Kerrigan','MindBolt','Mind Bolt'],['leviathan','Leviathan','BioPlasmidDischarge','Bio-plasmid Discharge']].map(([unitId,name,ability,spellName])=>({id:`${unitId}:${ability}`,unitId,name,spellId:`${unitId}:${ability}`,spellName,description:'Secondary single-target Spell damage. Sustained energy-based average uses native source stacks and armor response; attack speed and physical critical bonuses do not apply. Initial energy, acquisition, travel and interruptions are excluded.'})),
  ...[['hyperion','Hyperion','HyperionKorhalYamato'],['gorgon-cruiser','Gorgon Cruiser','SJPirateYamato'],['pirate-capital-ship','Pirate Capital Ship','SJPirateYamato']].map(([unitId,name,ability])=>({id:`${unitId}:${ability}`,unitId,name,spellId:`${unitId}:${ability}`,spellName:'Yamato',description:'Secondary spell damage, added to Spell-inclusive DPS. Native damage and source stacks use a sustained energy/cooldown average. Initial energy, travel, cast interruption, overkill and exact shield spill are excluded. Spell hits do not trigger physical critical handlers.'})),
  {id:'amon:ArtanisStasisField',unitId:'amon',name:'Amon',spellId:'amon:ArtanisStasisField',spellName:'Curse',description:'Curses up to five enemies for 10 seconds, increasing incoming damage by about 40%. Average enemy coverage uses cooldown and spread; crowd control adds no DPS.'},
  {id:'spec-ops-nova:NovaGadgetFlashBangGrenades',unitId:'spec-ops-nova',name:'Special Ops Nova',spellId:'spec-ops-nova:NovaGadgetFlashBangGrenades',spellName:'Flashbang',description:'Enemies in the blast take about 40% more damage for four seconds. Average coverage uses the 15-second local cooldown and spread; the stun adds no DPS.'},
  {id:'corsairmp:CorsairMPDisruptionWeb',unitId:'corsairmp',name:'Corsair',spellId:'corsairmp:CorsairMPDisruptionWeb',spellName:'Disruption Web',description:'Enemies in the web take about 15% more damage. Average coverage uses 200 energy per cast and the ten-second cloud. Duplicate webs refresh coverage rather than stacking damage.'},

  {id:'viper:BlindingCloud',unitId:'viper',name:'Viper',spellId:'viper:BlindingCloud',spellName:'Damage Cloud',description:'Map override: assigned eligible owned units gain 25% physical damage, with no spell damage bonus. Average uptime uses the world-time cloud and clock-scaled regeneration and buff tail. Assumes targets remain in the cloud; placement is not simulated. Artifact, Auto Turret and unverified summoned attackers are excluded.'},
  {id:'super-space-starship:SuperStimpackNova',unitId:'super-space-starship',name:'Super Space Starship',spellId:'super-space-starship:SuperStimpackNova',spellName:'Super Stimpack',description:'Autocast attack-speed buff: adds 50% attack speed for 15 seconds on a 25-second cooldown, averaging 60% uptime. The map’s additive attack speed bonus applies to the native two-missile primary.'},
  {id:'void-ray:VoidRaySwarmDamageBoost',unitId:'void-ray',name:'Void Ray',spellId:'void-ray:VoidRaySwarmDamageBoost',spellName:'Prismatic Alignment',description:'Adds 50% physical damage while active. Uses the map’s 10-second duration and 400 energy cost, with an energy-based average for each Void Ray. Initial energy and exact autocast timing are excluded.'},
  {id:'raven:SeekerMissile',unitId:'raven',name:'Raven',spellId:'raven:SeekerMissile',spellName:'Seeker Missile',executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'User-confirmed primary attack; explicitly attached native control'},description:'Raven attacks through Seeker Missile. Physical splash damage uses AD, critical averages and native upgrades; energy regeneration sets the sustained average. Graviton Prison increases primary and splash damage on targets imprisoned at impact. Turning this off disables Raven attack DPS.'},
  {id:'zeus-bomber:TitanMechRepelKR',unitId:'zeus-bomber',name:'Zeus Bomber',spellId:'zeus-bomber:TitanMechRepelKR',spellName:'Repel',
   executionOverride:{supportsAutocast:true,defaultOn:true,enabled:true,evidence:'NA 23.5 map command and native parent effect controls'},
   description:'Costs 10 energy and deals one Spell hit per affected ground enemy, up to 40. The sustained estimate uses the 2.4-second local cooldown and Terran Mech research. Edit average extra targets in Build Units.',
   incompleteReason:'Sustained stationary trials measure Repel delays when Lightning Storm spends energy. Disable this adjustment in Build Units if Storm is off. Moving targets and external refills remain approximate.'},
  {id:'hercules:TitanMechRepel',unitId:'hercules',name:'Hercules Bomber',spellId:'hercules:TitanMechRepel',spellName:'Repel',description:'Repel spends the entire 10-energy pool. Automatic timing uses measured group averages and interpolates between tested speeds and regeneration rates. Spell damage hits up to 40 unique targets once each. Efficiency and extra targets are editable in Build Units.'},
  {id:'swarm-hostmp:SpawnLocustsTargeted',unitId:'swarm-hostmp',name:'Swarm Host',spellId:'swarm-hostmp:SpawnLocustsTargeted',spellName:'Spawn Locusts',description:'Steady-state summoned Locust average. Disable this estimate if Spawn Locusts is locked in your match. Parent energy and acceleration set cast rate. Child damage excludes parent profile modifiers; friendly and shrine buffs apply separately. Ranged/melee mix and attack uptime are editable in Build Units.'},
  {id:'widow-mine:WidowMineAttack',unitId:'widow-mine',name:'Widow Mine',spellId:'widow-mine:WidowMineAttack',spellName:'Widow Mine Attack',description:'Assumes an armed burrowed mine. Direct and extra-target splash hits use spell damage and separate upgrades. The average includes cooldown, preparation and half-second scans. Fractional speeds can alternate between two shot intervals.'},
  {id:'fusion-reactor:OdinNuclearStrike',unitId:'fusion-reactor',name:'Nuclear Launcher',spellId:'fusion-reactor:OdinNuclearStrike',spellName:'Nuclear Strike',description:'Sustained autocast deals physical Splash damage to eligible ground and airborne enemies in all three rings. Acceleration scales the finish stage. Attack speed leaves its timing unchanged. Initial energy and interrupted casts are excluded.'},
  {id:'stetmann:GuardianShield',unitId:'stetmann',name:'Stetmann',spellId:'stetmann:GuardianShield',spellName:'Photon Accelerator',description:'Photon Accelerator grants 15% attack speed to up to eight nearby units per pulse. Stetmann can receive it. Structures are excluded.'},
  { id: 'artifact', name: 'Artifact', unitId: 'artifact', spellId: 'artifact:EnergyNova', spellName: 'Energy Nova', description: 'Default-on autocast with an initial Splash hit and five periodic Splash hits. Uses native energy, cooldown and per-hit damage. Target coverage is editable in Build Units.' },
  { id: 'artifact-energy', name: 'Artifact', unitId: 'artifact', spellId: 'artifact:XelNagaHealingShrine', spellName: 'Healing Shrine', description: 'Default-on autocast restores roughly 20% of maximum energy to eligible units in range. Select recipients and adjust the useful refill in this build.' },
  {id:'void-thrasher',name:'Void Thrasher',unitId:'void-thrasher',spellId:'void-thrasher:KaiserWormScourgeMissile',spellName:'Void Missile',description:'Four single-target Spell hits use native skill/total damage and incoming responses without armor subtraction or physical criticals. Energy-bound casting has an editable observed .5-second floor. The global four-shot persistent can overlap casts; it is not a channel lock. Ordinary attack loss is editable, default zero from normal paired controls; HoF controls showed some loss. Initial energy, movement, interruption and exact acquisition are excluded. Void Thunder is control-only and omitted.'},
  { id: overmindAura.spellId, spellId: overmindAura.spellId, unitId: 'overmind', name: 'Overmind', spellName: 'Overmind final damage', description: overmindAura.reason },
  { id: 'overmind', name: 'Overmind AD stacks', unitId: 'overmind', executionLabel: 'Uses the stacks assigned in Build Units', description: 'Uses the AD stacks assigned to each unit.' },
  { id: 'hybridlope', name: 'Hybridlope', unitId: 'hybridlope', spellId: 'hybridlope:Corruption', spellName: 'Corruption', sharedEnemyDebuffId: 'hybridlope:Corruption', description: 'Corruption increases incoming damage on one enemy for up to 15 seconds. Autocast excludes already corrupted enemies. Providers share the wave’s available targets. You can override average enemy coverage.' },
  ...[
    ['flower-power', 'OracleRevelation', 'Pollen of Power', 'Physical damage +20% and spell damage +40%.'],
    ['flower-wind', 'OracleRevelation2', 'Pollen of Wind', 'Attack speed +15%.'],
    ['flower-mist', 'OracleRevelation22', 'Pollen of Mist', 'Enemy damage taken +10%.'],
  ].map(([id, spell, spellName, effect]) => ({ id, name: 'Flower', unitId: 'flower',
    spellId: `flower:${spell}`, spellName,
    description: `${effect} Three Flowers assume all three pollens are continuously active. ${id==='flower-mist' ? 'With fewer than three Flowers, Mist uses shared pollen casts and expected enemy coverage. You can edit enemy coverage below.' : 'With fewer Flowers, friendly buff uptime uses energy and cooldown limits; exact cast timing is not simulated.'}` })),
  ...[
    ['stukov','Stukov','infested-stukov','DevastatingShot','Devastating Shot'],
    ['talTempest','Tal Tempest','tempest-purifier','LightningBomb','Lightning Bomb'],
    ['tassadar','Tassadar','tassadar','PsiStorm','Psi Storm'],
    ['vessel','Vessel','science-vessel','Irradiate','Irradiate'],
  ].map(([id,name,unitId,spell,spellName]) => ({ id, name, unitId, ...(spell ? { spellId: `${unitId}:${spell}`, spellName } : {}), description: id==='vessel' ? 'Irradiate adds initial Spell damage, periodic Ranged damage and average enemy damage amplification. Expected casts reduce ordinary weapon availability. Select average extra targets in Build Units.' : id==='tassadar' ? 'Psi Storm adds nine Spell hits per target that stays in the storm. Each search refreshes damage amplification. Expected casts use a measured ordinary attack loss estimate. Adjust extra targets in Build Units or override enemy coverage here.' : id==='talTempest' ? 'Lightning Bomb adds single-target Spell damage and average damage amplification. Autocast requires a target with at least 75% life. All Tal Tempests share the wave’s estimated eligible targets. Only ticks reached before the target dies contribute damage. Expected casts also reduce ordinary attack availability using paired native tests.' : id==='stukov' ? 'Devastating Shot hits one ground target and then increases its damage taken for up to five seconds. The calculator estimates both effects. Edit enemy coverage to account for different targeting.' : 'Average damage amplification estimate. Native base regeneration, jewels and available limit-break acceleration set its energy budget; Artifact energy and target coverage remain approximate. Direct spell damage is not included.', support: true })),
];
// SC2_FIXED_4096: boolean aliases only. Both saved names refer to one estimate;
// any explicit false wins until the user changes that spell's choice.
const modeledSpellIds = new Set(MODELED_ABILITIES.flatMap(a => a.spellId ? [a.spellId] : []));
const toggleAliases = new Map(MODELED_ABILITIES.filter(a => a.spellId).flatMap(a => {
  const ids = [a.id, a.spellId];
  return ids.map(id => [id, ids]);
}));
export function abilityExecution(id) {
  if (id===spectrePulse) return {supportsAutocast:true,defaultOn:true,enabled:false,evidence:pulseUnavailable};
  const ids=toggleAliases.get(id) ?? [id];
  const native=MODELED_ABILITIES.find(a=>a.executionOverride && ids.includes(a.id))?.executionOverride ?? ids.map(key=>hiddenExecution[key] ?? execution[key]).find(Boolean) ?? null;
  // Calculator defaults follow the NA 23.5 moving-wave audit. Preserve catalog metadata.
  if(native && ids.some(key=>['prometheus-company:StimpackMarauderKR','miles-blaze-lewis:StimpackMarauderKR','k5-kerrigan:MindBolt'].includes(key))) return {...native,defaultOn:false};
  return native;
}
// SC2_FIXED_4096: execution policy is boolean. Manual-only unit spells are
// excluded even when an older preset saved them enabled. Unknown legacy passive
// estimates retain their separate audit status; shrine/gem choices are unaffected.
export function isManualUnitAbility(id) {
  const native=abilityExecution(id);
  return native!==null && native.supportsAutocast===false;
}
// SC2_FIXED_4096: reviewed relevance is categorical policy, with no numeric model.
export const isControlOnlyAbility=id=>['control-only','source-control-only'].includes(ABILITY_RELEVANCE[id]?.classification);
// SC2_FIXED_4096: native command availability, not a new damage formula.
export const abilityBlockReason=id=>id===overmindAura.spellId && !overmindAura.automaticAvailable
  ? overmindAura.reason : coverageReasons[id]?.blockedAutomaticReason ?? null;
export const isAutocastBlockedAbility=id=>Boolean(abilityBlockReason(id));
// SC2_FIXED_4096: map availability is categorical. User-confirmed absent
// abilities cannot be restored by inherited campaign defaults or saved choices.
export const isMapUnavailableAbility=id=>id===spectrePulse || mapAvailabilityOverrides[id]?.available===false;
export const selectableModeledAbilities=()=>MODELED_ABILITIES.filter(ability=>!isManualUnitAbility(ability.id)&&!isControlOnlyAbility(ability.id)&&!isMapUnavailableAbility(ability.id)&&!isAutocastBlockedAbility(ability.id));
export function isAbilitySelected(toggles, id, flowerTrio = false) {
  if (isMapUnavailableAbility(id) || isManualUnitAbility(id) || isControlOnlyAbility(id) || isAutocastBlockedAbility(id)) return false;
  const ids=toggleAliases.get(id) ?? [id];
  if (ids.some(key=>toggles?.[key] === false)) return false;
  if (ids.some(key=>toggles?.[key] === true)) return true;
  // Old Artifact switch controlled both effects. Preserve that saved opt-out
  // until a separate energy choice exists; native Energy Nova alone is distinct.
  if (ids.includes('artifact-energy') && toggles?.artifact === false) return false;
  if (flowerTrio && ids.some(key=>['flower-power','flower-wind','flower-mist'].includes(key))) return true;
  const native=abilityExecution(id);
  return native ? native.defaultOn && native.enabled : true;
}
export const isAbilityEnabled = (settings, id) => settings?.abilitiesEnabled !== false && isAbilitySelected(settings?.abilityToggles, id, settings?.flowerTrio);
export function setAbilityChoice(toggles, id, checked) {
  const ids=toggleAliases.get(id) ?? [id];
  // Freeze the pre-edit energy choice when editing the newly separated field,
  // so the compatibility fallback cannot couple two independent UI switches.
  const energyChoice=ids.includes('artifact') ? {'artifact-energy':isAbilitySelected(toggles,'artifact-energy'),'artifact:XelNagaHealingShrine':isAbilitySelected(toggles,'artifact-energy')} : {};
  return {...toggles,...energyChoice,...Object.fromEntries(ids.map(key=>[key,checked]))};
}

// Active combat forms are primary-attack assumptions, independent of spell choices.
const PRIMARY_ATTACK_FORM_COMMANDS=new Set(['liberator:LiberatorAGTarget','liberator:LiberatorMorphtoAG','warp-prism:PhasingMode','lurker:BurrowLurkerDown','lurkermp:BurrowLurkerMPDown','widow-mine:WidowMineBurrow']);

export function groupUnitAbilities(catalog, units, { showAll = false, search = '' } = {}) {
  const built = new Set(units.filter(u => Number(u.count) > 0).map(u => u.unitId));
  const query = search.trim().toLowerCase();
  const groups = new Map();
  for (const ability of catalog) {
    if (isMapUnavailableAbility(ability.id) || isManualUnitAbility(ability.id) || isControlOnlyAbility(ability.id) || isAutocastBlockedAbility(ability.id) || PRIMARY_ATTACK_FORM_COMMANDS.has(ability.id) || modeledSpellIds.has(ability.id) || ability.availability?.menuEligible === false) continue;
    if (!showAll && !built.has(ability.unitId)) continue;
    if (query && !`${ability.unitName} ${ability.name} ${ability.catalogAbilityId}`.toLowerCase().includes(query)) continue;
    if (!groups.has(ability.unitId)) groups.set(ability.unitId, { unitId: ability.unitId, name: ability.unitName, abilities: [] });
    groups.get(ability.unitId).abilities.push(ability);
  }
  return [...groups.values()];
}

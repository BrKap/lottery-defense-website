// SC2_FIXED_4096: perk selection and player counts are integers. Damage is
// applied through native behavior IDs in statSources, not rounded percentages.
export const TITLE_LEVELS = {'Rookie':1,'Beginner':2,'Amateur':3,'Professional':4,'Expert':5,'Master':6,'Divine':7,'The One':8,'The One II':9,'The Zero':10};
export const TITLE_PERK_PAIRS = [
  {key:'beginner',title:'Beginner',level:2,options:[[1,'Helper'],[2,'Mickle']]},
  {key:'amateur',title:'Amateur',level:3,options:[[3,'Card Master'],[4,'Horse Master']]},
  {key:'professional',title:'Professional',level:4,options:[[5,'Max Interest'],[6,'Gas Bank']]},
  {key:'expert',title:'Expert',level:5,options:[[7,'Phoenix'],[8,'Maginot']]},
  {key:'master',title:'Master',level:6,options:[[9,'Rank Master'],[10,'Upgrade Master']]},
  {key:'divine',title:'Divine',level:7,options:[[11,'Energizer'],[12,'Bless']]},
];
export const createTitlePerks = () => ({mode:'default',godSelected:false,choices:Object.fromEntries(TITLE_PERK_PAIRS.map(pair=>[pair.key,pair.options[0][0]])),otherBlessProviders:0,otherLowTitlePlayers:0,maginotUptimeMode:'auto',maginotUptimePercent:0,phoenixUptimePercent:0});
const integer = (value,max) => Math.max(0,Math.min(max,Math.floor(Number(value)||0)));
export function resolveTitlePerks(title,input={}, {tocMode=false,gameMode='Classic'}={}) {
  const level=TITLE_LEVELS[title]??1;
  const mode=level>=8 ? (input.mode==='strengthened'?'strengthened':'all') : 'paired';
  const active=[];
  for (const pair of TITLE_PERK_PAIRS) {
    if (level<pair.level) continue;
    if (mode==='all') active.push(...pair.options.map(([id])=>id));
    else active.push(pair.options.some(([id])=>id===Number(input.choices?.[pair.key])) ? Number(input.choices[pair.key]) : pair.options[0][0]);
  }
  const hasBless=active.includes(12);
  // Other Bless providers must be Divine+, so these two teammate groups cannot
  // overlap. ToC requires one active player (NA 23.5 MapScript 6740–6746).
  const otherSlots=tocMode || gameMode==='ToC' ? 0 : 2;
  const otherBlessProviders=integer(input.otherBlessProviders,otherSlots);
  const otherLowTitlePlayers=integer(input.otherLowTitlePlayers,otherSlots-otherBlessProviders);
  const blessProviders=otherBlessProviders+Number(hasBless);
  const lowTitlePlayers=otherLowTitlePlayers+Number(level<=6);
  const strengthened=mode==='strengthened';
  // NA 23.5 MapScript 34537–34622 awards Phoenix only in deadline cleanup.
  const hasPhoenixRevivalBonus=strengthened&&active.includes(7)&&(tocMode||gameMode==='ToC'||gameMode==='Classic');
  // SC2_FIXED_4096: MapScript gt_BF41CF11 adds 0.5 shrine energy
  // per qualifying kill and another 0.5 when this perk is strengthened.
  const energizerBonusPerKill=active.includes(11) ? strengthened ? 1 : 0.5 : 0;
  const statusBlessAttackDamage=20*blessProviders+(hasBless ? 10*lowTitlePlayers : 0);
  const blessApplications=[
    {behaviorId:hasBless&&strengthened?'DamageDouble24243':'DamageDouble2424',count:blessProviders,percent:hasBless&&strengthened?30:20,label:'Bless providers'},
    {behaviorId:'DamageDouble24242',count:hasBless?lowTitlePlayers:0,percent:10,label:'Bless low-title bonus'},
  ];
  const combatBlessAttackDamage=blessApplications.reduce((sum,app)=>sum+app.count*app.percent,0);
  // NA 23.5 MapScript 28635-36 and 29823-25: the separate GOD button
  // saves specialty slot 8. Odds check the title itself (e.g. 43103-26).
  // No extra combat behavior is attached to the saved choice.
  const godSelected=level>=10 && input.godSelected===true;
  return {level,mode,active,godSelected,hasBless,hasPhoenixRevivalBonus,energizerBonusPerKill,strengthened,otherBlessProviders,otherLowTitlePlayers,blessProviders,lowTitlePlayers,
    statusBlessAttackDamage,combatBlessAttackDamage,blessApplications};
}
// The game resets every pair to its first choice when strengthening is selected;
// players can then change any unlocked pair. All-specialty mode locks the pairs.
export function changeTitlePerkMode(input,mode) {
  return {...input,mode,...(mode==='strengthened'?{choices:createTitlePerks().choices}:{})};
}

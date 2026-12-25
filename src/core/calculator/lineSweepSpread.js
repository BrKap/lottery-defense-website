// SC2_FIXED_4096: this module integrates a spatial probability, not an engine
// scalar. Native radii/offsets enter from source-backed models; integrals and
// expected enemy counts intentionally remain wide analytical values.
export function lineSweepProbability(geometry,side) {
 // SC2_FIXED_4096: rectangle dimensions are native fixed-grid operands;
 // heading-averaged square pair density and radial moments stay analytical.
 if(geometry?.kind==='rectangle') {
  const width=Number(geometry.width),from=Number(geometry.from),to=Number(geometry.to);
  if(!(side>0)||!Number.isFinite(side)||!(width>0)||![width,from,to].every(Number.isFinite)||from>=to||Math.hypot(width/2,Math.max(Math.abs(from),Math.abs(to)))>side)return null;
  const half=width/2,area=width*(to-from);
  const quarter=(a,b)=>b===0 ? 0 : a*b*Math.hypot(a,b)/3+a**3*Math.asinh(b/a)/6+b**3*Math.asinh(a/b)/6;
  const primitive=y=>Math.sign(y)*quarter(half,Math.abs(y));
  const radialMoment=2*(primitive(to)-primitive(from));
  const squaredMoment=(to-from)*width**3/12+width*(to**3-from**3)/3;
  return Math.max(0,Math.min(1,(area-4*radialMoment/(Math.PI*side)+squaredMoment/(Math.PI*side*side))/(side*side)));
 }
 const radius=Number(geometry?.radius),centers=geometry?.centers;
 if(geometry?.kind!=='collinear-disks'||!(side>0)||!Number.isFinite(side)||!(radius>0)||!Number.isFinite(radius)||!Array.isArray(centers)||!centers.length||centers.some(d=>!Number.isFinite(d))||Math.max(...centers.map(Math.abs))+radius>side)return null;
 const signed=[...new Set(centers)];
 const distances=[...new Set(signed.map(Math.abs))].sort((a,b)=>a-b);
 // For a displacement of length r at uniformly averaged heading, two uniform
 // square points have joint density (1-4r/(pi L)+r²/(pi L²))/L² for r <= L.
 // At each r disks on either side subtend nested arcs about two opposite
 // headings. Sum the widest half-arcs, capped at pi for a full circle. This
 // counts overlapping disks once, including overlap across the anchor.
 const integrand=r=>{
  if(r===0)return 0;
  let forward=0,reverse=0;
  for(const center of signed) {
   const d=Math.abs(center);
   if(d===0){if(r<=radius){forward=Math.PI;break;}continue;}
   const cosine=(r*r+d*d-radius*radius)/(2*r*d);
   const arc=cosine<=-1 ? Math.PI : cosine<1 ? Math.acos(cosine) : 0;
   if(center<0)reverse=Math.max(reverse,arc);else forward=Math.max(forward,arc);
  }
  const angle=Math.min(Math.PI,forward+reverse);
  return 2*angle*r*(1-4*r/(Math.PI*side)+r*r/(Math.PI*side*side));
 };
 const simpson=(a,b,fa,fm,fb)=>(b-a)*(fa+4*fm+fb)/6;
 const refine=(a,b,fa,fm,fb,whole,tolerance,depth)=>{
  const m=(a+b)/2,lm=(a+m)/2,rm=(m+b)/2,fl=integrand(lm),fr=integrand(rm);
  const left=simpson(a,m,fa,fl,fm),right=simpson(m,b,fm,fr,fb),delta=left+right-whole;
  if(depth===0||Math.abs(delta)<=15*tolerance)return left+right+delta/15;
  return refine(a,m,fa,fl,fm,left,tolerance/2,depth-1)+refine(m,b,fm,fr,fb,right,tolerance/2,depth-1);
 };
 // Split at disk edges and arc-envelope switches before adaptive integration.
 const points=[0,...distances.flatMap(d=>[Math.max(0,d-radius),d,d+radius])];
 for(let i=1;i<distances.length;i++)points.push(Math.sqrt(distances[i-1]*distances[i]+radius*radius));
 // Opposite-side arcs can meet and cover a full circle inside the radius.
 for(const a of signed.filter(d=>d>0))for(const b of signed.filter(d=>d<0)) {
  const squared=radius*radius+a*b;
  if(squared>0)points.push(Math.sqrt(squared));
 }
 const end=distances.at(-1)+radius;
 const edges=[...new Set(points.filter(r=>r<=end))].sort((a,b)=>a-b);
 let probability=0;
 for(let i=1;i<edges.length;i++) {
  const a=edges[i-1],b=edges[i],fa=integrand(a),fm=integrand((a+b)/2),fb=integrand(b);
  probability+=refine(a,b,fa,fm,fb,simpson(a,b,fa,fm,fb),1e-11/edges.length,18);
 }
 return Math.max(0,Math.min(1,probability/(side*side)));
}

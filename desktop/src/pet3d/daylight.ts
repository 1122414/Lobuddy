import * as T from 'three';

// Local wall time, including timezone changes and sleep/wake. The two equal
// anchors around midday preserve the neutral studio balance.
const palette=[
  {hour:0,key:'#e2e6ff',rim:'#aabfff',power:1.58,edge:2.37},
  {hour:5,key:'#e2e6ff',rim:'#aabfff',power:1.58,edge:2.37},
  {hour:7,key:'#ffead8',rim:'#cae8ff',power:1.81,edge:2.48},
  {hour:10,key:'#fff7ef',rim:'#bddeff',power:1.85,edge:2.7},
  {hour:16,key:'#fff7ef',rim:'#bddeff',power:1.85,edge:2.7},
  {hour:18.5,key:'#ffdbc1',rim:'#e0bcff',power:1.74,edge:2.59},
  {hour:22,key:'#e2e6ff',rim:'#aabfff',power:1.58,edge:2.37},
  {hour:24,key:'#e2e6ff',rim:'#aabfff',power:1.58,edge:2.37},
].map(p=>({...p,key:new T.Color(p.key),rim:new T.Color(p.rim)}));

export function localLight(key:T.DirectionalLight,rim:T.DirectionalLight,paint:T.ShaderMaterial) {
  let last=-1;
  const white=new T.Color(1,1,1);
  const neutral=palette[3];
  const tint=(out:T.Color,color:T.Color,base:T.Color,relative:number,blend:number)=>{
    out.setRGB(color.r/base.r,color.g/base.g,color.b/base.b).multiplyScalar(relative).lerp(white,blend);
  };
  return (now=Date.now())=>{
    const minute=Math.floor(now/60_000);
    if (minute===last) return;
    last=minute;
    const date=new Date(now),hour=date.getHours()+date.getMinutes()/60;
    const i=palette.findIndex(p=>p.hour>hour);
    const a=palette[i-1],b=palette[i],w=T.MathUtils.smoothstep(hour,a.hour,b.hour);
    key.color.lerpColors(a.key,b.key,w);
    key.intensity=T.MathUtils.lerp(a.power,b.power,w);
    rim.color.lerpColors(a.rim,b.rim,w);
    rim.intensity=T.MathUtils.lerp(a.edge,b.edge,w);
    // Batched hair, velvet and foil use a separate studio shader.
    tint(paint.uniforms.dayKey.value,key.color,neutral.key,key.intensity/neutral.power,.54);
    tint(paint.uniforms.dayRim.value,rim.color,neutral.rim,rim.intensity/neutral.edge,.48);
  };
}

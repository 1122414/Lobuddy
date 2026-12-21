import * as T from 'three';
import { KEYBOARD_CENTER, KEYBOARD_KEYS, keyAccent, type KeyboardInput } from '../petKeyboard';
import { roundedProfile } from './surfaces';

const across=1.164, back=1.43;
export const caps=KEYBOARD_KEYS.map(k=>({
  ...k,x:(k.x+k.w/2-KEYBOARD_CENTER.x)*across,z:(k.y+k.h/2-KEYBOARD_CENTER.y)*back,
  width:k.w*across,depth:k.h*back,
}));
export const capHeight=4.23, depression=1.52;
const keyWidth=9*across,keyDepth=5.2*back;

// The legend is ink on the curved top, sampled in key-local coordinates.
// Allocation follows the physical layout including the wide space bar.
function engravings() {
  const surface=document.createElement('canvas');
  const unit=16;
  surface.width=128*unit;
  surface.height=36*unit;
  const c=surface.getContext('2d')!;
  c.scale(unit,unit);
  c.textAlign='center';
  c.textBaseline='middle';
  c.fillStyle='white';
  for(const k of KEYBOARD_KEYS) {
    c.save();
    c.translate(k.x+k.w/2-7,k.y+k.h/2-117.5);
    c.scale(1,1.21);
    c.font='800 '+(k.code==='SPACE'?2.52:k.label.length>1?2.69:3.12)+'px "SF Pro Text",Arial,sans-serif';
    c.fillText(k.label,0,.26,k.w*.68);
    if(k.code==='SPACE') {
      for(const d of [-1,1]) {
        c.save();
        c.scale(d,1);
        c.fill(new Path2D('M10.5 .7 Q11.3 .6 12.4 -.57 Q13.3 -1.22 14.6 -.68 Q13.2 -.45 13.36 .31 Q12.34 .03 11.47 .72 L10.6 1.14 L11 .82 L10.25 .85 Z'));
        c.fill(new Path2D('M16.3 -1.19 Q16.41 -.12 17.34 0 Q16.41 .11 16.3 1.19 Q16.19 .11 15.26 0 Q16.19 -.12 16.3 -1.19'));
        c.restore();
      }
    }
    c.restore();
  }
  const texture=new T.CanvasTexture(surface);
  texture.flipY=false;
  texture.anisotropy=4;
  return texture;
}

// A single palette drives the light guide, the spaces between caps and
// the faint colour reflected off the sides. Linear light throughout.
export const lightCode=`
  uniform float tier,clock,glow;
  vec3 rail(float x){
    if(tier>3.5) return vec3(1.,.537,.114);
    if(tier<2.5) return vec3(.145,.816,1.);
    float t=clamp(x*.0066+.47+.042*sin(clock*2.),0.,1.);
    vec3 a=mix(vec3(.013,.379,1.),vec3(.58,.089,1.),smoothstep(0.,.33,t));
    vec3 b=mix(a,vec3(1.,.057,.22),smoothstep(.33,.69,t));
    return mix(b,vec3(.056,1.,.53),smoothstep(.74,1.,t));
  }
`;

function capMaterial(state:LightState) {
  return new T.ShaderMaterial({
    uniforms:{...state,letters:{value:engravings()}},
    vertexShader:`
      attribute vec4 region;
      attribute float kind;
      varying vec2 ink;
      varying vec3 n, accent;
      varying float category, elevation, lateral;
      void main() {
        mat3 axes=mat3(instanceMatrix);
        vec3 scale=vec3(dot(axes[0],axes[0]),dot(axes[1],axes[1]),dot(axes[2],axes[2]));
        n=normalMatrix*(axes*(normal/scale));
        vec4 p=instanceMatrix*vec4(position,1.);
        lateral=p.x;
        ink=region.xy+region.zw*position.xz;
        accent=instanceColor;
        category=kind;
        elevation=position.y;
        gl_Position=projectionMatrix*modelViewMatrix*p;
      }
    `,
    fragmentShader:lightCode+`
      uniform sampler2D letters;
      varying vec2 ink;
      varying vec3 n,accent;
      varying float category,elevation,lateral;
      void main() {
        bool dark=tier>2.5;
        bool gilded=tier>3.5;
        bool space=gilded && category>2.5;
        bool down=max(accent.r,max(accent.g,accent.b))>.002;
        vec3 dye=vec3(.828,.812,.871);
        if(category==1.) dye=vec3(.458,.474,.562);
        if(category==2.) dye=vec3(.267,.66,.68);
        if(dark) dye=vec3(.013,.018,.036);
        if(space) dye=vec3(.973,.602,.211);
        vec3 N=normalize(n);
        float key=max(0.,dot(N,normalize(vec3(-.36,.58,.74))));
        float front=pow(max(N.z,0.),2.);
        float rolled=smoothstep(3.62,4.36,elevation);
        float glint=pow(max(0.,dot(N,normalize(vec3(-.24,.58,.81)))),66.);
        float strip=pow(max(0.,dot(N,normalize(vec3(.71,-.44,.55)))),24.);
        float rim=pow(1.-clamp(abs(N.z),0.,1.),3.);
        vec3 light=rail(lateral);
        if(down) dye=mix(dye,accent, .88);
        vec3 c=dye*(.34+.65*key+.16*front)*(.62+.38*rolled);
        c+=vec3(1.,.97,.94)*(glint*(dark?.053:.22)+strip*.16+rim*.074);
        if(tier>1.5){
          c+=light*(.31*(1.-smoothstep(.68,3.3,elevation))+.028*glow);
          if(gilded) c+=light*.83*(1.-smoothstep(.017,.099,abs(elevation-4.06)));
        }
        if(down) c+=accent*(.41+.39*rim);
        vec3 dyeInk=dark && !space && !down?vec3(1.,.864,.621):vec3(.009,.012,.023);
        float letter=min(1.,texture2D(letters,ink).a*1.15)*smoothstep(3.88,4.18,elevation);
        gl_FragColor=vec4(mix(c,dyeInk,letter),1.);
        #include <colorspace_fragment>
      }
    `,
  });
}

export type LightState = Record<'tier'|'clock'|'glow',{value:number}>;

export function makeKeycaps(board:T.Group,detail:boolean,state:LightState) {
  const profile=roundedProfile([
    [capHeight,.03,.03,.01],[4.27,4.65,2.64,.58],[4.41,7.1,4.32,.8],[4.54,8.48,5.43,.95],
    [4.47,8.99,5.97,1.03],[4.09,9.45,6.46,1.08],[3.92,9.57,6.58,1.08],
    [.65,keyWidth,keyDepth,1.03],[.24,keyWidth-.18,keyDepth-.18,1],[.2,.03,.03,.01],
  ],detail?5:2);
  const atlas:number[]=[],categories:number[]=[];
  for(const k of KEYBOARD_KEYS) {
    atlas.push((k.x+k.w/2-7)/128,(k.y+k.h/2-117.5)/36,k.w/(keyWidth*128),k.h/(keyDepth*36));
    categories.push(k.code==='SPACE'?3:['ENTER','CMD'].includes(k.code)?2:k.code.length>1?1:0);
  }
  profile.setAttribute('kind',new T.InstancedBufferAttribute(new Float32Array(categories),1));
  profile.setAttribute('region',new T.InstancedBufferAttribute(new Float32Array(atlas),4));
  const keys=new T.InstancedMesh(profile,capMaterial(state),caps.length);
  keys.frustumCulled=false;
  keys.instanceMatrix.setUsage(T.DynamicDrawUsage);
  board.add(keys);
  const matrix=new T.Matrix4(),accent=new T.Color();
  const travel=new Float32Array(caps.length);
  return (input:KeyboardInput,active:Set<string>,hit:number,dt:number,reduced:boolean,reset:boolean)=>{
    for(const [i,key] of caps.entries()) {
      const down=active.has(key.code);
      const release=reset||reduced?0:travel[i]-dt*8;
      travel[i]=reduced?0:Math.max(down?Math.max(.37,hit):0,release);
      matrix.makeScale(key.width/keyWidth,1,key.depth/keyDepth);
      matrix.setPosition(key.x,-depression*travel[i],key.z);
      keys.setMatrixAt(i,matrix);
      accent.set(down?keyAccent(i,input):'#000000');
      keys.setColorAt(i,accent);
    }
    keys.instanceMatrix.needsUpdate=true;
    keys.instanceColor!.needsUpdate=true;
    return travel;
  };
}

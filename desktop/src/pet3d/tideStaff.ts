import * as T from 'three';
import { enamel, leather, metal } from './finishes';
import { joint, sides, type Point, type Sculptor } from './sculpt';
import { loft, sweep, type Section } from './surfaces';

const black=leather('#111828'), iron=metal('#334054'), pewter=metal('#9ba4b5');
const teal=enamel('#07bcc8');

// The blue stone has a pale pulse under a dark rim. Model space keeps
// the internal streaks attached to the lens when the figure is turned.
function tideGlass() {
  return new T.ShaderMaterial({
    uniforms:{pulse:{value:0}},
    vertexShader:`
      varying vec3 local,view;
      void main() {
        local=position;
        view=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:`
      uniform float pulse;
      varying vec3 local,view;
      void main() {
        vec3 n=normalize(view);
        float core=pow(max(0.,n.z),1.64);
        float fold=sin(local.x*1.4+.69*local.y+.23*local.z+2.1*sin(local.y*.6-pulse));
        float line=pow(.5+.5*fold,6.);
        float light=.43+.51*pulse;
        vec3 c=mix(vec3(.002,.037,.074),vec3(.001,.71,.92),core*light);
        c+=vec3(.23,.96,1.)*light*(.35*line+.52*pow(core,3.));
        c+=pow(max(0.,dot(n,vec3(-.45,.54,.71))),28.)*vec3(.9,1.,1.);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }
    `,
  });
}

// Lift the wrist with the seat so the tip clears the hourglass on
// the title bar, including when she leans toward the pointer.
export function listeningGrip(hand:T.Vector3,perch:number,beat:number,sway:number) {
  return hand.set(-45+sway,58.5+13*perch+1.7*beat,34);
}

export function makeTideStaff(parent:T.Group,{mesh,egg,cord,detail}:Sculptor) {
  const grip=joint(parent);
  grip.visible=false;
  const glass=tideGlass();
  mesh(grip,black,loft([[12.4,.22,.24],[9.8,2.06,2.16],[6.6,2.36,2.31],[6.3,1.74,1.78],
    [-8,1.87,1.95],[-13,3.72,3.59],[-15.3,4.12,4.13],[-16.6,2.7,2.9]],.9,18));
  for(const y of [-9.46,-7.8,6.49]) {
    const ring=mesh(grip,y===-7.8?teal:iron,new T.TorusGeometry(y===-9.46?2.59:2.13,.55,6,20),0,y,0);
    ring.rotation.x=Math.PI/2;
  }
  const stone=loft([[-14,.96,.81],[-17,3.77,3.41],[-19,4.27,4.12],[-22,3.71,3.91],[-25,4.1,4.36],
    [-28,6.4,5.78],[-31,7.16,6.44],[-33.5,6.18,5.51],[-36,4.49,4.02],[-38,1.1,1.22]],1,detail?48:24);
  mesh(grip,glass,stone);
  const carve=(path:Section[],edge=false)=>
    mesh(grip,edge?iron:black,sweep(path,[0,0,1],detail?15:8,detail?5:3,.04));
  for(const d of sides) {
    // Two open prongs wrap the luminous core without covering its centre.
    carve([[0,-9,-1,1,1],[5*d,-15,-1,2,2],[6*d,-21,0,1,1.23],[9*d,-26,1,1.41,1.24],
      [9*d,-32,1,1.72,1.74],[5*d,-38,1,2.6,2.38],[0,-40,0,1,1]]);
    carve([[0,-37,0,2,2],[6*d,-35,1,3,2.73],[12*d,-30,1,2.42,1.64],[14*d,-20,0,0,0]],true);
    carve([[0,-39,0,1,1],[7*d,-39,1,2.4,2],[11*d,-36,0,1.91,1.43],[17*d,-34,-2,0,0]]);
    carve([[0,-39,1,1,1],[4*d,-37,4,1.44,1.39],[6*d,-33,6,1.51,1.48],[5*d,-30,6.47,0,0]],true);
    const scroll:Point[]=[[0,-11,1],[5*d,-11,2],[9*d,-14,1],[8*d,-18,0],
      [3*d,-15,1],[3*d,-11,1],[7*d,-8,0],[9*d,-6,-.5]];
    cord(grip,iron,scroll,.83);
    cord(grip,pewter,[[11*d,-30,2.87],[9.3*d,-32,3.53],[7*d,-34,3.88]],.26);
    egg(grip,teal,d*7.66,-35.34,3.44,1.19,1.91,1.13,-d*.55);
    if(detail) {
      const fillet:Point[]=[[.1,-40,1],[4.9*d,-38,3.39],[9.45*d,-32,2.67],
        [9*d,-26,2.15],[6*d,-21,1.11],[5*d,-15,1.11]];
      cord(grip,pewter,fillet,.164);
    }
  }
  // The dark casing, silver filament and small fin are readable even
  // when looking through the open back of the cage.
  carve([[-2,-13,2,1,1],[-4,-18,3,1.3,1.4],[-3,-22,3,1.5,1.1],[1,-26,5,0,0]],true);
  carve([[1,-13,2,1,1],[3,-17,3,1.8,1.5],[3,-20,4,1.42,1.18],[1,-23,4,0,0]],true);
  cord(grip,pewter,[[.2,-24,4.45],[2.6,-25.8,4.61],[6.19,-28,3.24],[9.08,-30,1.5]],.27);
  cord(grip,teal,[[-3,-35,-5],[3,-32,-6.6],[8,-30,-4],[9,-25,-1]],.39);
  carve([[0,-35.1,2,2,2],[0,-39.85,1.26,4.53,3.71],[0,-44,.51,3.18,2.92],[0,-51,-.51,0,0]]);
  egg(grip,teal,0,-40,4.18,1.91,3.16,1.13);
  egg(grip,'#adfcf6',-.49,-39.54,5.14,.61,1.41,.38);
  return (hand:T.Vector3,amount:number,pulse:number,raised=false)=>{
    grip.visible=amount>.03;
    if(!grip.visible) return;
    grip.position.copy(hand);
    grip.position.z-=1.1;
    grip.scale.setScalar(amount);
    grip.rotation.set(.01,-.08,(raised?-2.42:-1.01)+.035*pulse+.34*(1-amount),'YXZ');
    glass.uniforms.pulse.value=pulse;
  };
}

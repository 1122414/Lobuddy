import * as T from 'three';

// Encoded once into the vertex buffer of each rigid part. The hands, cap
// stitching and jewellery can all move without a draw call per material.
export const finish = { matte:0, silk:1, grain:2, leather:3, foil:4, porcelain:5, velvet:6, skin:7, brocade:8, satin:9, silver:10, tide:11, ocean:12, taffeta:13 } as const;
export type Finish = keyof typeof finish;
export type Pigment = { color:string; surface:Finish };
export const metal=(color:string):Pigment=>({color,surface:'foil'});
export const leather=(color:string):Pigment=>({color,surface:'leather'});
export const cloth=(color:string):Pigment=>({color,surface:'grain'});
export const enamel=(color:string):Pigment=>({color,surface:'porcelain'});
export const hair=(color:string):Pigment=>({color,surface:'silk'});
export const flesh:Pigment={color:'#ffded4',surface:'skin'};

export function studioPaint() {
  return new T.ShaderMaterial({
    uniforms:{dayKey:{value:new T.Color(1,1,1)},dayRim:{value:new T.Color(1,1,1)}},
    vertexColors:true,
    side:T.DoubleSide,
    vertexShader:`
      attribute float finish;
      attribute vec3 filament;
      varying vec3 n, base, rest, fiber;
      varying vec2 flow;
      flat varying float surface;
      void main() {
        n=normalMatrix*normal;
        rest=position;
        vec4 eye=modelViewMatrix*vec4(position,1.);
        fiber=mat3(modelViewMatrix)*filament;
        base=color;
        surface=finish;
        flow=uv;
        gl_Position=projectionMatrix*eye;
      }
    `,
    fragmentShader:`
      varying vec3 n, base, rest, fiber;
      varying vec2 flow;
      flat varying float surface;
      uniform vec3 dayKey,dayRim;
      const vec3 key=vec3(-.434,.68,.59);
      const vec3 halfKey=vec3(-.245,.381,.891);
      const vec3 halfStrip=vec3(.78,.28,.559);
      const vec3 white=vec3(1.,.954,.945);
      const vec3 lilac=vec3(.83,.83,1.);
      float hash(vec2 p) {
        vec3 p3=fract(p.xyx*vec3(.1031,.1030,.0973));
        p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      float gloss(vec3 normal, vec3 h, float power) {
        return pow(max(dot(normal,h),.0),power);
      }
      float thread(float t) {
        return cos(6.283185*t)*(1.-smoothstep(.14,.56,fwidth(t)));
      }
      // Each crossed pair of threads is filtered before shading. The
      // field fades into a solid dye as the pet gets smaller.
      float twill(vec2 p) {
        float crossline=thread(.935*p.x+.74*p.y);
        float weft=thread(p.x*.83-.65*p.y);
        return .56*crossline+.32*weft+.12*crossline*weft;
      }
      float threadDust(vec2 p) {
        float level=1.-smoothstep(.38,1.24,length(fwidth(p)));
        vec2 i=floor(p), f=smoothstep(vec2(.12),vec2(.88),fract(p));
        return level*(mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                          mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y)-.5);
      }
      // A pair of broad rectangular lights and the dark floor reflected
      // in the metal. The orthographic lens has a constant view vector.
      vec3 softbox(vec3 N) {
        vec3 r=reflect(vec3(0.,0.,-1.),N);
        float sky=smoothstep(-.15,.14,r.y);
        float top=smoothstep(.58,.91,r.y);
        float strip=1.-smoothstep(.03,.17,abs(r.y+.49-.19*r.x));
        float side=1.-smoothstep(.12,.32,abs(r.x+.45-.14*r.y));
        return mix(vec3(.18,.12,.17),vec3(.75,.74,.88),sky)
          +white*(strip+top*.85+side*1.35)+lilac*.62*smoothstep(.68,.88,r.x);
      }
      void main() {
        vec3 N=normalize(n)*(gl_FrontFacing?1.:-1.);
        float face=clamp(N.z,0.,1.);
        float rim=pow(1.-face,3.);
        float diffuse=clamp(.33+.68*dot(N,key),0.,1.);
        float edge=pow(max(0.,dot(N,vec3(.77,.59,-.23))),2.);
        float glint=gloss(N,halfKey,36.);
        vec3 light=mix(vec3(.32,.258,.36),vec3(1.14,1.105,1.18),diffuse)
            +vec3(.24,.18,.17)*max(0.,-N.y)+lilac*edge*.37;
        vec3 c=base*light;
        float fresnel=.095;
        if(surface==1. || surface==10. || surface==11.) {
          // Longitudinal highlight lobes on each curved lock. The strand
          // axis is the constant-u direction on the swept surface.
          vec3 strand=normalize(fiber+vec3(0.,1.e-7,0.));
          float u=flow.x+.006*sin(flow.x*37.699+flow.y*3.)+.004*cos(flow.x*62.832-flow.y*3.5);
          // Offset the narrow glints where a lock starts to curl, and
          // give adjacent fibres slightly different shades of silk.
          float split=thread(u*31.+.071*sin(flow.y*14.))*.6+thread(u*56.+.19*flow.y)*.4;
          float fibers=thread(u*47.)*.38+thread(u*81.)*.29+thread(u*23.)*.33;
          float strands=thread(u*122.+.27*cos(48.*u))*.68+thread(u*166.)*.32;
          float groove=thread(u*9.)*.5+thread(u*13.)*.25+thread(u*6.)*.25;
          float a=dot(strand,halfKey)+(.121+.033*groove+.049*fibers+.035*split)*dot(N,halfKey);
          float b=dot(strand,halfStrip)-.22*dot(N,halfStrip);
          float band=exp(-a*a*41.)*gloss(N,halfKey,3.);
          float cold=exp(-b*b*21.)*gloss(N,halfStrip,5.);
          float tips=smoothstep(.53,1.,flow.y);
          vec3 root=mix(vec3(.46,.33,.55),vec3(1.),smoothstep(.0,.56,flow.y));
          // The rear locks darken towards the ocean-blue ends. Fade along
          // the strand so a tip curling upwards still carries the dark dye.
          bool cool=surface!=1.;
          float ink=surface==11. ?smoothstep(.3,.936,flow.y+.037*groove+.022*fibers):0.;
          if(cool) {
            root=mix(vec3(.48,.5,.63),vec3(1.),smoothstep(0.,.44,flow.y));
            c=mix(c,vec3(.008,.021,.062)*light,ink*(1.68-.68*ink));
          }
          c*=root*(.953+fibers*.091+groove*.059+strands*.15+split*.062);
          vec3 sheen=cool?vec3(.93,.97,1.):white;
          sheen*=1.-.82*ink;
          c+=sheen*(band*(.405+.175*fibers+.11*strands+.062*split)+.084*glint+.065*tips)
            +lilac*(cold*.24+edge*.085)*(1.-.59*ink)
            +(cool?vec3(.068,.088,.132):vec3(.139,.072,.114))*pow(1.-face,1.8)*(1.-.68*ink);
          c+=sheen*(.22+.076*fibers)*pow(1.-face,2.3);
          fresnel=.15-.066*ink;
        } else if(surface==13.) {
          // A long reflection along each bell fold and a short white
          // thread across it. The weave filters out on the desktop.
          vec2 p=vec2(rest.x+.39*rest.z,rest.y-.55*rest.z)*1.87;
          float nap=twill(p)+threadDust(1.12*p);
          float silk=gloss(N,halfKey,19.)+.35*gloss(N,halfStrip,23.);
          c*=1.+.125*nap;
          c+=mix(white,base,.6)*(.23*silk+.16*glint+.052*edge)*(1.+.18*nap);
          fresnel=.092;
        } else if(surface==12.) {
          vec2 p=flow*vec2(516.,138.);
          float stitch=twill(p)+threadDust(p*1.45);
          float crest=gloss(N,halfKey,17.)+.4*gloss(N,halfStrip,23.);
          c*=mix(vec3(.4,.47,.71),vec3(.94,1.36,1.41),smoothstep(.25,.87,flow.y));
          c+=vec3(.53,.9,1.)*(.27*crest+.14*glint+.074*edge);
          c*=1.+.095*stitch;
          fresnel=.114;
        } else if(surface==6. || surface==8. || surface==9.) {
          // The cap is woven across the crown. Slender fins follow the
          // length of the nap instead. Both patterns turn with the mesh.
          bool cap=surface==8.;
          vec2 p=flow*(cap?vec2(350.,72.):vec2(66.,58.));
          float dust=threadDust(1.32*p);
          float yarn=twill(p+vec2(.26,.14)*sin(p.yx*.82));
          float pile=thread(p.x*1.05+.22*sin(.64*p.y+floor(p.x*.27)));
          float relief=(cap?yarn:mix(pile,yarn,.42))+.8*dust;
          if(cap) {
            vec2 bias=vec2(p.x+p.y,p.y-p.x);
            vec2 tile=bias*.07142857;
            float seams=max(thread(tile.x),thread(tile.y));
            float diamond=smoothstep(.83,1.,seams);
            float facing=smoothstep(.79,.94,max(thread(tile.x+.041),thread(tile.y+.041)));
            float braid=thread(.42*p.x-.2*p.y)*thread(.41*p.y+.21*p.x);
            float weave=.82*relief+.43*braid;
            c*=.968+.19*diamond-.102*facing+.31*weave;
            c+=gloss(N,halfKey,9.)*(.107+.088*weave)*white;
            c+=.021*(.45+weave)*vec3(.68,1.,.95);
          } else {
            c*=1.+.39*relief;
            c+=gloss(N,halfKey,13.)*(.072+.047*relief)*vec3(1.,.81,1.);
          }
          c+=lilac*(gloss(N,halfStrip,21.)*.108+.014*relief+.077*edge);
          fresnel=.18;
        } else if(surface==2. || surface==3.) {
          // Local yarn axes stay attached to the cloth when the pet turns.
          vec2 p=rest.xy+vec2(.48,-.58)*rest.z;
          vec2 axis=mat2(.84,.54,-.54,.84)*p;
          float grit=threadDust(p*2.22);
          if(surface==2.) {
            float stitch=twill(axis*.89);
            c*=1.+grit*.22+stitch*.126;
            c+=white*(.041+.009*stitch)*gloss(N,halfKey,12.)+edge*.09*lilac;
          } else {
            c*=1.+grit*.26;
            c+=white*(glint*(.174+.09*grit)+.028*gloss(N,halfKey,9.))
              +lilac*.158*gloss(N,halfStrip,32.);
          }
        } else if(surface==4.) {
          c=base*(softbox(N)+light*.32)+white*(.55*gloss(N,halfKey,92.)+.2*rim);
          fresnel=.27;
        } else if(surface==5.) {
          c+=white*(.55*gloss(N,halfKey,105.)+.38*gloss(N,halfStrip,120.))
             +.044*softbox(N);
          fresnel=.17;
        } else if(surface==7.) {
          c=base*mix(light,vec3(1.,.91,.88),.43)
             +vec3(.094,.042,.03)*pow(1.-face,1.35)+white*.05*glint;
          fresnel=.043;
        } else {
          c+=white*.041*glint;
        }
        c+=lilac*(fresnel*rim+.032*edge);
        c*=mix(dayKey,dayRim,min(1.,edge+.44*rim));
        vec3 shoulder=max(c-.76,vec3(0.));
        c=min(c,vec3(.76))+.24*(1.-exp(-shoulder*4.2));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }
    `,
  });
}

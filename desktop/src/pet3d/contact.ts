import * as T from 'three';

// Orthographic depth is linear. Opposing depth samples cancel the slope on
// a continuous surface, leaving occlusion at sleeve edges and between locks.
// One screen pass reuses the depth buffer from the colour pass.
export function contactLight(renderer:T.WebGLRenderer,camera:T.OrthographicCamera,detail:boolean) {
  const view=new T.Vector2();
  const depth=new T.DepthTexture(1,1,T.UnsignedIntType);
  const target=new T.WebGLRenderTarget(1,1,{
    samples:Math.min(4,renderer.capabilities.maxSamples),depthTexture:depth,
    colorSpace:T.SRGBColorSpace,
  });
  // Only the large dressing-room preview renders a second view. The
  // resident transparent window keeps the single depth/colour pass.
  const key=new T.OrthographicCamera(-134,134,134,-134,5,505);
  key.position.set(-109,300,179);
  key.lookAt(0,105,0);
  key.updateMatrixWorld();
  const toKey=new T.Matrix4();
  const shade=detail ? new T.WebGLRenderTarget(1024,1024,{
    depthTexture:new T.DepthTexture(1024,1024,T.UnsignedIntType),
  }) : undefined;
  const caster=new T.MeshDepthMaterial({colorWrite:false,side:T.DoubleSide});
  const screen=new T.Scene();
  const plane=new T.PlaneGeometry(2,2);
  const shader=new T.ShaderMaterial({
    depthWrite:false,depthTest:false,
    uniforms:{
      image:{value:target.texture},depth:{value:depth},unit:{value:view},
      span:{value:camera.far-camera.near},
      lightDepth:{value:shade?.depthTexture},toKey:{value:toKey},
    },
    defines:{PAIRS:detail?32:12,CAST:detail?1:0},
    vertexShader:`
      varying vec2 vUv;
      void main() {
        vUv=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }
    `,
    fragmentShader:`
      varying vec2 vUv;
      uniform sampler2D image,depth;
      uniform float span;
      uniform vec2 unit;
      #if CAST
        uniform sampler2D lightDepth;
        uniform mat4 toKey;
        float shadow(float z,vec2 dir) {
          vec3 p=(toKey*vec4(vec3(vUv,z)*2.-1.,1.)).xyz*.5+.5;
          float cover=0.;
          // A disk light. Close occluders leave a narrow contact shadow,
          // distant ones are allowed to expand into a softer penumbra.
          for(int i=0;i<32;i++) {
            float radius=.28+6.6*pow((float(i)+.5)/32.,1.51);
            float gap=(p.z-texture2D(lightDepth,p.xy+dir*radius/268.).r)*500.;
            cover+=smoothstep(.33+radius*1.2,1.4+radius*2.85,gap);
            dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
          }
          return cover/32.;
        }
      #endif
      float horizon(float z,vec2 uv,float r) {
        float d=(z-texture2D(depth,uv).x)*span;
        return d*inversesqrt(r*r+d*d+.07)*(1.-smoothstep(15.,52.,d));
      }
      void main() {
        vec4 src=texture2D(image,vUv);
        float z=texture2D(depth,vUv).x;
        vec3 rgb=src.rgb/max(src.a,.001);
        if(src.a>.0 && z<.999) {
          float angle=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005838))))*3.14159;
          vec2 dir=vec2(cos(angle),sin(angle));
          float ao=0.;
          for(int i=0;i<PAIRS;i++) {
            float q=(float(i)+.5)/float(PAIRS);
            float r=.42+q*q*12.;
            vec2 delta=dir*r*unit;
            float a=horizon(z,vUv+delta,r), b=horizon(z,vUv-delta,r);
            ao+=max(0.,a+b-.045);
            dir=mat2(.3624,.932,-.932,.3624)*dir;
          }
          ao/=float(PAIRS);
          rgb*=exp(-vec3(1.35,1.58,1.22)*ao);
          #if CAST
            rgb*=mix(vec3(1.),vec3(.55,.45,.57),shadow(z,dir));
          #endif
        }
        gl_FragColor=vec4(rgb,src.a);
        #include <colorspace_fragment>
        gl_FragColor.rgb*=src.a;
      }
    `,
  });
  const quad=new T.Mesh(plane,shader);
  quad.frustumCulled=false;
  screen.add(quad);
  renderer.autoClear=false;
  return {
    resize(w:number,h:number) {
      target.setSize(w,h);
      view.set(1/(camera.right-camera.left),1/(camera.top-camera.bottom));
    },
    render(scene:T.Scene) {
      if(shade) {
        camera.updateMatrixWorld();
        toKey.copy(key.projectionMatrix).multiply(key.matrixWorldInverse)
          .multiply(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
        renderer.setRenderTarget(shade);
        renderer.clear();
        scene.overrideMaterial=caster;
        renderer.render(scene,key);
        scene.overrideMaterial=null;
      }
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene,camera);
      renderer.setRenderTarget(null);
      renderer.render(screen,camera);
    },
    dispose() {
      target.dispose();
      shade?.dispose();
      caster.dispose();
      plane.dispose();
      shader.dispose();
    },
  };
}

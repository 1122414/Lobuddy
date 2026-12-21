const assert = require('node:assert/strict');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

// Read one synthetic frame from the actual instance buffer, without
// exposing a renderer debug API or sampling the user's keyboard.
async function keyboardFrame(pet) {
  const {KEYBOARD_KEYS}=await import('../src/petKeyboard.ts');
  const {offsets,lit,centres}=await pet.locator('.pet-model').evaluate(async (canvas,count)=>{
    const gl=canvas.getContext('webgl2');
    const original=gl.drawElementsInstanced;
    let timer;
    try {
      return await new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(new Error('No instanced keyboard frame')),2800);
        gl.drawElementsInstanced=function(...args) {
          if(args[4]===count) {
            const program=gl.getParameter(gl.CURRENT_PROGRAM);
            const location=gl.getAttribLocation(program,'instanceMatrix');
            const color=gl.getAttribLocation(program,'instanceColor');
            if (color<0) return original.apply(gl,args);
            const saved=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
            const transforms=new Float32Array(count*16);
            const accents=new Float32Array(count*3);
            try {
              gl.bindBuffer(gl.COPY_READ_BUFFER,gl.getVertexAttrib(location,gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING));
              gl.getBufferSubData(gl.COPY_READ_BUFFER,0,transforms);
              gl.bindBuffer(gl.COPY_READ_BUFFER,gl.getVertexAttrib(color,gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING));
              gl.getBufferSubData(gl.COPY_READ_BUFFER,0,accents);
            } finally {
              gl.bindBuffer(gl.COPY_READ_BUFFER,saved);
            }
            // Camera space includes the physical keyboard's placement relative to the pet.
            const view=gl.getUniform(program,gl.getUniformLocation(program,'modelViewMatrix'));
            const centres=Array.from({length:count},(_,i)=>{
              const [x,y,z]=transforms.subarray(16*i+12,16*i+15);
              return {x:view[0]*x+view[4]*y+view[8]*z+view[12],
                y:view[1]*x+view[5]*y+view[9]*z+view[13]};
            });
            resolve({centres,offsets:Array.from({length:count},(_,i)=>transforms[16*i+13]),
              lit:Array.from({length:count},(_,i)=>accents[3*i]+accents[3*i+1]+accents[3*i+2]>.002)});
          }
          return original.apply(gl,args);
        };
      });
    } finally {
      clearTimeout(timer);
      gl.drawElementsInstanced=original;
    }
  },KEYBOARD_KEYS.length);
  assert.ok(offsets.every(y=>Number.isFinite(y) && y<=0 && y>=-1.53));
  const at=code=>centres[KEYBOARD_KEYS.findIndex(k=>k.code===code)];
  assert.ok(at('A').x>at('L').x && at('SPACE').y>at('5').y,
    'the pet faces us, with A on our right and Space nearest her');
  return {down:KEYBOARD_KEYS.filter((_,i)=>offsets[i]<-.1).map(k=>k.code),
    lit:KEYBOARD_KEYS.filter((_,i)=>lit[i]).map(k=>k.code)};
}

// Observe the staff's glass pass in the isolated renderer. A hidden prop
// must stop drawing when the hand switches to the keyboard or a book.
async function glassPulses(model) {
  return model.evaluate(async canvas=>{
    const gl=canvas.getContext('webgl2'),draw=gl.drawElements;
    const values=[];
    let frame=0,timer;
    try {
      return await new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(new Error('Missing gesture frames')),4000);
        gl.drawElements=function(...args) {
          const program=gl.getParameter(gl.CURRENT_PROGRAM);
          const pulse=gl.getUniformLocation(program,'pulse');
          if(pulse) values.push(gl.getUniform(program,pulse));
          draw.apply(gl,args);
          if(gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)===null && ++frame===7) resolve(values);
        };
      });
    } finally {
      clearTimeout(timer);
      gl.drawElements=draw;
    }
  });
}

// The top of the canvas can sit outside the visible dialog. Measure real
// opaque pixels before the compositor clips them, across multiple strikes.
async function galleryClearance(model) {
  return model.evaluate(async canvas=>{
    const gl=canvas.getContext('webgl2');
    const draw=gl.drawElements;
    const frame=canvas.closest('.appearance-preview').getBoundingClientRect();
    const rect=canvas.getBoundingClientRect(),scale=canvas.height/rect.height;
    const height=Math.ceil(.18*canvas.height);
    const band=new Uint8Array(canvas.width*height*4);
    const frames=[];
    let timer;
    try {
      return await new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(new Error('Missing gallery frames')),5000);
        gl.drawElements=function(...args) {
          draw.apply(gl,args);
          if(gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)!==null) return;
          gl.readPixels(0,canvas.height-height,canvas.width,height,gl.RGBA,gl.UNSIGNED_BYTE,band);
          let i=band.length-1;
          while(i>=0 && band[i]<127) i-=4;
          const rows=height-1-Math.floor(i/(4*canvas.width));
          frames.push(i<0 ? -1 : Math.floor(rect.top+rows/scale-frame.top));
          if(frames.length===12) resolve(Math.min(...frames));
        };
      });
    } finally {
      clearTimeout(timer);
      gl.drawElements=draw;
    }
  });
}

// Inspect the rendered boot leather in the isolated window. Both skins
// use the same canvas and resources, so mounting a canvas alone can't
// catch accidentally displaying the same outfit for both selections.
async function bootLightness(pet) {
  const {data,info:{width,height,channels}}=await require('sharp')(
    await pet.locator('.pet-model').screenshot({omitBackground:true,scale:'device'})
  ).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  let count=0,light=0;
  for(let y=Math.floor(height*.91);y<height;y++) {
    for(let x=Math.round(width*.429);x<width*.571;x++) {
      const i=channels*(y*width+x);
      if(data[i+3]<220) continue;
      if(Math.min(data[i],data[i+1],data[i+2])>120) light++;
      count++;
    }
  }
  assert.ok(count>35,'boots in frame');
  return light/count;
}

// In the neutral front view the orthographic scale follows canvas height.
// Check both brows and irises after lighting and hair occlusion, independent
// of the studio's size or device scale. Geometry alone can't see the fringe.
async function checkFace(canvas) {
  const {data,info:{width,height}}=await require('sharp')(
    await canvas.screenshot({omitBackground:true,scale:'device'})
  ).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  // Read the warm skin above the dark hair and collar. At 24 units from
  // centre the oval draft rose by 4% of the frame, the round cheeks by 2.5%.
  function skinEdge(offset) {
    const x=Math.floor(width/2)+Math.round(offset*height/223);
    for(let y=Math.floor(height*.625);y>height*.56;y--) {
      const i=4*(width*y+x),r=data[i],g=data[i+1],b=data[i+2];
      if(r>=145 && g>86 && r>g*1.13 && r>b*1.08) return y/height;
    }
    assert.fail('jaw hidden at offset '+offset);
  }
  const chin=skinEdge(0);
  for(const side of [-1,1]) {
    const rise=chin-skinEdge(side*24);
    assert.ok(rise>.014 && rise<.034,'rounded cheek and visible chin on side '+side+' (rise '+rise+')');
    let iris=0,centre=0,brow=0;
    for(let y=Math.ceil(height*.392);y<height*.531;y++) {
      for(let offset=Math.ceil(height*.036);offset<height*.134;offset++) {
        const x=Math.floor(width/2)+side*offset;
        const i=4*(width*y+x),r=data[i],g=data[i+1],b=data[i+2];
        if(y<height*.427) {
          if(r>75 && r>g*1.62 && r>b*1.32) brow++;
        } else if(r>70 && r>g*2.15 && r>b*1.34) {
          iris++;
          centre+=y;
        }
      }
    }
    assert.ok(brow>height*height*.00012,'visible brow above each lash');
    assert.ok(iris>height*height*.003,'open cherry iris on both sides');
    const y=centre/iris/height;
    assert.ok(y>.47 && y<.50,'eye line leaves room for cheeks and chin');
  }
}

// Measure the visible irises in the typing pose, with the same camera for
// both hands and the pause. Skip blink frames instead of disabling motion.
async function typingEyes(pet) {
  for(let attempt=0;attempt<6;attempt++) {
    const {data,info:{width,height}}=await require('sharp')(
      await pet.locator('.pet-model').screenshot({omitBackground:true,scale:'device'})
    ).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    let count=0,sumX=0,sumY=0;
    for(let y=Math.round(.495*height);y<.623*height;y++) {
      for(let x=Math.round(.315*width);x<.685*width;x++) {
        const i=4*(y*width+x),r=data[i],g=data[i+1],b=data[i+2];
        if(r>70 && r>g*2.15 && r>b*1.34) {
          count++;
          sumX+=x;
          sumY+=y;
        }
      }
    }
    if(count>height*height*.004) return {x:sumX/count/width,y:sumY/count/height};
    await delay(68);
  }
  assert.fail('missing open eyes in typing pose');
}

module.exports = async function checkModel({app,page,preview,surface,root}) {
  const pet=await surface(app,'pet');
  const errors=[];
  for (const win of [page,pet]) {
    win.on('pageerror',error=>errors.push(error.name));
    win.setDefaultTimeout(9000);
  }
  const button=name=>page.getByRole('button',{name,exact:true});
  const snap=async (win,name)=>{
    if(preview) await win.screenshot({path:join(preview,name+'.png'),omitBackground:true,scale:'device'});
  };
  let stage='load';
  try {
    await pet.waitForFunction(()=>document.querySelector('.pet-label')?.textContent==='安静');
    await pet.locator('.pet-body[data-renderer="model"]').waitFor();
    // Count submitted draw calls on the real WebGL context, no readback or screen capture.
    const rendering = await pet.locator('.pet-model').evaluate(async canvas=>{
      const gl=canvas.getContext('webgl2');
      const counts=[];
      let calls=0,triangles=0,peak=0;
      const methods=['clear','drawElements','drawArrays','drawElementsInstanced'];
      const saved=methods.map(key=>gl[key]);
      try {
        methods.forEach((key,i)=>{gl[key]=function(...args){
          if(key==='clear'){
            if(calls)counts.push(calls);
            peak=Math.max(peak,triangles);
            calls=triangles=0;
          } else {
            calls++;
            if(args[0]===gl.TRIANGLES) triangles+=(key==='drawArrays'?args[2]:args[1])*(args[4]??1)/3;
          }
          return saved[i].apply(gl,args);
        };});
        await new Promise(resolve=>setTimeout(resolve,1150));
      } finally {
        methods.forEach((key,i)=>{gl[key]=saved[i];});
      }
      return {frames:counts.length,calls:Math.max(...counts,0),triangles:peak,glError:gl.getError()};
    });
    console.log('Idle render, 1150 ms',rendering);
    assert.ok(rendering.calls>0 && rendering.calls<48 && rendering.frames>0 && rendering.frames<26);
    assert.equal(rendering.glError,0);
    assert.ok(rendering.triangles>0 && rendering.triangles<120000);
    const boots=await bootLightness(pet);
    await snap(pet,'body3d');
    await pet.mouse.move(105,213);
    await delay(560);
    await snap(pet,'hover3d');
    await pet.mouse.move(1,1);
    stage='native keys';
    await pet.emulateMedia({reducedMotion:'no-preference'});
    const pulse=state=>app.evaluate(({BrowserWindow},state)=>{
      const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('surface=pet'));
      win.webContents.send('pet:typing',state);
    },state);
    const keys={enabled:true,available:true,keyDetailAccess:true,todayCount:7050,kpm:245,isTyping:true,intensity:'fever',
      tier:4,pulseId:21,pressedKeys:['A','L'],lastKey:{code:'L',label:'L',side:'right'}};
    await pulse({...keys,pulseId:20,pressedKeys:['A'],lastKey:{code:'A',label:'A',side:'left'}});
    await pet.locator('.pet-kb-keypop').getByText('A',{exact:true}).waitFor();
    await delay(420);
    const a=await typingEyes(pet);
    await snap(pet,'look-a');
    assert.deepEqual(await keyboardFrame(pet),{down:['A'],lit:['A']});
    assert.equal(await pet.locator('.pet-kb-keypop text').getAttribute('x'),'124');
    await pulse(keys);
    await pet.locator('.pet-kb-keypop').getByText('L',{exact:true}).waitFor();
    await delay(520);
    const l=await typingEyes(pet);
    await snap(pet,'typing3d');
    assert.equal(await pet.locator('.pet-kb-keypop text').getAttribute('x'),'18');
    const glint=await pet.locator('.pet-kb-spark-3').boundingBox();
    const desk=await pet.locator('.pet-keyboard-prop').boundingBox();
    assert.ok(glint.x>desk.x+.84*desk.width,'the extra 3D spark clears the brooch');
    assert.ok(await pet.locator('.pet-kb-keypop').evaluate(g=>
      Array.from(g.querySelectorAll('rect'),r=>r.getAttribute('fill')).every(fill=>
        fill.startsWith('url(#') && document.getElementById(fill.slice(5,-1)) instanceof SVGLinearGradientElement)));
    assert.deepEqual(await keyboardFrame(pet),{down:['A','L'],lit:['A','L']});
    await pulse({...keys,keyDetailAccess:false,pulseId:22});
    await pet.locator('.pet-kb-keypop').waitFor({state:'detached'});
    await pet.locator('.pet-kb-tier-4.pet-kb-fever').waitFor();
    assert.deepEqual(await keyboardFrame(pet),{down:[],lit:[]});
    const space={...keys,pulseId:23,pressedKeys:['SPACE'],lastKey:{code:'SPACE',label:'Space',side:'center'}};
    await pulse(space);
    const spaceBadge=pet.locator('.pet-kb-keypop').getByText('Space',{exact:true});
    await spaceBadge.waitFor();
    assert.deepEqual(await keyboardFrame(pet),{down:['SPACE'],lit:['SPACE']});
    await pulse({...space,pressedKeys:[]});
    await spaceBadge.waitFor();
    assert.deepEqual((await keyboardFrame(pet)).lit,['SPACE']);
    await snap(pet,'space3d');
    await pulse({...space,pressedKeys:[],lastKey:undefined});
    await spaceBadge.waitFor({state:'detached'});
    assert.deepEqual((await keyboardFrame(pet)).lit,[]);
    await delay(160);
    assert.deepEqual(await keyboardFrame(pet),{down:[],lit:[]});
    await delay(1240);
    const paused=await typingEyes(pet);
    await snap(pet,'look-up');
    console.log('Typing eye centres', {a,l,paused});
    assert.ok(a.x-l.x>.032,'eyes look right for A and left for L from our viewpoint');
    assert.ok(Math.min(a.y,l.y)-paused.y>.021,'eyes lower for the keys and lift during a pause');
    await pet.emulateMedia({reducedMotion:'reduce'});
    await pulse({...space,pulseId:24});
    await spaceBadge.waitFor();
    assert.deepEqual(await keyboardFrame(pet),{down:[],lit:['SPACE']});
    await pet.emulateMedia({reducedMotion:'no-preference'});
    await pulse({...keys,enabled:false});
    await pet.locator('.pet-keyboard-prop').waitFor({state:'detached'});
    stage='edge grip';
    await require('./edge-checks.cjs')({app,pet,pulse,space,snap});
    stage='rotate';
    await button('桌宠与专注').click();
    const studio=page.locator('.pet-studio');
    const rotation=page.getByRole('slider',{name:'旋转桌宠'});
    await rotation.waitFor();
    await studio.scrollIntoViewIfNeeded();
    await studio.locator('.pet-body[data-renderer="model"]').waitFor();
    await delay(330);
    await snap(page,'model-studio');
    stage='direct 3D costume changes';
    for(const costume of ['skadi','skadi-v2']) {
      const previous=await studio.locator('canvas.pet-model').elementHandle();
      await page.getByLabel('宠物外观',{exact:true}).selectOption(costume);
      await page.waitForFunction(old=>!old.isConnected,previous);
      await previous.dispose();
      const current=studio.locator('[data-renderer=model] canvas.pet-model');
      await current.waitFor();
      assert.ok(await current.evaluate(canvas=>canvas.getContext('webgl2')?.isContextLost()===false));
    }
    const change=async (slider,v)=>{
      await slider.evaluate((el,v)=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));
        el.dispatchEvent(new Event('input',{bubbles:true}));
      },v);
      await delay(280);
      assert.equal(await slider.inputValue(),String(v));
    };
    const capture=async name=>{
      const canvas=studio.locator('.pet-model');
      if (preview) await canvas.screenshot({path:join(preview,name+'.png'),scale:'device'});
    };
    stage='inspection';
    const inlineWidth=(await studio.locator('.pet-model').boundingBox()).width;
    await button('放大预览').click();
    const gallery=page.getByRole('dialog',{name:'立体预览'});
    const model=gallery.locator('[data-renderer=model] .pet-model');
    await model.waitFor();
    await page.waitForFunction(w=>document.querySelector('.studio-gallery .pet-model')?.clientWidth>w*1.3,inlineWidth);
    await delay(330);
    await snap(page,'gallery');
    stage='speaking, staff and handoff';
    await page.emulateMedia({reducedMotion:'no-preference'});
    await button('说话').click();
    await delay(480);
    const pulses=await glassPulses(model);
    assert.ok(pulses.length>=6 && Math.max(...pulses)-Math.min(...pulses)>.03);
    await snap(page,'gallery-staff');
    await page.emulateMedia({reducedMotion:'reduce'});
    await delay(260);
    assert.equal(new Set(await glassPulses(model)).size,1,'the glow stays steady with reduced motion');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await button('敲键盘').click();
    await gallery.locator('.pet-keyboard-prop').waitFor();
    assert.deepEqual(await glassPulses(model),[]);
    await button('敲键盘').click();
    await button('预览小动作').click();
    await gallery.locator('[data-pastime=fold]').waitFor();
    assert.deepEqual(await glassPulses(model),[]);
    await button('安静').click();
    await change(rotation,-39);
    stage='inspection';
    await button('敲键盘').click();
    await button('键盘特写').click();
    const grades=gallery.getByRole('slider',{name:'键盘等级预览'});
    await gallery.locator('[data-closeup=true]').waitFor();
    for(let i=0;i<5;i++) {
      await change(grades,i);
      await gallery.locator('.pet-kb-tier-'+i).waitFor({state:'attached'});
      await delay(455);
      assert.equal(await model.evaluate(c=>c.getContext('webgl2').getError()),0);
      if(preview) {
        const {x,y,width,height}=await model.boundingBox();
        const h=Math.min(height,width*.39);
        await page.screenshot({path:join(preview,'key-detail-'+i+'.png'),scale:'device',
          clip:{x,y:y+(height-h)*.5,width,height:h}});
      }
    }
    await snap(page,'gallery-keys');
    assert.equal(await pet.locator('.pet-keyboard-prop').count(),0);
    const view=gallery.locator('.appearance-preview');
    const frame=await view.boundingBox();
    await page.mouse.move(frame.x+frame.width/2,frame.y+frame.height/2);
    await page.mouse.down();
    await page.mouse.move(frame.x+frame.width/2+45,frame.y+frame.height/2,{steps:5});
    await page.mouse.up();
    // Read the centre before the browser presents the resized canvas.
    // Waiting for the next animation frame would miss a one-frame flash.
    const resize=await model.evaluateHandle(canvas=>({
      painted:new Promise(resolve=>{
        const gl=canvas.getContext('webgl2');
        const observer=new MutationObserver(()=>{
          observer.disconnect();
          clearTimeout(timer);
          const pixel=new Uint8Array(4);
          gl.readPixels(canvas.width>>1,canvas.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
          resolve(pixel[3]);
        });
        const timer=setTimeout(()=>{observer.disconnect();resolve(-1);},3000);
        observer.observe(canvas,{attributes:true,attributeFilter:['width','height']});
      }),
    }));
    await button('查看全身').click();
    const opacity=await resize.evaluate(handle=>handle.painted);
    await resize.dispose();
    console.log('Full-body first frame, centre alpha',opacity);
    assert.equal(opacity,255,'no blank frame when leaving the keyboard close-up');
    await gallery.locator('.pet-kb-tier-4').waitFor();
    await button('敲键盘').click();
    assert.equal(await rotation.inputValue(),'-39');
    await change(rotation,0);
    await button('敲键盘').click();
    await delay(455);
    await snap(page,'gallery-typing');
    const margin=await galleryClearance(model);
    console.log('Fin clearance in typing preview, CSS pixels',margin);
    assert.ok(margin>=6,'the fin must stay within the visible gallery throughout the typing motion');
    if(preview) {
      const b=frame;
      let last=0;
      for(const angle of [-48,48,90,140,180]) {
        await page.mouse.move(b.x+b.width/2,b.y+b.height*.32);
        await page.mouse.down();
        await page.mouse.move(b.x+b.width/2+(angle-last)/1.1,b.y+b.height*.32,{steps:5});
        await page.mouse.up();
        await page.mouse.move(8,8);
        await delay(425);
        await page.screenshot({path:join(preview,'typing-turn'+angle+'.png'),scale:'css'});
        last=angle;
      }
      await view.dblclick();
    }
    await page.keyboard.press('Escape');
    await gallery.waitFor({state:'detached'});
    await studio.locator('[data-renderer=model]').waitFor();
    assert.equal(await page.getByRole('slider',{name:'键盘等级预览'}).inputValue(),'4');
    await button('敲键盘').click();
    stage='face';
    await page.emulateMedia({reducedMotion:'reduce'});
    await change(rotation,0);
    await checkFace(studio.locator('.pet-model'));
    if (preview) {
      // Isolate a larger version of the same model for shape and contact inspection.
      await studio.locator('.pet-body').evaluate(el=>{
        Object.assign(el.style,{width:'383px',height:'415px',position:'fixed',top:'124px',left:'265px',zIndex:'25'});
        const sheet=document.createElement('div');
        Object.assign(sheet.style,{position:'absolute',inset:'-22%',background:'#262941',zIndex:'-1',pointerEvents:'none'});
        el.prepend(sheet);
      });
      await studio.locator('.pet-model').scrollIntoViewIfNeeded();
      await delay(300);
    }
    await capture('front');
    if(preview) {
      await button('说话').evaluate(el=>el.click());
      await delay(380);
      await capture('staff');
      await button('安静').evaluate(el=>el.click());
      await delay(350);
    }
    for(const angle of [-44,-90,90,138,178,180]) {
      await change(rotation,angle);
      await capture('turn'+angle);
    }
    await change(rotation,0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    stage='keyboard';
    await button('敲键盘').click();
    const tier=page.getByRole('slider',{name:'键盘等级预览'});
    for(let i=0;i<5;i++) {
      await change(tier,i);
      await studio.locator('.pet-kb-tier-'+i+' .pet-kb-keypop').waitFor();
      await capture('level'+i);
    }
    stage='original';
    await button('原画 2D').click();
    await pet.locator('.pet-sprite').waitFor();
    await pulse(space);
    await spaceBadge.waitFor();
    const lit2d=pet.locator('.pet-keyboard-prop rect[stroke-width="0.85"] + text');
    assert.deepEqual(await lit2d.allTextContents(),['Space']);
    await pet.locator('.pet-keyboard-prop').evaluate(el=>Promise.all(
      el.getAnimations().filter(anim=>anim.animationName==='pet-kb-pop').map(anim=>anim.finished)));
    const printed=await pet.locator('.pet-kb-caps text').evaluateAll(labels=>Object.fromEntries(
      labels.map(label=>{
        const {x,y}=label.getBoundingClientRect();
        const {a,d}=label.getScreenCTM();
        return [label.textContent,{x,y,facingPet:a<0 && d<0}];
      })));
    assert.ok(printed.A.x>printed.L.x && printed.Space.y<printed['5'].y && printed.A.facingPet);
    await snap(pet,'space2d');
    await pulse({...space,keyDetailAccess:false});
    await spaceBadge.waitFor({state:'detached'});
    assert.deepEqual(await lit2d.allTextContents(),[]);
    await pulse({...keys,enabled:false});
    await studio.locator('.pet-kb-mug').waitFor();
    await studio.locator('.pet-kb-sparks').waitFor();
    await studio.locator('.pet-kb-halo').waitFor();
    await button('立体 3D').click();
    await pet.locator('.pet-body[data-renderer="model"]').waitFor();
    stage='custom pet and classic';
    await button('敲键盘').click();
    const icon=join(root,'custom-pet.png');
    await require('sharp')({create:{width:80,height:80,channels:4,background:'#cb343d'}}).png().toFile(icon);
    await app.evaluate(({ dialog },path)=>{ dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]}); },icon);
    await button('选择自定义图片').click();
    await pet.waitForFunction(()=>document.querySelector('.pet-custom')?.naturalWidth===80);
    assert.equal(await pet.locator('canvas.pet-model').count(),0);
    await page.getByLabel('宠物外观',{exact:true}).selectOption('skadi');
    await button('保存外观').click();
    await pet.locator('.pet-body[data-renderer="model"]').waitFor();
    const original=await bootLightness(pet);
    console.log('Light pixels on the new and classic boots',boots,original);
    assert.ok(boots>.28 && original<.22,'white boots only on the new 3D figure');
    await snap(pet,'classic3d');
    stage='WebGL loss';
    await pet.locator('.pet-model').evaluate(el=>el.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
    await pet.locator('[data-renderer="fallback"] .pet-sprite').waitFor();
    assert.ok(await pet.locator('.pet-sprite').evaluate(el=>getComputedStyle(el).backgroundImage.includes('skadi.webp')));
    await pulse(keys);
    await pet.locator('.pet-kb-mug').waitFor();
    assert.deepEqual(errors,[]);
  } catch(error) {
    console.error('Model check',stage,error.name,error.stack?.match(/model-checks\.cjs:\d+/u)?.[0],errors,
      await pet.locator('.pet-body').getAttribute('data-renderer'));
    throw error;
  }
};

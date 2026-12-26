const assert=require('node:assert/strict');

// Observe completed composite passes, without a debug API in the application.
async function renderStats(pet,ms=1150,watchEdge=false,seats=1){
  const result=await pet.locator('.pet-model').evaluate(async(canvas,[duration,watchEdge,seats])=>{
    const gl=canvas.getContext('webgl2');
    const methods=['drawElements','drawArrays','drawElementsInstanced'];
    const saved=methods.map(m=>gl[m]);
    let calls=0,triangles=0,maxCalls=0,maxTriangles=0,frames=0;
    const pulses=[],colors=[];
    let ink;
    const band=new Uint8Array(canvas.width*4);
    const begin=performance.now();
    try {
      methods.forEach((method,i)=>{gl[method]=function(...args){
        const program=gl.getParameter(gl.CURRENT_PROGRAM);
        const pulse=gl.getUniformLocation(program,'pulse');
        const tint=gl.getUniformLocation(program,'dayKey');
        if (pulse) pulses.push(gl.getUniform(program,pulse));
        if (tint && !colors.length) colors.push(...gl.getUniform(program,tint));
        saved[i].apply(gl,args);
        calls++;
        if (args[0]===gl.TRIANGLES) triangles+=(method==='drawArrays'?args[2]:args[1])*(args[4]??1)/3;
        if (gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)===null) {
          // Check the rendered silhouette, not the CSS wrapper. Translucent
          // glow can touch the edge; the solid model must stay within it.
          if (!ink) {
            const w=canvas.width,h=canvas.height,rgba=new Uint8Array(w*h*4);
            gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
            const box=canvas.getBoundingClientRect();
            ink={left:w,right:w,top:h,bottom:h,pixels:0,perSeat:Array(seats).fill(0)};
            for (let y=0;y<h;y++) for (let x=0;x<w;x++) if (rgba[4*(y*w+x)+3]>=200) {
              ink.pixels++;
              ink.perSeat[Math.floor(x*seats/w)]++;
              ink.left=Math.min(ink.left,x);
              ink.right=Math.min(ink.right,w-1-x);
              ink.top=Math.min(ink.top,h-1-y);
              ink.bottom=Math.min(ink.bottom,y);
            }
            ink.clipped=box.top+box.height*ink.top/h<0 || box.bottom-box.height*ink.bottom/h>innerHeight;
          }
          if (watchEdge) {
            gl.readPixels(0,canvas.height-1,canvas.width,1,gl.RGBA,gl.UNSIGNED_BYTE,band);
            if (band.some((n,i)=>i%4===3 && n>=200)) ink.top=0;
            gl.readPixels(0,0,canvas.width,1,gl.RGBA,gl.UNSIGNED_BYTE,band);
            if (band.some((n,i)=>i%4===3 && n>=200)) ink.bottom=0;
          }
          frames++;
          maxCalls=Math.max(calls,maxCalls);
          maxTriangles=Math.max(triangles,maxTriangles);
          calls=triangles=0;
        }
      };});
      await new Promise(resolve=>setTimeout(resolve,duration));
    } finally { methods.forEach((name,i)=>{gl[name]=saved[i];}); }
    return {frames,fps:Math.round(frames*1000/(performance.now()-begin)),maxCalls,maxTriangles,
      errors:gl.getError(),ink,pulses:[...new Set(pulses)].length,colors};
  },[ms,watchEdge,seats]);
  assert.equal(result.errors,0);
  const {left,right,top,bottom,pixels,clipped}=result.ink ?? {};
  assert.ok(pixels>500 && Math.min(left,right,top,bottom)>0 && !clipped,JSON.stringify(result.ink));
  assert.ok(result.ink.perSeat.every(pixels=>pixels>500),JSON.stringify(result.ink));
  const budget=seats>1?26:34;
  assert.ok(result.frames>0 && result.fps<=budget && result.maxCalls<=50*seats && result.maxTriangles<140000*seats,JSON.stringify(result));
  return result;
}

module.exports={renderStats};

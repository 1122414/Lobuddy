// Standalone macOS arm64 bundle. Dependencies resolve entirely inside Resources/app.
const { cpSync,mkdirSync,writeFileSync,readdirSync,readFileSync,existsSync,renameSync,rmSync,symlinkSync }=require('node:fs');
const { dirname,join,resolve }=require('node:path');
const { execFileSync,spawnSync }=require('node:child_process');
const { createHash }=require('node:crypto');
const desktop=resolve(__dirname,'..'),root=resolve(desktop,'..');
if(process.platform!=='darwin'||process.arch!=='arm64')throw Error('This package targets macOS arm64');

// Seal only the pinned distribution's linker placeholders. Never replace an
// identity signature or drop entitlements if Electron's distribution changes.
function sealLocalBuild(bundle) {
  const frameworks = join(bundle,'Contents/Frameworks');
  const nested = readdirSync(frameworks,{withFileTypes:true})
    .filter(entry=>entry.isDirectory() && /\.(framework|app)$/.test(entry.name))
    .map(entry=>join(frameworks,entry.name));
  const codesign = '/usr/bin/codesign';
  for (const target of [...nested,bundle]) {
    const {status,stdout,stderr} = spawnSync(codesign,['--display','--entitlements','-','--verbose=2',target],{encoding:'utf8'});
    if (status!==0 || stdout.length || !/^Signature=adhoc$/m.test(stderr) || !stderr.includes('(adhoc,linker-signed)')) {
      throw Error('Unexpected signing identity or entitlements in Electron distribution');
    }
    execFileSync(codesign,['--force','--sign','-','--timestamp=none',target]);
  }
  execFileSync(codesign,['--verify','--deep','--strict',bundle]);
}

const native=JSON.parse(readFileSync(join(root,'qualification/ts-runtime/native-manifest.json'),'utf8'));
const assets=join(root,'.local-upgrade/ts-assets');
if(!existsSync(join(assets,'dsh-runtime')))execFileSync(process.execPath,[join(root,'qualification/ts-runtime/dist/download-assets.js'),assets,'--runtime-only'],{stdio:'inherit',cwd:root});
const runtime=readFileSync(join(assets,'dsh-runtime'));
if(runtime.length!==native.dsh.runtimeSize||createHash('sha256').update(runtime).digest('hex')!==native.dsh.runtimeSha256)throw Error('DSH runtime differs from the pinned distribution');
const version=(process.env.LOBUDDY_RELEASE_VERSION||'').trim()||JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version;
const releaseDir=join(desktop,'release');
const staging=join(releaseDir,`.Lobuddy-staging-${Date.now()}.app`);
const destination=join(releaseDir,'Lobuddy.app');
mkdirSync(releaseDir,{recursive:true});
cpSync(join(dirname(require.resolve('electron/package.json')),'dist/Electron.app'),staging,{recursive:true,verbatimSymlinks:true});
const app=join(staging,'Contents/Resources/app');mkdirSync(app);
for(const folder of ['dist','dist-electron'])cpSync(join(desktop,folder),join(app,folder),{recursive:true});
writeFileSync(join(app,'package.json'),JSON.stringify({name:'lobuddy-desktop',version,main:'dist-electron/desktop/electron/main.js'},null,2));
execFileSync(process.execPath,[join(root,'scripts/ts/copy-runtime-dependencies.mjs'),join(root,'package.json'),'@lobuddy/service,@lobuddy/speech,@lobuddy/contracts,@lobuddy/domain,@deepseek-ai/dsh-llm,zod,sharp,koffi,ws',join(app,'node_modules'),'--exclude=@deepseek-ai/dsh,onnxruntime-web','--prune-darwin-arm64'],{stdio:'inherit',cwd:root});
mkdirSync(join(app,'packages'));
// Keep each entry alongside its resolved dependencies, including nested peer versions.
for(const name of ['contracts','domain','service','speech'])symlinkSync(`../node_modules/@lobuddy/${name}`,join(app,'packages',name),'dir');
mkdirSync(join(app,'bridge/dsh'),{recursive:true});
cpSync(join(root,'bridge/dsh/dist'),join(app,'bridge/dsh/dist'),{recursive:true});
cpSync(join(root,'bridge/dsh/package.json'),join(app,'bridge/dsh/package.json'));
mkdirSync(join(app,'assets'));cpSync(join(assets,'dsh-runtime'),join(app,'assets/dsh-runtime'));
cpSync(join(assets,'licenses'),join(app,'assets/licenses'),{recursive:true});
writeFileSync(join(app,'assets/runtime-provenance.json'),JSON.stringify(native.dsh,null,2));
cpSync(join(root,'qualification/ts-runtime/dependency-inventory.json'),join(app,'assets/dependency-inventory.json'));
cpSync(join(root,'qualification/ts-runtime/model-manifest.json'),join(app,'assets/model-manifest.json'));
const plist=join(staging,'Contents/Info.plist');
let iconFile='electron.icns';
(async()=>{
  try{
    const { renderPetAppIcons }=require(join(desktop,'dist-electron/desktop/electron/pet-icon'));
    const sharp=require(require.resolve('sharp',{paths:[join(root,'packages/service'),root]}));
    const { dockPng }=await renderPetAppIcons({ bundle:join(desktop,'dist'), data:join(desktop,'dist') });
    const chunks=[];
    for(const [type,size] of [['ic11',32],['ic12',64],['ic07',128],['ic08',256],['ic13',256],['ic09',512],['ic14',512],['ic10',1024]]){
      const png=await sharp(dockPng).resize(size,size).png().toBuffer();
      const head=Buffer.alloc(8);head.write(type,0,4,'ascii');head.writeUInt32BE(png.length+8,4);
      chunks.push(head,png);
    }
    const body=Buffer.concat(chunks);
    const header=Buffer.alloc(8);header.write('icns',0,4,'ascii');header.writeUInt32BE(body.length+8,4);
    writeFileSync(join(staging,'Contents/Resources/Lobuddy.icns'),Buffer.concat([header,body]));
    iconFile='Lobuddy.icns';
    for(const unused of ['default_app.asar','electron.icns'])rmSync(join(staging,'Contents/Resources',unused),{force:true});
  }catch(error){console.warn('Skipping default .icns generation:',error instanceof Error?error.message:error);}
  for(const [key,value] of Object.entries({NSLocalNetworkUsageDescription:'你选择局域网串门后，连接同一网络的朋友，交换加密的桌宠动作、昵称和轻互动。',NSMicrophoneUsageDescription:'开启语音陪伴时在本机识别你的声音，结束后释放麦克风。',CFBundleName:'Lobuddy',CFBundleDisplayName:'Lobuddy',CFBundleIdentifier:'app.lobuddy.desktop',CFBundleExecutable:'Lobuddy',CFBundleIconFile:iconFile,CFBundleShortVersionString:version,CFBundleVersion:version,LSMinimumSystemVersion:'14.0'}))execFileSync('/usr/bin/plutil',['-replace',key,'-string',value,plist]);
  renameSync(join(staging,'Contents/MacOS/Electron'),join(staging,'Contents/MacOS/Lobuddy'));
  // Verification must succeed before this build replaces Lobuddy.app.
  execFileSync(process.execPath,[join(root,'scripts/ts/verify-package.mjs'),staging,'--write-manifest'],{stdio:'inherit',cwd:root});
  sealLocalBuild(staging);
  if(existsSync(destination))rmSync(destination,{recursive:true,force:true});
  renameSync(staging,destination);
  writeFileSync(join(releaseDir,'latest.txt'),destination+'\n');console.log(destination);
})().catch(error=>{rmSync(staging,{recursive:true,force:true});console.error(error);process.exit(1);});

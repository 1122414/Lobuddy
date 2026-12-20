import { createRequire } from 'node:module';

export type FrontApplication = {name:string;pid:number;bundleId?:string;handlesWebUrls?:boolean};

// Observation and guide revalidation can run several times per second. Read
// AppKit metadata in-process, without opening the pasteboard or launching tools.
export function macApplicationReader() {
  try {
    const koffi: typeof import('koffi', { with: { 'resolution-mode': 'import' } }) = createRequire(require.resolve('@lobuddy/service'))('koffi');
    koffi.load('/System/Library/Frameworks/AppKit.framework/AppKit');
    const objc = koffi.load('/usr/lib/libobjc.A.dylib');
    const cls = objc.func('objc_getClass', 'void *', ['str']);
    const sel = objc.func('sel_registerName', 'void *', ['str']);
    const object = objc.func('objc_msgSend', 'void *', ['void *', 'void *']);
    const objectArg = objc.func('objc_msgSend', 'void *', ['void *', 'void *', 'void *']);
    const contains = objc.func('objc_msgSend', 'bool', ['void *', 'void *', 'void *']);
    const fromString = objc.func('objc_msgSend', 'void *', ['void *', 'void *', 'str']);
    const pid = objc.func('objc_msgSend', 'int', ['void *', 'void *']);
    const string = objc.func('objc_msgSend', 'str', ['void *', 'void *']);
    const workspace = object(cls('NSWorkspace'), sel('sharedWorkspace'));
    const processId = sel('processIdentifier'), front = sel('frontmostApplication');
    const bundle = sel('bundleIdentifier'), name = sel('localizedName'), utf8 = sel('UTF8String');
    const urlClass = cls('NSURL'), stringClass = cls('NSString'), fromUtf8 = sel('stringWithUTF8String:');
    const urlFromString = sel('URLWithString:'), handlers = sel('URLsForApplicationsToOpenURL:');
    const containsObject = sel('containsObject:'), bundleURL = sel('bundleURL');
    let lastBundle = '', handlesWebUrls = false;
    function describe(app:unknown,expectedPid?:number) {
      if (!app) return null;
      const currentPid=Number(pid(app,processId));
      if (currentPid<=0 || (expectedPid!==undefined && currentPid!==expectedPid)) return null;
      const bundleId = string(object(app, bundle), utf8);
      const frontApp = string(object(app, name), utf8);
      if (!bundleId || !frontApp) return null;
      if (bundleId !== lastBundle) {
        // Query Launch Services locally so an unsupported browser cannot take the native-app path.
        const url = objectArg(urlClass, urlFromString, fromString(stringClass, fromUtf8, 'https://example.invalid/'));
        const applications = objectArg(workspace, handlers, url);
        const appURL = object(app, bundleURL);
        handlesWebUrls = !applications || !appURL || contains(applications, containsObject, appURL);
        lastBundle = bundleId;
      }
      return { pid:currentPid, bundleId, name:frontApp, handlesWebUrls };
    }
    const self=object(cls('NSRunningApplication'),sel('currentApplication'));
    if (!workspace || !describe(self,process.pid)) return null;
    return (expectedPid?:number) => describe(object(workspace,front),expectedPid);
  } catch {
    return null;
  }
}

let read:ReturnType<typeof macApplicationReader> | undefined;
export async function readFrontApplication(expectedPid?:number):Promise<FrontApplication> {
  if (read===undefined) read=macApplicationReader();
  return read?.(expectedPid) ?? {name:'',pid:0};
}

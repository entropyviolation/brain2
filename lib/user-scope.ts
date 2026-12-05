/**
 * lib/user-scope.ts — Each Brain2 user gets a vault of their own
 *
 * Brain2 has more than one user (2026-11-30: two). Every item, list, goal,
 * doc, setting, and BIM chat must persist per user. Rather than teach ~160
 * files about users, one blocking head script scopes the storage boundary
 * before any store reads it:
 *
 * - **localStorage / sessionStorage.** User 1 (the owner) keeps every
 *   physical key exactly as it was. So does the device owner who is not
 *   user 1: the first account on a Mac that already had a vault, when that
 *   person said the data is theirs. The browser leaves `brain2-user` unset
 *   for them (`legacyScope` in `lib/auth.ts`), so the shim stays on the
 *   original keys. Any other user's keys are stored as `b2user:<id>:<key>`.
 *   Code still asks for `brain2-task-storage`; the shim maps it. `key()` /
 *   `length` / `clear()` only see the active user's keys, so a backup, a
 *   wipe, or a key loop never crosses users. `storage` events carry the
 *   logical key and other users' events are dropped.
 * - **IndexedDB.** Another user's databases are named `<name>::b2user:<id>`.
 *   `databases()` lists only the active user's.
 * - **Hub calls.** `fetch` to an `/api/` path on this origin or the signed-in
 *   hub carries `X-Brain2-Session` and, for a non-owner, `X-Brain2-User`.
 *   A beacon to the hub becomes a `keepalive` fetch so it carries them too.
 *   Any other local or LAN `/api/` host (the always-on phone hub, :8787)
 *   gets only `X-Brain2-User` from a non-owner, so it refuses the call;
 *   the session never leaves for a host it was not issued by.
 *   The hub keeps that user's files under `data/users/<id>/`
 *   (`scripts/user-scope.mjs`). Direct Ollama (`:11434`) is not tagged.
 *
 * The selector `brain2-user` and the roster `brain2-users` are never scoped.
 * Live/Demo (`brain2-data-profile`) is scoped, so each user has their own
 * Demo switch. Switching user reloads, so Zustand and IndexedDB reopen
 * against the new scope. Open tabs keep the scope they booted with.
 *
 * Which user a device is comes from signing in (`lib/auth.ts`,
 * `components/Auth/`). The hub trusts the session, not `X-Brain2-User`;
 * that header only tells the hub which vault the browser is scoped to, so a
 * signed-out device scoped to user 2 is refused, never served user 1.
 */

export const USER_KEY = "brain2-user"
/** Retired roster key (2026-11-30 picker). Kept unscoped so it never lands in a vault. */
export const USERS_KEY = "brain2-users"
/** Session token from the hub (`scripts/accounts.mjs`). Never scoped. */
export const SESSION_KEY = "brain2-session"
/** `{ id, email, username }` of the signed-in account. Never scoped. */
export const ACCOUNT_KEY = "brain2-account"
/** Hub address the app signed in against. Never scoped. */
export const HUB_URL_KEY = "brain2-hub-url"
export const SESSION_HEADER = "X-Brain2-Session"
export const OWNER_USER_ID = "1"
export const USER_KEY_TAG = "b2user:"
export const USER_HEADER = "X-Brain2-User"
export const USER_QUERY = "brain2User"

const USER_ID_RE = /^[a-z0-9-]{1,32}$/

export type Brain2Account = { id: string; email: string; username: string; ledgerSync?: boolean; termsVersion?: string; termsAcceptedAt?: string }

/**
 * Must run before every other script that touches storage. Kept as a plain
 * ES5 string so the static export ships it verbatim (no build helpers).
 */
export const USER_SCOPE_BOOT_SCRIPT = `(function(){try{
var W=window;if(W.__brain2UserScope)return;
var OWNER="${OWNER_USER_ID}",TAG="${USER_KEY_TAG}",HDR="${USER_HEADER}",SHDR="${SESSION_HEADER}";
var UNSCOPED={};UNSCOPED["${USER_KEY}"]=1;UNSCOPED["${USERS_KEY}"]=1;UNSCOPED["${SESSION_KEY}"]=1;UNSCOPED["${ACCOUNT_KEY}"]=1;UNSCOPED["${HUB_URL_KEY}"]=1;
var SP=W.Storage&&W.Storage.prototype;if(!SP)return;
var rawGet=SP.getItem,rawSet=SP.setItem,rawRemove=SP.removeItem,rawKey=SP.key;
var lenDesc=Object.getOwnPropertyDescriptor(SP,"length");
function rawLen(s){return lenDesc&&lenDesc.get?lenDesc.get.call(s):0}
var id=OWNER;try{var v=rawGet.call(W.localStorage,"${USER_KEY}");if(v&&${USER_ID_RE.toString()}.test(v))id=v}catch(e){}
var pre=id===OWNER?"":TAG+id+":";
var idbTag="::"+TAG+id;
W.__brain2UserScope={id:id,owner:id===OWNER,prefix:pre};
if(W.document&&W.document.documentElement)W.document.documentElement.setAttribute("data-brain2-user",id);
function phys(n){n=String(n);return(!pre||UNSCOPED[n]===1)?n:pre+n}
function logical(k){if(UNSCOPED[k]===1)return k;if(pre)return k.indexOf(pre)===0?k.slice(pre.length):null;return k.indexOf(TAG)===0?null:k}
var gen=0,cache=typeof WeakMap==="function"?new WeakMap():null;
function visible(s){var n=rawLen(s),c=cache&&cache.get(s);if(c&&c.n===n&&c.gen===gen)return c.keys;var keys=[];for(var i=0;i<n;i++){var k=rawKey.call(s,i);if(k==null)continue;var l=logical(k);if(l!=null)keys.push(l)}if(cache)cache.set(s,{n:n,gen:gen,keys:keys});return keys}
SP.getItem=function(n){return rawGet.call(this,phys(n))};
SP.setItem=function(n,v){return rawSet.call(this,phys(n),v)};
SP.removeItem=function(n){gen++;return rawRemove.call(this,phys(n))};
SP.key=function(i){var k=visible(this);i=Math.floor(Number(i));return i>=0&&i<k.length?k[i]:null};
SP.clear=function(){var k=visible(this).slice();for(var i=0;i<k.length;i++){if(UNSCOPED[k[i]]!==1)rawRemove.call(this,phys(k[i]))}gen++};
if(lenDesc&&lenDesc.configurable)Object.defineProperty(SP,"length",{configurable:true,enumerable:lenDesc.enumerable,get:function(){return visible(this).length}});
var rawAdd=W.addEventListener,rawDrop=W.removeEventListener,wraps=typeof WeakMap==="function"?new WeakMap():null;
if(rawAdd){rawAdd.call(W,"storage",function(){gen++});
W.addEventListener=function(type,fn,opts){if(type!=="storage"||!fn||!wraps)return rawAdd.call(this,type,fn,opts);var w=wraps.get(fn);if(!w){w=function(e){var call=function(ev){return typeof fn==="function"?fn.call(this,ev):fn.handleEvent(ev)};if(!e||e.key==null)return call(e);var l=logical(e.key);if(l==null)return;if(l===e.key)return call(e);var ev;try{ev=new W.StorageEvent("storage",{key:l,oldValue:e.oldValue,newValue:e.newValue,url:e.url,storageArea:e.storageArea})}catch(x){return}return call(ev)};wraps.set(fn,w)}return rawAdd.call(this,type,w,opts)};
W.removeEventListener=function(type,fn,opts){if(type==="storage"&&fn&&wraps&&wraps.get(fn))return rawDrop.call(this,type,wraps.get(fn),opts);return rawDrop.call(this,type,fn,opts)}}
var IF=W.IDBFactory&&W.IDBFactory.prototype;
if(IF){var rawOpen=IF.open,rawDel=IF.deleteDatabase,rawDbs=IF.databases;
function dbName(n){n=String(n);return pre?n+idbTag:n}
IF.open=function(n,v){return arguments.length>1&&v!==undefined?rawOpen.call(this,dbName(n),v):rawOpen.call(this,dbName(n))};
IF.deleteDatabase=function(n){return rawDel.call(this,dbName(n))};
if(rawDbs)IF.databases=function(){return rawDbs.call(this).then(function(list){var out=[];for(var i=0;i<list.length;i++){var nm=String(list[i].name||"");if(pre){if(nm.length>idbTag.length&&nm.slice(-idbTag.length)===idbTag)out.push({name:nm.slice(0,-idbTag.length),version:list[i].version})}else if(nm.indexOf("::"+TAG)<0)out.push(list[i])}return out})}}
var LS=W.localStorage;
W.__brain2UserScope.raw={get:function(k){return rawGet.call(LS,k)},set:function(k,v){return rawSet.call(LS,k,v)},remove:function(k){gen++;return rawRemove.call(LS,k)},keys:function(){var out=[],n=rawLen(LS);for(var i=0;i<n;i++){var k=rawKey.call(LS,i);if(k!=null)out.push(k)}return out},deleteDb:function(n){return IF&&rawDel?rawDel.call(W.indexedDB,n):null},dbs:function(){return IF&&rawDbs?rawDbs.call(W.indexedDB):Promise.resolve([])}};
function hubOrigin(){try{var h=rawGet.call(LS,"${HUB_URL_KEY}");return h?new URL(h).origin:""}catch(e){return""}}
function hubUrl(u){try{var url=new URL(String(u),W.location.href);if(url.pathname.indexOf("/api/")!==0)return null;if(url.port==="11434")return null;if(url.origin!==W.location.origin&&url.origin!==hubOrigin())return null;return url}catch(e){return null}}
function tag(h){var t=null;try{t=rawGet.call(LS,"${SESSION_KEY}")}catch(e){}if(t)h.set(SHDR,t);if(pre)h.set(HDR,id);return h}
function localApi(u){if(!pre)return null;try{var url=new URL(String(u),W.location.href);if(url.pathname.indexOf("/api/")!==0||url.port==="11434")return null;return /^(localhost|127\\.|\\[::1\\]|10\\.|192\\.168\\.|172\\.(1[6-9]|2\\d|3[01])\\.|100\\.)|\\.ts\\.net$|\\.local$/.test(url.hostname)?url:null}catch(e){return null}}
if(W.fetch){var rawFetch=W.fetch;W.fetch=function(input,init){try{var isReq=typeof W.Request==="function"&&input instanceof W.Request;var u=isReq?input.url:(input&&input.href)?input.href:input;if(hubUrl(u)){var o={};if(init)for(var k in init)o[k]=init[k];o.headers=tag(new W.Headers(o.headers||(isReq?input.headers:undefined)));init=o}else if(localApi(u)){var o2={};if(init)for(var k2 in init)o2[k2]=init[k2];var h2=new W.Headers(o2.headers||(isReq?input.headers:undefined));h2.set(HDR,id);o2.headers=h2;init=o2}}catch(e){}return rawFetch.call(W,input,init)}
var N=W.navigator;if(N&&N.sendBeacon){var rawBeacon=N.sendBeacon;N.sendBeacon=function(u,data){if(hubUrl(u)){try{rawFetch.call(W,String(u),{method:"POST",body:data,keepalive:true,headers:tag(new W.Headers())});return true}catch(e){}}return rawBeacon.call(N,u,data)}}}
}catch(e){}})();`

/** Read the selector without the shim (works before or after it installs). */
export function readActiveUserId(): string {
  if (typeof window !== "undefined") {
    const scope = (window as unknown as { __brain2UserScope?: { id?: string } }).__brain2UserScope
    if (scope && typeof scope.id === "string") return scope.id
  }
  if (typeof localStorage === "undefined") return OWNER_USER_ID
  try {
    const v = localStorage.getItem(USER_KEY)
    return v && USER_ID_RE.test(v) ? v : OWNER_USER_ID
  } catch {
    return OWNER_USER_ID
  }
}

export function isOwnerUser(id: string = readActiveUserId()): boolean {
  return id === OWNER_USER_ID
}

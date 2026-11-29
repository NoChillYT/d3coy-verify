export function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}})}
export function redirect(url,status=302,extra={}){return new Response(null,{status,headers:{Location:url,"Cache-Control":"no-store",...extra}})}
export function cookie(request,name){const raw=request.headers.get("Cookie")||"";const item=raw.split(";").map(x=>x.trim()).find(x=>x.startsWith(name+"="));return item?decodeURIComponent(item.slice(name.length+1)):null}
export function setCookie(name,value,maxAge){return name+"="+encodeURIComponent(value)+"; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age="+maxAge}
export function clearCookie(name){return name+"=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0"}
export async function sign(value,secret){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value));return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}
export async function verify(value,signature,secret){return (await sign(value,secret))===signature}
export async function getSession(request,env){const raw=cookie(request,"d3coy_session");if(!raw||!env.SESSION_SECRET)return null;const i=raw.lastIndexOf(".");if(i<1)return null;const value=raw.slice(0,i),sig=raw.slice(i+1);if(!await verify(value,sig,env.SESSION_SECRET))return null;try{const s=JSON.parse(atob(value));if(Date.now()-s.iat>7*86400000)return null;return s}catch{return null}}
export function requireEnv(env,names){return names.filter(n=>!env[n])}

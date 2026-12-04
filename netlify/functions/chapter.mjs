import { getStore } from "@netlify/blobs";
const J=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{"content-type":"application/json","cache-control":"no-store","access-control-allow-origin":"*","access-control-allow-headers":"content-type"}});
const MAXDEV=2, DAYMAX=400;
const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
let KEY=null;
async function key(){if(!KEY)KEY=await crypto.subtle.importKey("raw",b64(process.env.PYQ_MASTER_KEY||""),"AES-GCM",false,["decrypt"]);return KEY}
export default async (req)=>{
  if(req.method==="OPTIONS")return J({});
  if(req.method!=="POST")return J({error:"POST only"},405);
  let b;try{b=await req.json()}catch{return J({error:"Bad request"},400)}
  const email=String(b.email||"").trim().toLowerCase(),code=String(b.code||"").replace(/\D/g,""),dev=String(b.device||"").slice(0,64),slug=String(b.slug||"");
  if(!/^[a-z0-9_-]{1,40}$/.test(slug))return J({ok:false,error:"Bad chapter."},400);
  if(!email||!code||!dev)return J({ok:false,relogin:true,error:"Please unlock again with your email and code."});
  const st=getStore({name:"pyq-students",consistency:"strong"});const r=await st.get(email,{type:"json"});
  if(!r)return J({ok:false,relogin:true,error:"This email is not registered. Please WhatsApp 8103405051."});
  if((r.fails||0)>=10&&Date.now()-(r.failAt||0)<3600e3)return J({ok:false,error:"Too many wrong tries. Try again after 1 hour."});
  if(r.code!==code){r.fails=(r.fails||0)+1;r.failAt=Date.now();await st.setJSON(email,r);return J({ok:false,relogin:true,error:"Your code has changed. Please unlock again with the new code."})}
  if(r.revoked)return J({ok:false,revoked:true,error:"Access for this email has been stopped. Please WhatsApp 8103405051."});
  const today=new Date().toISOString().slice(0,10);
  if(r.valid&&r.valid<today)return J({ok:false,expired:true,error:"Your access expired on "+r.valid+". Please WhatsApp 8103405051 to renew."});
  r.devices=r.devices||[];
  if(!r.devices.includes(dev)){
    if(r.devices.length>=MAXDEV)return J({ok:false,relogin:true,error:"This code is already used on "+MAXDEV+" devices. Please WhatsApp 8103405051."});
    r.devices.push(dev);
  }
  if(r.ld!==today){r.ld=today;r.ln=0}
  r.ln=(r.ln||0)+1;
  if(r.ln>DAYMAX)return J({ok:false,error:"Too many requests today. Please try again tomorrow."});
  r.lastSeen=new Date().toISOString();await st.setJSON(email,r);
  try{
    const res=await fetch(new URL("/data/"+slug+".enc",req.url));
    if(!res.ok)return J({ok:false,error:"Chapter not found."},404);
    const a=b64((await res.text()).trim());
    const plain=new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:a.slice(0,12)},await key(),a.slice(12)));
    return new Response('{"ok":true,"data":'+plain+'}',{headers:{"content-type":"application/json","cache-control":"no-store","access-control-allow-origin":"*"}});
  }catch(e){return J({ok:false,error:"Server busy. Please try again."},500)}
};

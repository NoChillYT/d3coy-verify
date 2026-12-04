
const API = "https://discord.com/api/v10";
const json = (data, status=200) => new Response(JSON.stringify(data), {
  status, headers: {"content-type":"application/json; charset=utf-8","cache-control":"no-store"}
});
const clean = (v,n=500) => typeof v==="string" ? v.trim().slice(0,n) : "";
const idOk = v => /^\d{17,20}$/.test(String(v||""));
const parseJson = async req => { try { return await req.json(); } catch { return null; } };

async function discord(env, path, options={}) {
  if (!env.DISCORD_BOT_TOKEN) throw new Error("Bot token is not configured.");
  const r = await fetch(API+path, {
    ...options,
    headers: {
      Authorization:"Bot "+env.DISCORD_BOT_TOKEN,
      "Content-Type":"application/json",
      ...(options.headers||{})
    }
  });
  const data = await r.json().catch(()=>({}));
  if (!r.ok) throw new Error(data.message || `Discord API error ${r.status}`);
  return data;
}

async function encryptionKey(env) {
  if (!env.WEBHOOK_ENCRYPTION_KEY) throw new Error("Set WEBHOOK_ENCRYPTION_KEY as a Worker secret before saving webhooks.");
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.WEBHOOK_ENCRYPTION_KEY));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt","decrypt"]);
}
async function encrypt(value, env) {
  const key=await encryptionKey(env), iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(value));
  return {iv:Array.from(iv).map(x=>x.toString(16).padStart(2,"0")).join(""),cipher:Array.from(new Uint8Array(cipher)).map(x=>x.toString(16).padStart(2,"0")).join("")};
}
async function decrypt(row, env) {
  const key=await encryptionKey(env);
  const fromHex=s=>new Uint8Array((s.match(/.{2}/g)||[]).map(x=>parseInt(x,16)));
  const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromHex(row.secret_iv)},key,fromHex(row.secret_cipher));
  return new TextDecoder().decode(plain);
}
function webhookParts(url) {
  try {
    const u=new URL(url);
    const m=u.pathname.match(/^\/api\/webhooks\/(\d+)\/([A-Za-z0-9._-]+)$/);
    return u.protocol==="https:" && u.hostname==="discord.com" && !u.port && m ? {id:m[1]} : null;
  } catch { return null; }
}
function interactionReply(content) {
  return {type:4,data:{content:String(content).slice(0,1900),flags:64}};
}
function textOptions(interaction) {
  return interaction.data?.options || [];
}
function option(interaction,name) {
  return textOptions(interaction).find(x=>x.name===name)?.value;
}
function modalValue(components, customId) {
  for (const row of components||[]) for (const c of row.components||[]) if(c.custom_id===customId) return c.value||"";
  return "";
}

export async function handleFeatureInteraction(interaction, env) {
  const actor=interaction.member?.user || interaction.user || {};
  if (interaction.type===3) {
    const custom=interaction.data?.custom_id||"";
    const match=custom.match(/^chilly_form_open:(\d+)$/);
    if(!match) return interactionReply("This button is no longer supported.");
    const form=await env.DB.prepare("SELECT * FROM forms WHERE id=? AND status='published'").bind(Number(match[1])).first();
    if(!form) return interactionReply("This form is closed or unavailable.");
    const questions=JSON.parse(form.questions_json||"[]");
    if(!questions.length || questions.length>5) return interactionReply("This form is not configured correctly.");
    const fields=questions.map((q,i)=>({
      type:1,
      components:[{
        type:4,
        custom_id:"q"+i,
        label:String(q.label||`Question ${i+1}`).slice(0,45),
        style:q.type==="paragraph"?2:1,
        min_length:q.required===false?0:1,
        max_length:q.type==="paragraph"?1000:200,
        required:q.required!==false,
        placeholder:String(q.options?.length?`Options: ${q.options.join(", ")}`:"Your answer").slice(0,100)
      }]
    }));
    return {type:9,data:{custom_id:"chilly_form_submit:"+form.id,title:String(form.title).slice(0,45),components:fields}};
  }
  if (interaction.type===5) {
    const match=(interaction.data?.custom_id||"").match(/^chilly_form_submit:(\d+)$/);
    if(!match) return interactionReply("This form submission is not recognized.");
    const form=await env.DB.prepare("SELECT * FROM forms WHERE id=? AND status='published'").bind(Number(match[1])).first();
    if(!form) return interactionReply("This form is closed.");
    const questions=JSON.parse(form.questions_json||"[]");
    const answers=questions.map((q,i)=>({question:q.label,answer:clean(modalValue(interaction.data.components,"q"+i),1000)}));
    for(let i=0;i<questions.length;i++){
      const q=questions[i], a=answers[i].answer;
      if(q.required!==false&&!a) return interactionReply(`Please answer: ${q.label}`);
      if(q.options?.length && a && !q.options.some(x=>x.toLowerCase()===a.toLowerCase())) return interactionReply(`For "${q.label}", use one of: ${q.options.join(", ")}`);
    }
    const existing=await env.DB.prepare("SELECT id FROM form_submissions WHERE form_id=? AND discord_id=? AND status<>'deleted'").bind(form.id,actor.id).first();
    if(existing) return interactionReply("You have already submitted this form.");
    const result=await env.DB.prepare("INSERT INTO form_submissions (form_id,discord_id,discord_username,answers_json) VALUES (?,?,?,?)")
      .bind(form.id,actor.id,actor.username||"Discord member",JSON.stringify(answers)).run();
    return interactionReply(`Your response was submitted. Reference #${result.meta?.last_row_id||"saved"}.`);
  }
  if (interaction.type===2 && interaction.data?.name==="sendmsg") {
    const roles=interaction.member?.roles||[];
    if(!roles.includes("1520791006180806807")) return interactionReply("Administrator access required. You must have the Staff role.");
    const channel=option(interaction,"channel"), content=clean(option(interaction,"text"),2000);
    const ping=option(interaction,"ping")||"none";
    const target=option(interaction,"target");
    if(!idOk(channel)||!content) return interactionReply("Choose a channel and enter a message.");
    let parse=[];
    if(ping==="everyone") parse=["everyone"];
    else if(ping==="here") parse=["everyone"];
    else if(ping==="user" && idOk(target)) parse=[];
    else if(ping==="role" && idOk(target)) parse=[];
    else if(ping!=="none") return interactionReply("Select a valid ping target.");
    let final=content;
    if(ping==="here") final="@here "+content;
    if(ping==="everyone") final="@everyone "+content;
    if(ping==="user") final=`<@${target}> ${content}`;
    if(ping==="role") final=`<@&${target}> ${content}`;
    await discord(env,`/channels/${channel}/messages`,{method:"POST",body:JSON.stringify({
      content:final,
      allowed_mentions: ping==="everyone"||ping==="here" ? {parse:["everyone"]} :
        ping==="user" ? {users:[target]} : ping==="role" ? {roles:[target]} : {parse:[]}
    })});
    return interactionReply("Message sent.");
  }
  return interactionReply("Unsupported interaction.");
}

async function adminGuard(requireAdmin) {
  const auth=await requireAdmin();
  return auth?.response ? {response:auth.response,auth:null} : {auth};
}

export async function handleFeatureApi(request, env, requireAdmin) {
  const url=new URL(request.url), path=url.pathname, method=request.method;
  const guarded=await adminGuard(requireAdmin);
  if(guarded.response) return guarded.response;

  // Forms: list/create/update/publish.
  if(path==="/api/admin/forms" && method==="GET") {
    const {results=[]}=await env.DB.prepare("SELECT id,title,description,status,created_at FROM forms ORDER BY id DESC LIMIT 100").all();
    return json({forms:results});
  }
  if(path==="/api/admin/forms" && method==="POST") {
    const b=await parseJson(request), title=clean(b?.title,100), description=clean(b?.description,1000);
    let questions=Array.isArray(b?.questions)?b.questions.slice(0,5):[];
    questions=questions.map((q,i)=>({label:clean(q.label,45)||`Question ${i+1}`,type:q.type==="paragraph"?"paragraph":"short",required:q.required!==false,options:Array.isArray(q.options)?q.options.map(x=>clean(x,80)).filter(Boolean).slice(0,10):[]}));
    if(!title||!questions.length) return json({error:"A title and at least one question are required."},400);
    const r=await env.DB.prepare("INSERT INTO forms (title,description,questions_json,created_by,status) VALUES (?,?,?,?,'draft')").bind(title,description,JSON.stringify(questions),guarded.auth.user.discord_id).run();
    return json({ok:true,id:r.meta?.last_row_id},201);
  }
  let m=path.match(/^\/api\/admin\/forms\/(\d+)$/);
  if(m && method==="PUT") {
    const b=await parseJson(request), title=clean(b?.title,100), description=clean(b?.description,1000);
    const questions=Array.isArray(b?.questions)?b.questions.slice(0,5).map((q,i)=>({label:clean(q.label,45)||`Question ${i+1}`,type:q.type==="paragraph"?"paragraph":"short",required:q.required!==false,options:Array.isArray(q.options)?q.options.map(x=>clean(x,80)).filter(Boolean).slice(0,10):[]})):[];
    if(!title||!questions.length) return json({error:"A title and at least one question are required."},400);
    await env.DB.prepare("UPDATE forms SET title=?,description=?,questions_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(title,description,JSON.stringify(questions),Number(m[1])).run();
    return json({ok:true});
  }
  m=path.match(/^\/api\/admin\/forms\/(\d+)\/publish$/);
  if(m && method==="POST") {
    const b=await parseJson(request), channel=clean(b?.channel_id,24);
    if(!idOk(channel)) return json({error:"Enter a valid Discord channel ID."},400);
    const form=await env.DB.prepare("SELECT * FROM forms WHERE id=?").bind(Number(m[1])).first();
    if(!form) return json({error:"Form not found."},404);
    const message=await discord(env,`/channels/${channel}/messages`,{method:"POST",body:JSON.stringify({
      embeds:[{title:form.title,description:form.description||"Click below to fill out this form.",color:0x55d6ff}],
      components:[{type:1,components:[{type:2,style:1,label:"Open Form",custom_id:`chilly_form_open:${form.id}`}]}],
      allowed_mentions:{parse:[]}
    })});
    await env.DB.prepare("UPDATE forms SET status='published',discord_channel_id=?,discord_message_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(channel,message.id,form.id).run();
    return json({ok:true,message_id:message.id});
  }
  m=path.match(/^\/api\/admin\/forms\/(\d+)$/);
  if(m && method==="PATCH") {
    const b=await parseJson(request), status=["draft","published","closed"].includes(b?.status)?b.status:null;
    if(!status) return json({error:"Choose draft, published, or closed."},400);
    await env.DB.prepare("UPDATE forms SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status,Number(m[1])).run();
    return json({ok:true});
  }
  if(path==="/api/admin/submissions" && method==="GET") {
    const {results=[]}=await env.DB.prepare(`SELECT s.id,s.form_id,s.discord_id,s.discord_username,s.answers_json,s.status,s.review_note,s.created_at,f.title AS form_title FROM form_submissions s JOIN forms f ON f.id=s.form_id ORDER BY s.id DESC LIMIT 200`).all();
    return json({submissions:results.map(s=>({...s,answers:JSON.parse(s.answers_json||"[]")}))});
  }
  m=path.match(/^\/api\/admin\/submissions\/(\d+)\/review$/);
  if(m && method==="POST") {
    const b=await parseJson(request), status=["approved","rejected","pending"].includes(b?.status)?b.status:null, note=clean(b?.note,1000);
    if(!status) return json({error:"Choose approved, rejected, or pending."},400);
    await env.DB.prepare("UPDATE form_submissions SET status=?,review_note=?,reviewed_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status,note,guarded.auth.user.discord_id,Number(m[1])).run();
    return json({ok:true});
  }

  // Encrypted webhook manager. Raw URLs are never returned to the browser.
  if(path==="/api/admin/webhooks" && method==="GET") {
    const {results=[]}=await env.DB.prepare("SELECT id,name,webhook_id,enabled,created_at FROM managed_webhooks ORDER BY id DESC").all();
    return json({webhooks:results});
  }
  if(path==="/api/admin/webhooks" && method==="POST") {
    const b=await parseJson(request), name=clean(b?.name,80), webhookUrl=clean(b?.url,500), parts=webhookParts(webhookUrl);
    if(!name||!parts) return json({error:"Enter a name and a valid Discord webhook URL."},400);
    const secret=await encrypt(webhookUrl,env);
    const r=await env.DB.prepare("INSERT INTO managed_webhooks (name,webhook_id,secret_iv,secret_cipher,created_by) VALUES (?,?,?,?,?)").bind(name,parts.id,secret.iv,secret.cipher,guarded.auth.user.discord_id).run();
    return json({ok:true,id:r.meta?.last_row_id},201);
  }
  m=path.match(/^\/api\/admin\/webhooks\/(\d+)$/);
  if(m && method==="PATCH") {
    const b=await parseJson(request), name=clean(b?.name,80);
    const row=await env.DB.prepare("SELECT * FROM managed_webhooks WHERE id=?").bind(Number(m[1])).first();
    if(!row) return json({error:"Webhook not found."},404);
    let hookUrl=await decrypt(row,env);
    if(b?.url) {
      const newUrl=clean(b.url,500), parts=webhookParts(newUrl);
      if(!parts) return json({error:"Invalid Discord webhook URL."},400);
      hookUrl=newUrl;
      const secret=await encrypt(newUrl,env);
      await env.DB.prepare("UPDATE managed_webhooks SET name=?,webhook_id=?,secret_iv=?,secret_cipher=? WHERE id=?").bind(name||row.name,parts.id,secret.iv,secret.cipher,row.id).run();
    } else {
      await env.DB.prepare("UPDATE managed_webhooks SET name=?,enabled=? WHERE id=?").bind(name||row.name,b?.enabled===false?0:1,row.id).run();
    }
    if(name || b?.avatar) {
      const patch={};
      if(name) patch.name=name;
      if(b?.avatar) patch.avatar=clean(b.avatar,1500000);
      const remote=await fetch(hookUrl,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(patch)});
      if(!remote.ok) return json({error:`Discord webhook update failed (${remote.status}).`},502);
    }
    return json({ok:true});
  }
  m=path.match(/^\/api\/admin\/webhooks\/(\d+)\/(test|send|delete)$/);
  if(m && method==="POST") {
    const row=await env.DB.prepare("SELECT * FROM managed_webhooks WHERE id=?").bind(Number(m[1])).first();
    if(!row) return json({error:"Webhook not found."},404);
    if(m[2]==="delete") {
      await env.DB.prepare("DELETE FROM managed_webhooks WHERE id=?").bind(row.id).run();
      return json({ok:true});
    }
    if(!row.enabled) return json({error:"Webhook is disabled."},409);
    const hook=await decrypt(row,env), b=await parseJson(request);
    if(m[2]==="test") {
      const r=await fetch(hook,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({content:"Chilly Administration webhook test.",allowed_mentions:{parse:[]}})});
      if(!r.ok) return json({error:`Webhook returned ${r.status}.`},502);
      return json({ok:true});
    }
    const payload={content:clean(b?.content,2000),embeds:Array.isArray(b?.embeds)?b.embeds.slice(0,10):[],allowed_mentions:{parse:[]}};
    const r=await fetch(hook,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    if(!r.ok) return json({error:`Webhook returned ${r.status}.`},502);
    return json({ok:true});
  }

  // Saved embeds.
  if(path==="/api/admin/embeds" && method==="GET") {
    const {results=[]}=await env.DB.prepare("SELECT id,name,payload_json,created_at FROM saved_embeds ORDER BY id DESC LIMIT 100").all();
    return json({embeds:results.map(x=>({...x,payload:JSON.parse(x.payload_json)}))});
  }
  if(path==="/api/admin/embeds" && method==="POST") {
    const b=await parseJson(request), name=clean(b?.name,80), payload=b?.payload;
    if(!name||!payload||typeof payload!=="object") return json({error:"Name and embed payload are required."},400);
    const safe={content:clean(payload.content,2000),embeds:Array.isArray(payload.embeds)?payload.embeds.slice(0,10):[]};
    const r=await env.DB.prepare("INSERT INTO saved_embeds (name,payload_json,created_by) VALUES (?,?,?)").bind(name,JSON.stringify(safe),guarded.auth.user.discord_id).run();
    return json({ok:true,id:r.meta?.last_row_id},201);
  }
  m=path.match(/^\/api\/admin\/embeds\/(\d+)$/);
  if(m && method==="DELETE") {
    await env.DB.prepare("DELETE FROM saved_embeds WHERE id=?").bind(Number(m[1])).run();
    return json({ok:true});
  }
  m=path.match(/^\/api\/admin\/embeds\/(\d+)\/send$/);
  if(m && method==="POST") {
    const b=await parseJson(request), row=await env.DB.prepare("SELECT * FROM saved_embeds WHERE id=?").bind(Number(m[1])).first();
    if(!row) return json({error:"Embed not found."},404);
    const payload=JSON.parse(row.payload_json), channel=clean(b?.channel_id,24);
    if(!idOk(channel)) return json({error:"Enter a valid Discord channel ID."},400);
    await discord(env,`/channels/${channel}/messages`,{method:"POST",body:JSON.stringify({...payload,allowed_mentions:{parse:[]}})});
    return json({ok:true});
  }
  return json({error:"Feature route not found."},404);
}

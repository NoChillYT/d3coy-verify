function reply(content) {
  return { type: 4, data: { content: String(content).slice(0, 1900), flags: 64 } };
}
function commandOptions(i) {
  const options=i.data?.options||[];
  const subcommand=options.find(x=>x.type===1||x.type===2);
  return subcommand?.options||options;
}
function subcommandName(i) {
  return (i.data?.options||[]).find(x=>x.type===1||x.type===2)?.name||null;
}
function opt(i,n) { return commandOptions(i).find(x=>x.name===n)?.value; }
function clean(v,n=500) { return typeof v==="string" ? v.trim().slice(0,n) : ""; }
async function audit(env,actor,action,target=null,details={}) {
  await env.DB.prepare("INSERT INTO administration_audit (actor_discord_id,action,target_discord_id,details) VALUES (?,?,?,?)")
    .bind(actor,action,target,JSON.stringify(details)).run();
}
async function duty(i,env,actor) {
  const action=clean(subcommandName(i),20), now=Math.floor(Date.now()/1000);
  if(action==="start") {
    const active=await env.DB.prepare("SELECT id FROM staff_duty WHERE discord_id=? AND status='active'").bind(actor.id).first();
    if(active)return reply("You already have an active duty session.");
    await env.DB.prepare("INSERT INTO staff_duty (discord_id,started_at,status) VALUES (?,?,'active')").bind(actor.id,now).run();
    await audit(env,actor.id,"duty_start"); return reply("Your duty session has started.");
  }
  if(action==="end") {
    const active=await env.DB.prepare("SELECT id,started_at FROM staff_duty WHERE discord_id=? AND status='active' ORDER BY id DESC LIMIT 1").bind(actor.id).first();
    if(!active)return reply("You do not have an active duty session.");
    const seconds=now-active.started_at;
    await env.DB.prepare("UPDATE staff_duty SET ended_at=?,duration_seconds=?,status='ended' WHERE id=?").bind(now,seconds,active.id).run();
    await audit(env,actor.id,"duty_end",null,{seconds}); return reply(`Duty ended. Recorded ${Math.floor(seconds/60)} minutes.`);
  }
  if(action==="time" || action==="leaderboard") {
    if(action==="time") {
      const row=await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN status='active' THEN ?-started_at ELSE duration_seconds END),0) AS seconds FROM staff_duty WHERE discord_id=?").bind(now,actor.id).first();
      return reply(`Your recorded duty time: ${Math.floor((row?.seconds||0)/60)} minutes.`);
    }
    const {results=[]}=await env.DB.prepare("SELECT discord_id,SUM(CASE WHEN status='active' THEN ?-started_at ELSE duration_seconds END) AS seconds FROM staff_duty GROUP BY discord_id ORDER BY seconds DESC LIMIT 10").bind(now).all();
    return reply(results.length ? "**Staff Duty Leaderboard**\n"+results.map((r,n)=>`${n+1}. <@${r.discord_id}> — ${Math.floor((r.seconds||0)/60)} min`).join("\n") : "No duty records yet.");
  }
  return reply("Choose start, end, time, or leaderboard.");
}
async function submitReport(i,env,actor) {
  const category=clean(opt(i,"category"),40)||"general", subject=clean(opt(i,"subject"),120), details=clean(opt(i,"details"),1500);
  if(!subject||!details)return reply("Subject and details are required.");
  const r=await env.DB.prepare("INSERT INTO administration_reports (reporter_discord_id,category,subject,details) VALUES (?,?,?,?)").bind(actor.id,category,subject,details).run();
  await audit(env,actor.id,"report_submit",null,{id:r.meta?.last_row_id});
  return reply(`Report submitted. Reference #${r.meta?.last_row_id}.`);
}
async function suggestion(i,env,actor) {
  const value=clean(opt(i,"suggestion"),1500); if(!value)return reply("Enter a suggestion.");
  const r=await env.DB.prepare("INSERT INTO administration_suggestions (author_discord_id,suggestion) VALUES (?,?)").bind(actor.id,value).run();
  await audit(env,actor.id,"suggestion_submit",null,{id:r.meta?.last_row_id});
  return reply(`Suggestion submitted. Reference #${r.meta?.last_row_id}.`);
}
export async function handleAdministrationCommand(i,env,permissions) {
  const command=i.data?.name, {actor,isAdmin,isStaff}=permissions;
  if(!actor?.id)return reply("Could not identify you.");
  if(command==="report"||command==="bug-report")return submitReport(i,env,actor);
  if(command==="suggestion")return suggestion(i,env,actor);
  if(command==="admin-dashboard")return isAdmin?reply("Administrator dashboard: https://d3coy-verify.bloxdionewyear.workers.dev/admin-dashboard"):reply("Administrator access required.");
  if(!isStaff)return reply("Staff role required.");
  if(command==="duty")return duty(i,env,actor);
  if(command==="staff-profile") {
    const target=clean(opt(i,"user"),32); if(!/^\d{17,20}$/.test(target))return reply("Choose a valid member.");
    const [dutyRow,inf,rev]=await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS n,COALESCE(SUM(duration_seconds),0) AS seconds FROM staff_duty WHERE discord_id=? AND status='ended'").bind(target).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM staff_infractions WHERE staff_discord_id=? AND voided=0").bind(target).first(),
      env.DB.prepare("SELECT AVG(rating) AS avg,COUNT(*) AS n FROM staff_reviews WHERE staff_discord_id=?").bind(target).first()
    ]);
    return reply(`**Staff Profile: <@${target}>**\nDuty sessions: ${dutyRow?.n||0}\nDuty time: ${Math.floor((dutyRow?.seconds||0)/60)} min\nActive infractions: ${inf?.n||0}\nReview average: ${rev?.avg?Number(rev.avg).toFixed(2):"N/A"} (${rev?.n||0})`);
  }
  if(command==="staff-review") {
    const target=clean(opt(i,"user"),32), rating=Number(opt(i,"rating")), comments=clean(opt(i,"comments"),800);
    if(!/^\d{17,20}$/.test(target)||rating<1||rating>5)return reply("Choose a member and rating 1–5.");
    await env.DB.prepare("INSERT INTO staff_reviews (staff_discord_id,reviewer_discord_id,rating,comments) VALUES (?,?,?,?)").bind(target,actor.id,rating,comments).run();
    await audit(env,actor.id,"staff_review",target,{rating}); return reply("Staff review recorded.");
  }
  if(!isAdmin && ["infraction","staff-promote","staff-add","staff-remove","suggestion-manage"].includes(command))return reply("Administrator access required.");
  if(command==="infraction") {
    const target=clean(opt(i,"user"),32), reason=clean(opt(i,"reason"),800), severity=clean(opt(i,"severity"),20);
    if(!/^\d{17,20}$/.test(target)||!reason)return reply("Select a member and enter a reason.");
    const r=await env.DB.prepare("INSERT INTO staff_infractions (staff_discord_id,issued_by,reason,severity) VALUES (?,?,?,?)").bind(target,actor.id,reason,severity).run();
    await audit(env,actor.id,"infraction_issue",target,{id:r.meta?.last_row_id,severity,reason}); return reply(`Infraction #${r.meta?.last_row_id} issued.`);
  }
  if(command==="staff-promote") {
    const target=clean(opt(i,"user"),32), rank=clean(opt(i,"rank"),80), reason=clean(opt(i,"reason"),500);
    if(!/^\d{17,20}$/.test(target)||!rank)return reply("Select a member and enter a rank.");
    await env.DB.prepare("INSERT INTO staff_promotions (staff_discord_id,promoted_by,new_rank,reason) VALUES (?,?,?,?)").bind(target,actor.id,rank,reason).run();
    await audit(env,actor.id,"staff_promote",target,{rank,reason}); return reply(`<@${target}> promotion recorded: **${rank}**.`);
  }
  if(command==="staff-add"||command==="staff-remove") {
    const target=clean(opt(i,"user"),32); if(!/^\d{17,20}$/.test(target))return reply("Choose a valid Discord member.");
    if(command==="staff-add")await env.DB.prepare("INSERT INTO staff (discord_id,added_by,active) VALUES (?,?,1) ON CONFLICT(discord_id) DO UPDATE SET added_by=excluded.added_by,active=1").bind(target,actor.id).run();
    else await env.DB.prepare("UPDATE staff SET active=0 WHERE discord_id=?").bind(target).run();
    await audit(env,actor.id,command.replace("-","_"),target); return reply(command==="staff-add"?"Staff roster entry added.":"Staff roster entry deactivated.");
  }
  if(command==="suggestion-manage") {
    const id=Number(opt(i,"id")), action=clean(opt(i,"action"),10), reason=clean(opt(i,"reason"),500);
    if(!Number.isInteger(id)||!["accept","deny"].includes(action))return reply("Choose accept/deny and a valid suggestion ID.");
    const r=await env.DB.prepare("UPDATE administration_suggestions SET status=?,reviewed_by=?,review_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").bind(action==="accept"?"accepted":"denied",actor.id,reason,id).run();
    if(!r.meta?.changes)return reply("Suggestion not found or already reviewed.");
    await audit(env,actor.id,"suggestion_"+action,null,{id}); return reply(`Suggestion #${id} ${action}ed.`);
  }
  if(command==="poll") {
    const question=clean(opt(i,"question"),200), options=clean(opt(i,"options"),800).split("|").map(x=>x.trim()).filter(Boolean).slice(0,10);
    if(!question||options.length<2)return reply("Enter a question and at least two options separated by |.");
    const r=await env.DB.prepare("INSERT INTO administration_polls (created_by,question,options_json) VALUES (?,?,?)").bind(actor.id,question,JSON.stringify(options)).run();
    await audit(env,actor.id,"poll_create",null,{id:r.meta?.last_row_id}); return reply(`Poll #${r.meta?.last_row_id} recorded:\n**${question}**\n${options.map((x,n)=>`${n+1}. ${x}`).join("\n")}\n\nThis initial version records the poll; interactive voting is not enabled.`);
  }
  if(command==="giveaway") {
    const prize=clean(opt(i,"prize"),150), duration=Number(opt(i,"duration")), winners=Number(opt(i,"winners")||1);
    if(!prize||!Number.isInteger(duration)||duration<1||duration>10080||!Number.isInteger(winners)||winners<1||winners>20)return reply("Enter prize, duration (1–10080 minutes), and winners (1–20).");
    const ends=Math.floor(Date.now()/1000)+duration*60;
    const r=await env.DB.prepare("INSERT INTO administration_giveaways (created_by,prize,winners,ends_at) VALUES (?,?,?,?)").bind(actor.id,prize,winners,ends).run();
    await audit(env,actor.id,"giveaway_create",null,{id:r.meta?.last_row_id,prize,ends});
    return reply(`Giveaway #${r.meta?.last_row_id} recorded for **${prize}**; scheduled end <t:${ends}:R>. Entry collection and winner drawing are not enabled yet.`);
  }
  if(command==="admin-help")return reply("**Chilly Administration**\nStaff: /duty, /registered, /staff-profile, /staff-review, /poll, /giveaway, /suggestion-manage\nPublic: /verify, /report, /bug-report, /suggestion, /qotd\nAdmin: /admin-dashboard, /staff-add, /staff-remove, /infraction, /staff-promote, /qotd set");
  return reply("Command not implemented.");
}

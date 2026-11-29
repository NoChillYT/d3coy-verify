import {json} from "./_utils.js";
export async function onRequestGet({env}){const {results=[]}=await env.DB.prepare("SELECT username,global_name,avatar,bloxd_username,updated_at FROM users WHERE verified=1 ORDER BY username COLLATE NOCASE LIMIT 200").all();return json({members:results})}

import {redirect,clearCookie} from "../_utils.js";
export async function onRequestGet(){return redirect("/",302,{"Set-Cookie":clearCookie("d3coy_session")})}

import { createClient } from "npm:@supabase/supabase-js@2";

const PROJECT_URL = Deno.env.get("SUPABASE_URL") || "";
const secretMap = (() => {
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); } catch { return {}; }
})();
const SECRET = secretMap.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const BUCKET = "mtg-art-cache";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
function cleanNumber(raw: string) {
  let value = raw.trim().toLowerCase();
  if (/%[0-9a-f]{2}/i.test(value)) { try { value = decodeURIComponent(value); } catch { /* leave as received */ } }
  return value;
}
const client = createClient(PROJECT_URL, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,HEAD,OPTIONS", "Access-Control-Allow-Headers": "content-type", "X-Content-Type-Options": "nosniff" };
const safe = (body: string, status = 400) => new Response(body, { status, headers: { ...cors, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
let inventory: Map<string, string> | null = null;
let inventoryExpires = 0;
async function lookupCards() {
  if (inventory && Date.now() < inventoryExpires) return inventory;
  const {data, error} = await client.from("collection_public").select("payload").eq("id",1).single();
  if (error || !Array.isArray(data?.payload?.cards)) throw new Error("Cannot verify public inventory");
  const next = new Map<string,string>();
  for (const card of data.payload.cards) {
    if (card && typeof card.s === "string" && typeof card.c === "string") {
      next.set(card.s.toLowerCase() + "/" + cleanNumber(String(card.c)), String(card.n || ""));
    }
  }
  inventory = next;
  inventoryExpires = Date.now() + 10*60*1000;
  return next;
}
function imageResponse(data: Uint8Array | ArrayBuffer, contentType: string) {
  return new Response(data, { status:200, headers: { ...cors, "Content-Type":contentType, "Cache-Control":"public,max-age=2592000,immutable" } });
}
Deno.serve(async (req:Request) => {
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers:cors});
  if (req.method !== "GET" && req.method !== "HEAD") return safe("Method not allowed",405);
  const u = new URL(req.url);
  const set = (u.searchParams.get("s") || "").toLowerCase();
  const number = cleanNumber(u.searchParams.get("c") || "");
  const version = u.searchParams.get("v") === "art_crop" ? "art_crop" : "normal";
  const back = u.searchParams.get("b") === "1";
  if (!/^[a-z0-9]{2,8}$/.test(set) || !/^[\p{L}\p{N}_.★-]{1,24}$/u.test(number)) return safe("Invalid card",400);
  if (!PROJECT_URL || !SECRET) return safe("Cache unavailable",503);
  try {
    const allowed = await lookupCards();
    const cardName = allowed.get(set + "/" + number);
    if (cardName === undefined) return safe("Card is not in published collection",404);
    const key = set + "/" + encodeURIComponent(number) + "/" + version + (back ? "-back" : "") + ".jpg";
    const store = client.storage.from(BUCKET);
    const { data:cached,error:cacheError } = await store.download(key);
    if (!cacheError && cached) {
      const buf = await cached.arrayBuffer();
      return imageResponse(buf, cached.type && cached.type.startsWith("image/") ? cached.type : "image/jpeg");
    }
    const cardUrl = "https://api.scryfall.com/cards/" + encodeURIComponent(set) + "/" + encodeURIComponent(number) + "?format=image&version=" + version + (back ? "&face=back" : "");
    const response = await fetch(cardUrl, { redirect:"follow", signal:AbortSignal.timeout(14000), headers: { "Accept":"image/avif,image/webp,image/jpeg,image/png,*/*", "User-Agent":"BrondelsArchive/1.0 (MTG collection)" } });
    if (!response.ok) return safe("Image unavailable upstream",response.status===429?503:502);
    const contentType = (response.headers.get("content-type") || "").split(";")[0].trim();
    if (!["image/jpeg","image/webp","image/png"].includes(contentType)) return safe("Unexpected upstream content",502);
    const blob = new Uint8Array(await response.arrayBuffer());
    if (!blob.length || blob.byteLength > MAX_IMAGE_BYTES) return safe("Invalid image size",502);
    const upload = await store.upload(key,blob,{contentType,cacheControl:"2592000",upsert:false});
    if (upload.error && !String(upload.error.message).toLowerCase().includes("already")) {
      console.warn("Artwork cache write failed",upload.error.message);
    }
    return imageResponse(blob,contentType);
  } catch(e) {
    console.error("Artwork cache error", e instanceof Error ? e.message : String(e));
    return safe("Image temporarily unavailable",503);
  }
});

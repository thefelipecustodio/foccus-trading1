import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const cronSecret = Deno.env.get("CRON_SECRET") || "";
const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type CalendarEvent = {
  id?: string | number;
  date?: string;
  title?: string;
  indicator?: string;
  country?: string;
  importance?: number;
  forecast?: number | string | null;
  previous?: number | string | null;
  unit?: string | null;
  scale?: string | null;
  currency?: string | null;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function ensureVapidKeys() {
  const { data: existing, error } = await admin
    .from("push_vapid_keys")
    .select("public_key, private_key")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw error;
  if (existing) return existing;

  const generated = webpush.generateVAPIDKeys();
  const { data, error: insertError } = await admin
    .from("push_vapid_keys")
    .insert({ id: 1, public_key: generated.publicKey, private_key: generated.privateKey })
    .select("public_key, private_key")
    .single();
  if (!insertError) return data;

  const { data: raced, error: racedError } = await admin
    .from("push_vapid_keys")
    .select("public_key, private_key")
    .eq("id", 1)
    .single();
  if (racedError) throw racedError;
  return raced;
}

async function configureWebPush() {
  const keys = await ensureVapidKeys();
  webpush.setVapidDetails(
    "mailto:felipecustodio32@gmail.com",
    keys.public_key,
    keys.private_key,
  );
  return keys;
}

async function sendToSubscriptions(subscriptions: any[], payload: unknown) {
  await configureWebPush();
  let sent = 0;
  let removed = 0;
  const errors: string[] = [];

  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        JSON.stringify(payload),
        { TTL: 3600, urgency: "high" },
      );
      sent++;
    } catch (error: any) {
      const status = error?.statusCode || error?.status;
      if (status === 404 || status === 410) {
        await admin.from("push_subscriptions").delete().eq("id", sub.id);
        removed++;
      } else {
        console.error("web-push failed", { status: status || null });
        errors.push(String(error?.message || error || "push error"));
      }
    }
  }
  return { sent, removed, errors };
}

function eventDate(event: CalendarEvent) {
  const raw = event.date || "";
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function eventKey(event: CalendarEvent) {
  return [
    event.country || "",
    event.date || "",
    event.indicator || event.title || "",
    event.importance ?? "",
  ].join("|");
}

function formatValue(value: unknown, event: CalendarEvent) {
  if (value === null || value === undefined || value === "") return "";
  const scale = event.scale ? ` ${event.scale}` : "";
  const unit = event.unit ? ` ${event.unit}` : "";
  return `${value}${scale}${unit}`.trim();
}

function notificationFor(event: CalendarEvent, leadMinutes: number) {
  const date = eventDate(event)!;
  const time = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
  const country = event.country === "BR" ? "Brasil" : event.country === "US" ? "EUA" : event.country || "";
  const stars = Number(event.importance) >= 1 ? "★★★" : "★★";
  const title = event.indicator || event.title || "Evento econômico";
  const forecast = formatValue(event.forecast, event);
  const previous = formatValue(event.previous, event);
  const details = [
    forecast ? `Projeção: ${forecast}` : "",
    previous ? `Anterior: ${previous}` : "",
  ].filter(Boolean).join(" · ");

  return {
    title: `${stars} ${country} em ${leadMinutes} min · ${time}`,
    body: details ? `${title}\n${details}` : title,
    icon: "https://thefelipecustodio.github.io/foccus-trading1/icon.svg",
    badge: "https://thefelipecustodio.github.io/foccus-trading1/icon.svg",
    tag: `economic-${eventKey(event)}-${leadMinutes}`,
    data: { url: "https://thefelipecustodio.github.io/foccus-trading1/" },
  };
}

async function fetchCalendarEvents(): Promise<CalendarEvent[]> {
  const now = new Date();
  const { data: cache } = await admin
    .from("economic_calendar_cache")
    .select("payload, fetched_at")
    .eq("id", 1)
    .maybeSingle();

  const fetchedAt = cache?.fetched_at ? new Date(cache.fetched_at).getTime() : 0;
  const cachedEvents = Array.isArray(cache?.payload) ? cache.payload as CalendarEvent[] : [];
  if (cachedEvents.length && now.getTime() - fetchedAt < 6 * 60 * 60 * 1000) {
    return cachedEvents;
  }

  const from = new Date(now.getTime() - 60 * 60 * 1000);
  const to = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const params = new URLSearchParams({
    from: from.toISOString(),
    to: to.toISOString(),
    countries: "BR,US",
    minImportance: "0",
  });
  const response = await fetch(
    `https://economic-calendar.tradingview.com/events?${params.toString()}`,
    {
      headers: {
        accept: "application/json, text/plain, */*",
        "accept-language": "pt-BR,pt;q=0.9,en;q=0.8",
        origin: "https://www.tradingview.com",
        referer: "https://www.tradingview.com/",
        "user-agent": "Mozilla/5.0 (compatible; FoccusTrading/1.0)",
      },
    },
  );
  let events: CalendarEvent[] = [];
  if (response.ok) {
    const payload = await response.json();
    events = Array.isArray(payload?.result) ? payload.result : [];
  }

  if (!events.length) {
    // Fallback: Forex Factory weekly feed (USD medium/high). The next-week
    // feed is optional and may return 404; never fail the whole run for it.
    const feeds = [
      "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
      "https://nfs.faireconomy.media/ff_calendar_nextweek.json",
    ];
    const fallback: CalendarEvent[] = [];
    for (const feed of feeds) {
      try {
        const feedResponse = await fetch(feed, {
          headers: { accept: "application/json" },
        });
        if (!feedResponse.ok) continue;
        const rows = await feedResponse.json();
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
          if (row.country !== "USD") continue;
          if (row.impact !== "Medium" && row.impact !== "High") continue;
          fallback.push({
            date: row.date,
            title: row.title,
            indicator: row.title,
            country: "US",
            importance: row.impact === "High" ? 1 : 0,
            forecast: row.forecast || null,
            previous: row.previous || null,
          });
        }
      } catch (_) {
        // Keep trying the other feed / cached events.
      }
    }
    events = fallback;
  }

  if (!events.length && cachedEvents.length) return cachedEvents;
  await admin.from("economic_calendar_cache").upsert({
    id: 1,
    payload: events,
    fetched_at: new Date().toISOString(),
  });
  return events;
}

function inQuietHours(sub: any, now = new Date()) {
  if (!sub.quiet_start || !sub.quiet_end) return false;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(now);
  const current = parts;
  const start = String(sub.quiet_start).slice(0, 5);
  const end = String(sub.quiet_end).slice(0, 5);
  return start <= end ? current >= start && current < end : current >= start || current < end;
}

async function runAlerts() {
  const events = await fetchCalendarEvents();
  const now = Date.now();
  const { data: subscriptions, error } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth, min_importance, countries, lead_minutes, quiet_start, quiet_end, daily_summary");
  if (error) throw error;
  if (!subscriptions?.length) return { checked: events.length, due: 0, sent: 0, subscriptions: 0 };

  let sent = 0;
  let claimed = 0;
  let dueCount = 0;

  for (const event of events) {
    const date = eventDate(event);
    if (!date) continue;
    const minutes = (date.getTime() - now) / 60000;
    const lead = minutes > 25 && minutes <= 35 ? 30 : (minutes > 0 && minutes <= 10 ? 5 : null);
    if (!lead) continue;
    for (const sub of subscriptions) {
      const countries = String(sub.countries || "BR,US").split(",");
      const leads = String(sub.lead_minutes || "30,5").split(",").map(Number);
      if (!countries.includes(String(event.country || "").toUpperCase())) continue;
      if (Number(event.importance) < Number(sub.min_importance ?? 0)) continue;
      if (!leads.includes(lead)) continue;
      if (inQuietHours(sub)) continue;
      dueCount++;
      const key = eventKey(event) + "|" + sub.id;
      const { error: claimError } = await admin.from("economic_alerts_sent").insert({
        event_key: key,
        lead_minutes: lead,
        event_at: date.toISOString(),
      });
      if (claimError) continue;
      claimed++;
      const result = await sendToSubscriptions([sub], notificationFor(event, lead));
      sent += result.sent;
    }
  }

  // Resumo diário às 8h de Brasília para quem ativar.
  const brt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const part = (type: string) => brt.find((x) => x.type === type)?.value || "";
  if (part("hour") === "08" && Number(part("minute")) < 10) {
    const today = `${part("year")}-${part("month")}-${part("day")}`;
    const todays = events.filter((event) => {
      const date = eventDate(event);
      if (!date) return false;
      const local = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
      }).format(date);
      return local === today;
    }).slice(0, 8);
    for (const sub of subscriptions.filter((x: any) => x.daily_summary)) {
      if (inQuietHours(sub)) continue;
      const key = `daily-summary|${today}|${sub.id}`;
      const { error: claimError } = await admin.from("economic_alerts_sent").insert({
        event_key: key, lead_minutes: 5, event_at: new Date().toISOString(),
      });
      if (claimError) continue;
      claimed++;
      const lines = todays.length
        ? todays.map((event) => {
            const time = new Intl.DateTimeFormat("pt-BR", {
              timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit",
            }).format(eventDate(event)!);
            return `${time} ${Number(event.importance) >= 1 ? "★★★" : "★★"} ${event.indicator || event.title}`;
          }).join("\n")
        : "Nenhuma notícia de 2 ou 3 estrelas hoje.";
      const result = await sendToSubscriptions([sub], {
        title: "Calendário econômico de hoje",
        body: lines,
        icon: "https://thefelipecustodio.github.io/foccus-trading1/icon.svg",
        badge: "https://thefelipecustodio.github.io/foccus-trading1/icon.svg",
        tag: `daily-summary-${today}`,
        data: { url: "https://thefelipecustodio.github.io/foccus-trading1/" },
      });
      sent += result.sent;
    }
  }

  return { checked: events.length, due: dueCount, claimed, sent, subscriptions: subscriptions.length };
}

async function authenticatedUser(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token || token === anonKey) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error) return null;
  return data.user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const url = new URL(req.url);
    const action = url.searchParams.get("action") || "health";

    if (action === "public-key") {
      const keys = await configureWebPush();
      return json({ publicKey: keys.public_key });
    }

    if (action === "health") {
      const events = await fetchCalendarEvents();
      const upcoming = events
        .filter((event) => {
          const date = eventDate(event);
          return date && date.getTime() > Date.now();
        })
        .slice(0, 5)
        .map((event) => ({
          date: event.date,
          country: event.country,
          importance: event.importance,
          title: event.indicator || event.title,
        }));
      return json({ ok: true, events: events.length, upcoming });
    }

    if (action === "test") {
      const user = await authenticatedUser(req);
      if (!user) return json({ error: "unauthorized" }, 401);
      const { data: subscriptions, error } = await admin
        .from("push_subscriptions")
        .select("id, endpoint, p256dh, auth")
        .eq("user_id", user.id);
      if (error) throw error;
      if (!subscriptions?.length) return json({ error: "no subscription" }, 404);
      const result = await sendToSubscriptions(subscriptions, {
        title: "★★★ Foccus Trading",
        body: "Alertas econômicos ativados. Você será avisado 30 e 5 minutos antes das notícias de 2 e 3 estrelas.",
        icon: "https://thefelipecustodio.github.io/foccus-trading1/icon.svg",
        badge: "https://thefelipecustodio.github.io/foccus-trading1/icon.svg",
        tag: "economic-alerts-test",
        data: { url: "https://thefelipecustodio.github.io/foccus-trading1/" },
      });
      if (!result.sent) return json({ ok: false, error: "push not delivered", ...result }, 409);
      return json({ ok: true, ...result });
    }

    if (action === "run") {
      const auth = req.headers.get("authorization") || "";
      const bearer = auth.replace(/^Bearer\s+/i, "");
      const providedSecret = req.headers.get("x-cron-secret") || "";
      const allowed = bearer === serviceRoleKey || (cronSecret && providedSecret === cronSecret);
      if (!allowed) return json({ error: "unauthorized" }, 401);
      return json({ ok: true, ...(await runAlerts()) });
    }

    return json({ error: "unknown action" }, 400);
  } catch (error: any) {
    console.error(error);
    return json({ error: String(error?.message || error || "unknown error") }, 500);
  }
});
